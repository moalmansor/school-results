// رموز الطلاب: عرض، تصدير، طباعة بطاقات، إعادة توليد
import { supabase } from '../../lib/supabase.js';
import { ref, loadEnrollments, uniqueCodes, logActivity } from '../../lib/db.js';
import { gradeName } from '../../lib/arabic.js';
import { esc, toast, errorText, busy, $, STATUS_LABELS } from '../../lib/ui.js';
import { selectorBar, noYearsMessage } from './common.js';

export async function regenerateCode(studentId, name) {
  if (!confirm(`سيتم إلغاء الرمز القديم للطالب "${name}" وإنشاء رمز جديد. الرمز القديم لن يعمل بعد الآن. متابعة؟`)) return null;
  const [code] = await uniqueCodes(1);
  const { error } = await supabase.from('students').update({ code }).eq('id', studentId);
  if (error) throw error;
  await logActivity('تغيير رمز طالب', name);
  return code;
}

export async function render(el) {
  if (!ref.years.length) {
    el.innerHTML = `<h1>🔑 الرموز</h1>${noYearsMessage()}`;
    return;
  }
  el.innerHTML = `
    <h1>🔑 رموز الطلاب</h1>
    <div class="card no-print"><div id="sel"></div>
      <div class="actions" style="margin-top:.8rem">
        <button class="btn btn-light" id="export">⬇️ تصدير Excel</button>
        <button class="btn" id="slips">🖨️ طباعة بطاقات الرموز</button>
      </div>
    </div>
    <div id="list"></div>`;
  let current = [];
  const read = selectorBar($('#sel'), { grade: true, allGrades: true, section: true }, load);

  async function load(sel) {
    const list = $('#list');
    list.innerHTML = '<div class="loading">جارٍ التحميل…</div>';
    current = await loadEnrollments({ yearId: sel.yearId, grade: sel.grade, section: sel.section });
    if (!current.length) {
      list.innerHTML = '<div class="card"><p class="muted">لا يوجد طلاب في هذا الاختيار.</p></div>';
      return;
    }
    list.innerHTML = `<div class="card"><p class="muted">${current.length} طالب</p><div class="table-wrap"><table class="table">
      <thead><tr><th>الاسم</th><th>الصف</th><th>الشعبة</th><th>الحالة</th><th>الرمز</th><th></th></tr></thead><tbody>
      ${current
        .map(
          (e) => `<tr><td>${esc(e.student.full_name)}</td><td>${esc(gradeName(e.grade))}</td><td>${esc(e.section || '')}</td>
          <td>${esc(STATUS_LABELS[e.student.status])}</td>
          <td class="ltr num" style="font-weight:700;letter-spacing:.1em" data-code="${e.student.id}">${esc(e.student.code)}</td>
          <td><button class="btn btn-light btn-sm" data-regen="${e.student.id}">رمز جديد</button></td></tr>`,
        )
        .join('')}</tbody></table></div></div>`;
    list.querySelectorAll('[data-regen]').forEach(
      (b) =>
        (b.onclick = () =>
          busy(b, async () => {
            const e = current.find((x) => x.student.id === Number(b.dataset.regen));
            try {
              const code = await regenerateCode(e.student.id, e.student.full_name);
              if (!code) return;
              e.student.code = code;
              $(`[data-code="${e.student.id}"]`).textContent = code;
              toast('تم إنشاء رمز جديد');
            } catch (err) {
              toast(errorText(err), 'error');
            }
          })),
    );
  }

  $('#export').onclick = async () => {
    if (!current.length) return toast('لا يوجد طلاب للتصدير', 'warn');
    const sel = read();
    const { exportCodes } = await import('../../lib/excel.js');
    exportCodes(current, sel.year.name, sel.grade);
  };
  $('#slips').onclick = () => {
    const sel = read();
    const p = new URLSearchParams({ year: sel.yearId });
    if (sel.grade) p.set('grade', sel.grade);
    if (sel.section) p.set('section', sel.section);
    location.hash = `#/admin/slips?${p}`;
  };
  load(read());
}
