// نسخة احتياطية: كل البيانات في ملف Excel واحد
import { supabase } from '../../lib/supabase.js';
import { ref, fetchAll, logActivity } from '../../lib/db.js';
import { gradeName } from '../../lib/arabic.js';
import { toast, errorText, busy, $, STATUS_LABELS, KIND_LABELS } from '../../lib/ui.js';

export async function render(el) {
  el.innerHTML = `
    <h1>💾 نسخة احتياطية</h1>
    <div class="card">
      <p>يُنزَّل ملف Excel واحد يحتوي على كل البيانات: الطلاب ورموزهم، التسجيل في السنوات، المواد، الدرجات، النشر، الإعدادات وسجل النشاطات.</p>
      <p class="muted small">⚠️ الملف يحتوي على رموز الطلاب، فاحفظه في مكان آمن ولا تشاركه. يُنصح بأخذ نسخة بعد كل رفع للدرجات.</p>
      <button class="btn btn-lg" id="go">⬇️ تصدير نسخة احتياطية</button>
    </div>`;
  $('#go').onclick = (e) =>
    busy(e.currentTarget, async () => {
      try {
        const all = (table, order = 'id') => fetchAll(() => supabase.from(table).select('*').order(order));
        const [students, enrollments, results, extras, pubs, log] = await Promise.all([
          all('students'),
          all('enrollments'),
          fetchAll(() => supabase.from('results').select('*').order('enrollment_id').order('term_id').order('subject_id')),
          fetchAll(() => supabase.from('term_extras').select('*').order('enrollment_id').order('term_id')),
          fetchAll(() => supabase.from('publications').select('*').order('year_id').order('grade').order('term_id')),
          all('activity_log'),
        ]);
        const yearName = new Map(ref.years.map((y) => [y.id, y.name]));
        const termName = new Map(ref.terms.map((t) => [t.id, t.name]));
        const subjName = new Map(ref.subjects.map((s) => [s.id, s.name]));
        const stById = new Map(students.map((s) => [s.id, s]));
        const enrById = new Map(enrollments.map((e) => [e.id, e]));
        const s = ref.settings;
        const sheets = [
          { name: 'الطلاب', rows: [['المعرف', 'اسم الطالب', 'رقم الطالب', 'الحالة', 'الرمز', 'تاريخ الإضافة'], ...students.map((x) => [x.id, x.full_name, x.student_number || '', STATUS_LABELS[x.status], x.code, x.created_at])] },
          { name: 'التسجيل', rows: [['معرف التسجيل', 'معرف الطالب', 'اسم الطالب', 'السنة الدراسية', 'الصف', 'الشعبة'], ...enrollments.map((x) => [x.id, x.student_id, stById.get(x.student_id)?.full_name || '', yearName.get(x.year_id) || '', gradeName(x.grade), x.section || ''])] },
          {
            name: 'الدرجات',
            rows: [
              ['معرف التسجيل', 'اسم الطالب', 'السنة الدراسية', 'الصف', 'الفصل', 'المادة', 'الدرجة', 'التقدير', 'غائب', 'آخر تعديل'],
              ...results.map((r) => {
                const en = enrById.get(r.enrollment_id);
                return [r.enrollment_id, stById.get(en?.student_id)?.full_name || '', yearName.get(en?.year_id) || '', en ? gradeName(en.grade) : '', termName.get(r.term_id) || '', subjName.get(r.subject_id) || '', r.mark === null ? '' : Number(r.mark), r.grade_text || '', r.absent ? 'نعم' : '', r.updated_at];
              }),
            ],
          },
          { name: 'بيانات إضافية', rows: [['معرف التسجيل', 'اسم الطالب', 'الفصل', 'أيام الغياب', 'ملاحظة المعلم'], ...extras.map((x) => [x.enrollment_id, stById.get(enrById.get(x.enrollment_id)?.student_id)?.full_name || '', termName.get(x.term_id) || '', x.days_absent ?? '', x.teacher_note || ''])] },
          { name: 'المواد', rows: [['المعرف', 'المادة', 'الدرجة العظمى', 'درجة النجاح', 'الترتيب', 'الصفوف'], ...ref.subjects.map((x) => [x.id, x.name, Number(x.max_mark), Number(x.pass_mark), x.sort_order, ref.gradeSubjects.filter((g) => g.subject_id === x.id).map((g) => g.grade).sort().join('، ')])] },
          { name: 'السنوات والفصول', rows: [['النوع', 'المعرف', 'الاسم', 'تفاصيل'], ...ref.years.map((y) => ['سنة دراسية', y.id, y.name, y.is_current ? 'الحالية' : '']), ...ref.terms.map((t) => ['فصل', t.id, t.name, KIND_LABELS[t.kind]])] },
          { name: 'النشر', rows: [['السنة الدراسية', 'الصف', 'الفصل', 'منشور', 'تاريخ النشر', 'آخر تحديث بعد النشر'], ...pubs.map((p) => [yearName.get(p.year_id) || '', gradeName(p.grade), termName.get(p.term_id) || '', p.published ? 'نعم' : 'لا', p.published_at || '', p.updated_at || ''])] },
          {
            name: 'الإعدادات',
            rows: [
              ['الإعداد', 'القيمة'],
              ['اسم المدرسة', s.school_name],
              ['رابط الموقع', s.site_url || ''],
              ['الشعب', (s.sections || []).join('، ')],
              ['الحد الأعلى لمواد المكمل', s.complement_max],
              ['الغائب راسب', s.absent_is_fail ? 'نعم' : 'لا'],
              ['إظهار أيام الغياب', s.show_days_absent ? 'نعم' : 'لا'],
              ['إظهار ملاحظة المعلم', s.show_teacher_note ? 'نعم' : 'لا'],
              ['إظهار الترتيب', s.show_rank ? 'نعم' : 'لا'],
              ...Object.entries(ref.modes).map(([g, m]) => [`نوع التقييم — ${gradeName(g)}`, m === 'descriptive' ? 'وصفي' : 'رقمي']),
            ],
          },
          { name: 'سجل النشاطات', rows: [['الوقت', 'المستخدم', 'الإجراء', 'التفاصيل'], ...log.map((l) => [l.at, l.user_email || '', l.action, l.details || ''])] },
        ];
        const { exportSheets } = await import('../../lib/excel.js');
        const d = new Date().toISOString().slice(0, 10);
        exportSheets(sheets, `backup_${d}.xlsx`);
        await logActivity('تصدير نسخة احتياطية', `${students.length} طالب، ${results.length} درجة`);
        toast('تم تنزيل النسخة الاحتياطية');
      } catch (err) {
        toast(errorText(err), 'error');
      }
    });
}
