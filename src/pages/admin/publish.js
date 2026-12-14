// نشر النتائج: سنة × صف × فصل
import { supabase } from '../../lib/supabase.js';
import { ref, q } from '../../lib/db.js';
import { GRADES, gradeName } from '../../lib/arabic.js';
import { esc, toast, errorText, busy, fmtDate, $ } from '../../lib/ui.js';
import { selectorBar, noYearsMessage } from './common.js';

export async function render(el) {
  if (!ref.years.length) {
    el.innerHTML = `<h1>📢 النشر</h1>${noYearsMessage()}`;
    return;
  }
  el.innerHTML = `
    <h1>📢 نشر النتائج</h1>
    <div class="card"><div id="sel"></div>
      <p class="muted small">لا يرى الأهل أي نتيجة حتى تنشرها هنا. "مكتمل" = الطالب لديه درجات في كل مواد صفه. إذا عدّلت درجات بعد النشر يظهر للأهل "تم التحديث بتاريخ…".</p>
    </div>
    <div id="table"></div>`;
  const read = selectorBar($('#sel'), { grade: false }, (s) => load(s));

  async function load(sel) {
    const box = $('#table');
    box.innerHTML = '<div class="loading">جارٍ التحميل…</div>';
    const [comp, pubs] = await Promise.all([
      q(supabase.rpc('admin_completeness')),
      q(supabase.from('publications').select('*').eq('year_id', sel.yearId)),
    ]);
    const compMap = new Map(comp.filter((c) => c.year_id === sel.yearId).map((c) => [`${c.grade}|${c.term_id}`, c]));
    const pubMap = new Map(pubs.map((p) => [`${p.grade}|${p.term_id}`, p]));
    const gradesWithStudents = GRADES.filter((g) => ref.terms.some((t) => compMap.get(`${g}|${t.id}`)?.students > 0) || pubs.some((p) => p.grade === g));
    if (!gradesWithStudents.length) {
      box.innerHTML = '<div class="card"><p class="muted">لا يوجد طلاب فعّالون في هذه السنة.</p></div>';
      return;
    }
    let rows = '';
    // المحاولة الثانية والثالثة للامتحان النهائي اختيارية: لا يُشترط اكتمالها
    const firstTry = ref.terms.find((t) => t.final_part === 'final');
    const optional = (t) => t.kind === 'second_round' || (t.final_part === 'final' && firstTry && t.id !== firstTry.id);
    for (const g of gradesWithStudents) {
      ref.terms.forEach((t, i) => {
        const c = compMap.get(`${g}|${t.id}`) || { students: 0, complete: 0 };
        const p = pubMap.get(`${g}|${t.id}`);
        const published = p && p.published;
        const full = c.students > 0 && c.complete >= c.students;
        const compText = t.kind !== 'second_round' && optional(t)
          ? '<span class="muted small">اختيارية — للطلاب الذين يحتاجونها</span>'
          : t.kind === 'second_round'
          ? c.students ? `${c.complete} / ${c.students} طالب` : '<span class="muted">لا توجد درجات</span>'
          : c.students ? `<span class="badge ${full ? 'badge-ok' : 'badge-warn'}">${c.complete} / ${c.students}</span>` : '<span class="muted">—</span>';
        rows += `<tr${i === 0 ? ' style="border-top:2px solid var(--border)"' : ''}>
          <td>${i === 0 ? `<strong>${esc(gradeName(g))}</strong>` : ''}</td>
          <td>${esc(t.name)}</td>
          <td class="c">${compText}</td>
          <td class="c">${published ? '<span class="badge badge-ok">منشور</span>' : '<span class="badge badge-muted">غير منشور</span>'}</td>
          <td class="small">${published ? esc(fmtDate(p.published_at)) : ''}${published && p.updated_at ? `<div class="muted">تم التحديث ${esc(fmtDate(p.updated_at, true))}</div>` : ''}</td>
          <td><button class="btn btn-sm ${published ? 'btn-danger' : ''}" data-g="${g}" data-t="${t.id}" data-p="${published ? 0 : 1}" data-students="${c.students}" data-complete="${c.complete}">${published ? 'إلغاء النشر' : 'نشر'}</button></td>
        </tr>`;
      });
    }
    box.innerHTML = `<div class="card"><div class="table-wrap"><table class="table">
      <thead><tr><th>الصف</th><th>الفصل</th><th class="c">اكتمال الدرجات</th><th class="c">الحالة</th><th>التاريخ</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div></div>`;

    box.querySelectorAll('button[data-g]').forEach(
      (b) =>
        (b.onclick = async () => {
          const g = Number(b.dataset.g);
          const t = ref.terms.find((x) => x.id === Number(b.dataset.t));
          const publish = b.dataset.p === '1';
          const students = Number(b.dataset.students);
          const complete = Number(b.dataset.complete);
          const label = `${gradeName(g)} — ${t.name} — ${sel.year.name}`;
          if (publish) {
            if (!optional(t) && students > 0 && complete < students) {
              if (!confirm(`⚠️ تنبيه: الدرجات غير مكتملة!\n${complete} طالب فقط من ${students} لديهم كل الدرجات.\nالطلاب الناقصة درجاتهم ستظهر نتيجتهم "غير مكتملة".\n\nهل تريد النشر رغم ذلك؟`)) return;
            } else if (!optional(t) && students === 0) {
              if (!confirm('لا توجد درجات مسجلة لهذا الفصل. هل تريد النشر رغم ذلك؟')) return;
            } else if (!confirm(`نشر نتائج ${label} للأهل؟`)) return;
          } else if (!confirm(`إلغاء نشر ${label}؟ لن يتمكن الأهل من رؤيتها.`)) return;
          await busy(b, async () => {
            const { error } = await supabase.rpc('admin_set_published', { p_year: sel.yearId, p_grade: g, p_term: t.id, p_published: publish });
            if (error) return toast(errorText(error), 'error');
            toast(publish ? 'تم النشر' : 'تم إلغاء النشر');
          });
          load(read());
        }),
    );
  }
  load(read());
}
