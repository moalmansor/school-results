// صفحة الطلاب: قائمة الطلاب، الاستيراد من Excel، وإضافة طالب يدوياً
import { supabase } from '../../lib/supabase.js';
import { ref, fetchAll, uniqueCodes } from '../../lib/db.js';
import { GRADES, gradeName } from '../../lib/arabic.js';
import { validateStudentRows } from '../../lib/validate.js';
import { esc, toast, errorText, busy, pickFile, errorReport, options, $ } from '../../lib/ui.js';
import { noYearsMessage } from './common.js';
import { mountStudentsTable } from './studentsTable.js';

async function loadExisting() {
  const rows = await fetchAll(() =>
    supabase.from('enrollments').select('year_id, grade, student:students!inner(full_name, student_number)').order('id'),
  );
  const existing = rows.map((r) => ({ full_name: r.student.full_name, student_number: r.student.student_number, year_id: r.year_id, grade: r.grade }));
  // أرقام الطلاب غير المسجلين في أي سنة
  const nums = await fetchAll(() => supabase.from('students').select('student_number').not('student_number', 'is', null).order('id'));
  for (const n of nums) existing.push({ full_name: '', student_number: n.student_number, year_id: -1, grade: -1 });
  return existing;
}

async function saveStudents(rows) {
  const codes = await uniqueCodes(rows.length);
  const payload = rows.map((r, i) => ({
    full_name: r.full_name,
    student_number: r.student_number,
    code: codes[i],
    year_id: r.year_id,
    grade: r.grade,
    section: r.section,
  }));
  const { data, error } = await supabase.rpc('admin_import_students', { p_rows: payload });
  if (error) throw error;
  return data;
}

export async function render(el) {
  if (!ref.years.length) {
    el.innerHTML = `<h1>👨‍🎓 الطلاب</h1>${noYearsMessage()}`;
    return;
  }
  const sections = ref.settings.sections || [];
  el.innerHTML = `
    <h1>👨‍🎓 الطلاب</h1>
    <section class="card">
      <h2>📋 قائمة الطلاب</h2>
      <div id="students-table"></div>
    </section>

    <section class="card">
      <h2>استيراد الطلاب من Excel</h2>
      <ol>
        <li>نزّل القالب الجاهز.</li>
        <li>اكتب أسماء الطلاب واختر الصف والشعبة من القوائم المنسدلة.</li>
        <li>ارفع الملف هنا — سيتم فحصه قبل الحفظ، ويُولَّد لكل طالب رمز دخول خاص.</li>
      </ol>
      <div class="actions">
        <button class="btn btn-light" id="tpl">⬇️ تنزيل القالب</button>
        <button class="btn" id="upload">⬆️ رفع ملف الطلاب</button>
      </div>
      <div id="report"></div>
    </section>

    <section class="card">
      <h2>إضافة طالب واحد</h2>
      <div class="grid">
        <div class="field"><label>اسم الطالب</label><input id="m-name" type="text"></div>
        <div class="field"><label>الصف</label><select id="m-grade">${options(GRADES.map((g) => ({ id: g, name: gradeName(g) })), 1)}</select></div>
        <div class="field"><label>الشعبة</label><select id="m-section"><option value="">بدون</option>${options(sections, '')}</select></div>
        <div class="field"><label>السنة الدراسية</label><select id="m-year">${options(ref.years, ref.currentYear?.id)}</select></div>
        <div class="field"><label>رقم الطالب (يُعطى تلقائياً إذا تُرك فارغاً)</label><input id="m-number" type="text" class="ltr"></div>
        <div class="field"><button class="btn" id="m-add">➕ إضافة</button></div>
      </div>
      <p class="muted small">لتعديل بيانات طالب أو حالته أو رمزه أو حذفه استخدم "قائمة الطلاب" أعلاه.</p>
    </section>`;

  const table = mountStudentsTable($('#students-table'));

  $('#tpl').onclick = async () => {
    const { downloadStudentsTemplate } = await import('../../lib/excel.js');
    downloadStudentsTemplate({ years: ref.years, sections, currentYear: ref.currentYear });
  };

  $('#upload').onclick = async () => {
    const file = await pickFile();
    if (!file) return;
    const report = $('#report');
    report.innerHTML = '<div class="loading">⏳ جارٍ فحص الملف…</div>';
    try {
      const { readWorkbook, sheetRows } = await import('../../lib/excel.js');
      const wb = await readWorkbook(file);
      const { rows, firstRow } = sheetRows(wb, 'الطلاب');
      const existing = await loadExisting();
      const { valid, errors } = validateStudentRows(rows, { years: ref.years, currentYearId: ref.currentYear?.id, sections, existing }, firstRow);
      if (errors.length) {
        report.innerHTML = errorReport(errors);
        return;
      }
      const preview = valid
        .slice(0, 30)
        .map((r) => `<tr><td class="num">${r.row}</td><td>${esc(r.full_name)}</td><td>${esc(gradeName(r.grade))}</td><td>${esc(r.section || '')}</td><td class="num">${esc(r.year_name)}</td><td class="num">${esc(r.student_number || '')}</td></tr>`)
        .join('');
      report.innerHTML = `<div class="alert alert-ok">✅ الملف سليم: ${valid.length} طالب جاهز للحفظ.</div>
        <div class="table-wrap"><table class="table"><thead><tr><th>الصف</th><th>الاسم</th><th>الصف الدراسي</th><th>الشعبة</th><th>السنة</th><th>رقم الطالب</th></tr></thead><tbody>${preview}</tbody></table></div>
        ${valid.length > 30 ? `<p class="muted">… و ${valid.length - 30} طالب آخر</p>` : ''}
        <div class="actions" style="margin-top:.8rem"><button class="btn btn-lg" id="confirm">💾 حفظ ${valid.length} طالب وتوليد الرموز</button></div>`;
      $('#confirm').onclick = (e) =>
        busy(e.currentTarget, async () => {
          try {
            const n = await saveStudents(valid);
            report.innerHTML = `<div class="alert alert-ok">✅ تم حفظ ${n} طالب وتوليد رموزهم. <a href="#/admin/codes">اذهب إلى صفحة الرموز لطباعة البطاقات</a>.</div>`;
            toast(`تم حفظ ${n} طالب`);
            table.reload();
          } catch (err) {
            toast(errorText(err), 'error');
          }
        });
    } catch (err) {
      console.error(err);
      report.innerHTML = `<div class="alert alert-error">تعذّرت قراءة الملف: ${esc(errorText(err))}. تأكد أنه ملف Excel (.xlsx).</div>`;
    }
  };

  $('#m-add').onclick = (e) =>
    busy(e.currentTarget, async () => {
      const year = ref.years.find((y) => y.id === Number($('#m-year').value));
      const row = ['', $('#m-name').value, $('#m-grade').value, $('#m-section').value, year?.name || '', $('#m-number').value];
      const existing = await loadExisting();
      const { valid, errors } = validateStudentRows(
        [['', 'اسم الطالب', 'الصف', 'الشعبة', 'السنة الدراسية', 'رقم الطالب'], row],
        { years: ref.years, currentYearId: ref.currentYear?.id, sections, existing },
      );
      if (errors.length) return toast(errors.map((x) => x.message).join(' — '), 'error', 6000);
      try {
        await saveStudents(valid);
        toast(`تمت إضافة ${valid[0].full_name}`);
        table.reload();
        $('#m-name').value = '';
        $('#m-number').value = '';
      } catch (err) {
        toast(errorText(err), 'error');
      }
    });
}
