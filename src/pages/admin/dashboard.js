// لوحة التحكم: إحصاءات، بحث عن طالب، الحالة، سجل النشاطات
import { supabase } from '../../lib/supabase.js';
import { ref, q, loadEnrollments, logActivity } from '../../lib/db.js';
import { GRADES, gradeName, normalizeArabic } from '../../lib/arabic.js';
import { normalizeCode } from '../../lib/codes.js';
import { esc, toast, errorText, busy, fmtDate, options, $, STATUS_LABELS } from '../../lib/ui.js';
import { selectorBar, noYearsMessage } from './common.js';
import { regenerateCode } from './codes.js';

export async function render(el) {
  el.innerHTML = `
    <h1>🏠 لوحة التحكم</h1>
    ${ref.years.length ? '' : noYearsMessage()}
    <div class="card"><div id="sel"></div><div id="stats" style="margin-top:1rem"></div>
      <div class="actions" style="margin-top:1rem"><a class="btn btn-light" href="#/admin/promote">⏭️ ترحيل الطلاب إلى سنة جديدة</a></div>
    </div>
    <div class="card">
      <h2>🔎 البحث عن طالب</h2>
      <input id="search" type="search" placeholder="اكتب جزءاً من الاسم أو الرمز…" autocomplete="off">
      <div id="found" style="margin-top:.8rem"></div>
    </div>
    <div class="card">
      <h2>📜 سجل النشاطات</h2>
      <div id="log"><div class="loading">جارٍ التحميل…</div></div>
    </div>`;

  let all = [];
  loadLog();
  if (!ref.years.length) return;
  const read = selectorBar($('#sel'), { grade: false }, (s) => load(s));

  async function load(sel) {
    $('#stats').innerHTML = '<div class="loading">جارٍ التحميل…</div>';
    all = await loadEnrollments({ yearId: sel.yearId });
    const active = all.filter((e) => e.student.status === 'active');
    const byGrade = GRADES.map((g) => ({ g, n: active.filter((e) => e.grade === g).length }));
    const other = all.length - active.length;
    $('#stats').innerHTML = all.length
      ? `<div class="stats">
          <div class="stat"><div class="v">${active.length}</div><div class="l">طالب فعّال</div></div>
          ${byGrade.map((x) => `<div class="stat"><div class="v">${x.n}</div><div class="l">${gradeName(x.g)}</div></div>`).join('')}
          ${other ? `<div class="stat" style="background:#f1f3f4"><div class="v">${other}</div><div class="l">منقول / منسحب / متخرج</div></div>` : ''}
        </div>`
      : `<div class="alert alert-info"><strong>لا يوجد طلاب في هذه السنة بعد.</strong> خطوات البدء:
          <ol style="margin:.4rem 0 0">
            <li>أكمل <a href="#/admin/settings">الإعدادات</a> (اسم المدرسة، الشعار، نوع التقييم).</li>
            <li>راجع <a href="#/admin/subjects">المواد</a> وصفوفها.</li>
            <li>استورد <a href="#/admin/students">الطلاب</a> من Excel.</li>
            <li>اطبع <a href="#/admin/codes">بطاقات الرموز</a> ووزّعها على الأهل.</li>
            <li>أدخل <a href="#/admin/results">الدرجات</a> ثم <a href="#/admin/publish">انشرها</a>.</li>
          </ol></div>`;
    search();
  }

  function search() {
    const term = $('#search').value;
    const box = $('#found');
    const n = normalizeArabic(term);
    if (n.length < 2) {
      box.innerHTML = '<p class="muted small">اكتب حرفين على الأقل. البحث يتجاهل الهمزات والتشكيل (أحمد = احمد).</p>';
      return;
    }
    const code = normalizeCode(term);
    const matches = all.filter((e) => normalizeArabic(e.student.full_name).includes(n) || e.student.code.includes(code) || (e.student.student_number || '') === term.trim());
    if (!matches.length) {
      box.innerHTML = '<p class="muted">لا توجد نتائج في السنة المختارة.</p>';
      return;
    }
    const statuses = Object.entries(STATUS_LABELS).map(([id, name]) => ({ id, name }));
    box.innerHTML = `<div class="table-wrap"><table class="table">
      <thead><tr><th>الاسم</th><th>الصف</th><th>الشعبة</th><th>رقم الطالب</th><th>الرمز</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${matches
        .slice(0, 50)
        .map(
          (e) => `<tr data-sid="${e.student.id}">
          <td>${esc(e.student.full_name)}</td><td>${esc(gradeName(e.grade))}</td>
          <td><select data-section="${e.id}" style="width:70px"><option value=""></option>${options(ref.settings.sections || [], e.section || '')}</select></td>
          <td class="num">${esc(e.student.student_number || '')}</td>
          <td class="ltr num" data-code><strong>${esc(e.student.code)}</strong></td>
          <td><select data-status>${options(statuses, e.student.status)}</select></td>
          <td class="actions"><button class="btn btn-light btn-sm" data-regen>رمز جديد</button><button class="btn btn-danger btn-sm" data-del>حذف</button></td></tr>`,
        )
        .join('')}</tbody></table></div>${matches.length > 50 ? `<p class="muted">عرض أول 50 من ${matches.length} نتيجة.</p>` : ''}`;

    box.querySelectorAll('tr[data-sid]').forEach((tr) => {
      const e = all.find((x) => x.student.id === Number(tr.dataset.sid));
      $('[data-status]', tr).onchange = async (ev) => {
        const status = ev.target.value;
        const { error } = await supabase.from('students').update({ status }).eq('id', e.student.id);
        if (error) return toast(errorText(error), 'error');
        e.student.status = status;
        await logActivity('تغيير حالة طالب', `${e.student.full_name}: ${STATUS_LABELS[status]}`);
        toast('تم تغيير الحالة');
      };
      $('[data-section]', tr).onchange = async (ev) => {
        const section = ev.target.value || null;
        const { error } = await supabase.from('enrollments').update({ section }).eq('id', e.id);
        if (error) return toast(errorText(error), 'error');
        e.section = section;
        await logActivity('تغيير شعبة طالب', `${e.student.full_name}: ${section || 'بدون'}`);
        toast('تم تغيير الشعبة');
      };
      $('[data-regen]', tr).onclick = (ev) =>
        busy(ev.currentTarget, async () => {
          try {
            const code = await regenerateCode(e.student.id, e.student.full_name);
            if (!code) return;
            e.student.code = code;
            $('[data-code]', tr).innerHTML = `<strong>${esc(code)}</strong>`;
            toast('تم إنشاء رمز جديد');
          } catch (err) {
            toast(errorText(err), 'error');
          }
        });
      $('[data-del]', tr).onclick = async () => {
        if (!confirm(`⚠️ حذف الطالب "${e.student.full_name}" نهائياً مع كل درجاته في كل السنوات؟\nإذا انتقل الطالب أو انسحب فالأفضل تغيير حالته بدلاً من الحذف.`)) return;
        const { error } = await supabase.from('students').delete().eq('id', e.student.id);
        if (error) return toast(errorText(error), 'error');
        await logActivity('حذف طالب', e.student.full_name);
        all = all.filter((x) => x.student.id !== e.student.id);
        tr.remove();
        toast('تم الحذف');
      };
    });
  }

  let t;
  $('#search').addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(search, 200);
  });
  load(read());
}

async function loadLog() {
  try {
    const rows = await q(supabase.from('activity_log').select('*').order('at', { ascending: false }).limit(60));
    $('#log').innerHTML = rows.length
      ? `<div class="table-wrap" style="max-height:420px"><table class="table"><thead><tr><th>الوقت</th><th>المستخدم</th><th>الإجراء</th><th>التفاصيل</th></tr></thead><tbody>
        ${rows.map((r) => `<tr><td class="small" style="white-space:nowrap">${esc(fmtDate(r.at, true))}</td><td class="small ltr">${esc(r.user_email || 'النظام')}</td><td>${esc(r.action)}</td><td class="small">${esc(r.details || '')}</td></tr>`).join('')}
        </tbody></table></div>`
      : '<p class="muted">لا توجد نشاطات بعد.</p>';
  } catch (err) {
    $('#log').innerHTML = `<div class="alert alert-error">${esc(errorText(err))}</div>`;
  }
}
