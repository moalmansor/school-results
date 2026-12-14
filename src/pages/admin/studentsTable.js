// قائمة الطلاب: عرض وتعديل كل الطلاب من مكان واحد (مع فلتر السنة/الصف/الشعبة)
import { supabase } from '../../lib/supabase.js';
import { ref, loadEnrollments, logActivity } from '../../lib/db.js';
import { GRADES, gradeName, normalizeArabic, toWesternDigits } from '../../lib/arabic.js';
import { normalizeCode } from '../../lib/codes.js';
import { esc, toast, errorText, busy, options, $, $$, STATUS_LABELS } from '../../lib/ui.js';
import { selectorBar } from './common.js';
import { regenerateCode } from './codes.js';

const STATUS_LIST = Object.entries(STATUS_LABELS).map(([id, name]) => ({ id, name }));
const GRADE_LIST = GRADES.map((g) => ({ id: g, name: gradeName(g) }));

export function mountStudentsTable(box) {
  box.innerHTML = `
    <div id="st-sel"></div>
    <div class="grid" style="margin-top:.8rem">
      <div class="field"><label for="st-search">بحث</label><input id="st-search" type="search" autocomplete="off" placeholder="الاسم أو الرمز أو رقم الطالب…"></div>
      <div class="field"><label for="st-status">الحالة</label><select id="st-status"><option value="">كل الحالات</option>${options(STATUS_LIST, '')}</select></div>
    </div>
    <div id="st-list" style="margin-top:.8rem"></div>`;

  let all = [];
  let sel = null;
  const sections = ref.settings.sections || [];

  const read = selectorBar($('#st-sel', box), { grade: true, allGrades: true, section: true }, (s) => load(s));

  async function load(s) {
    sel = s;
    $('#st-list', box).innerHTML = '<div class="loading">جارٍ التحميل…</div>';
    try {
      all = await loadEnrollments({ yearId: s.yearId, grade: s.grade, section: s.section });
      draw();
    } catch (err) {
      $('#st-list', box).innerHTML = `<div class="alert alert-error">${esc(errorText(err))}</div>`;
    }
  }

  function visible() {
    const q = normalizeArabic($('#st-search', box).value);
    const code = normalizeCode($('#st-search', box).value);
    const status = $('#st-status', box).value;
    return all.filter((e) => {
      if (status && e.student.status !== status) return false;
      if (!q) return true;
      return (
        normalizeArabic(e.student.full_name).includes(q) ||
        (code.length >= 3 && e.student.code.includes(code)) ||
        toWesternDigits(e.student.student_number || '') === toWesternDigits($('#st-search', box).value.trim())
      );
    });
  }

  function draw() {
    const list = $('#st-list', box);
    const rows = visible();
    if (!all.length) {
      list.innerHTML = '<p class="muted">لا يوجد طلاب في هذا الاختيار. أضفهم من الأقسام أدناه.</p>';
      return;
    }
    const counts = STATUS_LIST.map((s) => ({ ...s, n: all.filter((e) => e.student.status === s.id).length })).filter((s) => s.n);
    list.innerHTML = `
      <div class="actions" style="justify-content:space-between;margin-bottom:.6rem">
        <span class="muted">عرض ${rows.length} من ${all.length} طالب · ${counts.map((c) => `${esc(c.name)}: ${c.n}`).join(' · ')}</span>
        <button class="btn" id="st-save">💾 حفظ التعديلات</button>
      </div>
      <div class="actions no-print" id="st-bulk" style="margin-bottom:.6rem;background:#f3f6f5;padding:.5rem;border-radius:10px">
        <span><strong id="st-count">0</strong> محدد</span>
        <select id="st-bulk-status" style="width:auto">${options(STATUS_LIST, 'transferred')}</select>
        <button class="btn btn-light btn-sm" id="st-bulk-apply">تغيير حالة المحددين</button>
        <button class="btn btn-danger btn-sm" id="st-bulk-del">حذف المحددين</button>
      </div>
      ${rows.length ? `<div class="table-wrap" style="max-height:70vh"><table class="table">
        <thead><tr>
          <th class="c"><input type="checkbox" id="st-all" title="تحديد الكل" style="width:20px;height:20px"></th>
          <th>#</th><th>اسم الطالب</th><th>رقم الطالب</th><th>الصف</th><th>الشعبة</th><th>الحالة</th><th>الرمز</th><th></th>
        </tr></thead>
        <tbody>${rows
          .map(
            (e, i) => `<tr data-eid="${e.id}">
            <td class="c"><input type="checkbox" data-pick style="width:20px;height:20px"></td>
            <td class="num">${i + 1}</td>
            <td><input type="text" data-f="full_name" value="${esc(e.student.full_name)}" data-orig="${esc(e.student.full_name)}" style="min-width:190px"></td>
            <td><input type="text" data-f="student_number" class="ltr" value="${esc(e.student.student_number || '')}" data-orig="${esc(e.student.student_number || '')}" style="width:100px"></td>
            <td><select data-f="grade" data-orig="${e.grade}" style="width:auto">${options(GRADE_LIST, e.grade)}</select></td>
            <td><select data-f="section" data-orig="${esc(e.section || '')}" style="width:70px"><option value=""></option>${options(
              e.section && !sections.includes(e.section) ? [...sections, e.section] : sections,
              e.section || '',
            )}</select></td>
            <td><select data-f="status" data-orig="${e.student.status}" style="width:auto">${options(STATUS_LIST, e.student.status)}</select></td>
            <td class="ltr num" data-code style="font-weight:700;letter-spacing:.08em;white-space:nowrap">${esc(e.student.code)}</td>
            <td class="actions"><button class="btn btn-light btn-sm" data-regen>رمز جديد</button><button class="btn btn-danger btn-sm" data-del>حذف</button></td>
          </tr>`,
          )
          .join('')}</tbody></table></div>
        <p class="muted small">عدّل مباشرة في الجدول (الصفوف المعدّلة تظهر بلون أصفر) ثم اضغط "حفظ التعديلات". الحذف نهائي ويشمل درجات الطالب في كل السنوات؛ للطالب المنقول أو المنسحب غيّر حالته بدلاً من حذفه.</p>`
        : '<p class="muted">لا توجد نتائج مطابقة للبحث.</p>'}`;
    wire(list);
  }

  const byEid = (eid) => all.find((e) => e.id === Number(eid));
  const picked = (list) => $$('tr[data-eid]', list).filter((tr) => $('[data-pick]', tr).checked).map((tr) => byEid(tr.dataset.eid));

  function wire(list) {
    const updateCount = () => ($('#st-count', list).textContent = picked(list).length);
    $$('[data-pick]', list).forEach((c) => (c.onchange = updateCount));
    const allBox = $('#st-all', list);
    if (allBox)
      allBox.onchange = () => {
        $$('[data-pick]', list).forEach((c) => (c.checked = allBox.checked));
        updateCount();
      };

    $$('[data-f]', list).forEach((inp) => {
      const f = () => {
        const tr = inp.closest('tr');
        tr.classList.toggle('changed', $$('[data-f]', tr).some((x) => x.value.trim() !== x.dataset.orig));
      };
      inp.addEventListener('input', f);
      inp.addEventListener('change', f);
    });

    $$('tr[data-eid]', list).forEach((tr) => {
      const e = byEid(tr.dataset.eid);
      $('[data-regen]', tr).onclick = (ev) =>
        busy(ev.currentTarget, async () => {
          try {
            const code = await regenerateCode(e.student.id, e.student.full_name);
            if (!code) return;
            e.student.code = code;
            $('[data-code]', tr).textContent = code;
            toast('تم إنشاء رمز جديد');
          } catch (err) {
            toast(errorText(err), 'error');
          }
        });
      $('[data-del]', tr).onclick = () => removeStudents([e]);
    });

    $('#st-save', list).onclick = (ev) => busy(ev.currentTarget, () => saveChanges(list));

    $('#st-bulk-apply', list).onclick = (ev) =>
      busy(ev.currentTarget, async () => {
        const items = picked(list);
        if (!items.length) return toast('حدّد طالباً واحداً على الأقل', 'warn');
        const status = $('#st-bulk-status', list).value;
        if (!confirm(`تغيير حالة ${items.length} طالب إلى "${STATUS_LABELS[status]}"؟`)) return;
        const { error } = await supabase.from('students').update({ status }).in('id', items.map((e) => e.student.id));
        if (error) return toast(errorText(error), 'error');
        await logActivity('تغيير حالة مجموعة طلاب', `${items.length} طالب ← ${STATUS_LABELS[status]}`);
        items.forEach((e) => (e.student.status = status));
        toast('تم تغيير الحالة');
        draw();
      });
    $('#st-bulk-del', list).onclick = () => {
      const items = picked(list);
      if (!items.length) return toast('حدّد طالباً واحداً على الأقل', 'warn');
      removeStudents(items);
    };
  }

  async function removeStudents(items) {
    const names = items.slice(0, 5).map((e) => e.student.full_name).join('، ') + (items.length > 5 ? ` و ${items.length - 5} آخرين` : '');
    if (!confirm(`⚠️ حذف ${items.length} طالب نهائياً مع كل درجاتهم في كل السنوات؟\n${names}\n\nإذا انتقل الطالب أو انسحب فالأفضل تغيير حالته بدلاً من الحذف.`)) return;
    const { error } = await supabase.from('students').delete().in('id', items.map((e) => e.student.id));
    if (error) return toast(errorText(error), 'error');
    await logActivity('حذف طلاب', names);
    const gone = new Set(items.map((e) => e.id));
    all = all.filter((e) => !gone.has(e.id));
    toast(`تم حذف ${items.length} طالب`);
    draw();
  }

  async function saveChanges(list) {
    const changed = $$('tr.changed', list);
    if (!changed.length) return toast('لا توجد تعديلات', 'warn');
    const studentUpdates = [];
    const enrollmentUpdates = [];
    for (const tr of changed) {
      const e = byEid(tr.dataset.eid);
      const v = (f) => $(`[data-f="${f}"]`, tr).value.trim();
      const name = v('full_name').replace(/\s+/g, ' ');
      if (!name) {
        $('[data-f="full_name"]', tr).classList.add('cell-err');
        return toast('اسم الطالب لا يمكن أن يكون فارغاً', 'error');
      }
      const number = toWesternDigits(v('student_number')) || null;
      if (!number && e.student.student_number) {
        $('[data-f="student_number"]', tr).classList.add('cell-err');
        return toast('رقم الطالب لا يمكن أن يكون فارغاً. يمكنك تغييره إلى رقم آخر غير مكرر.', 'error');
      }
      const s = { full_name: name, student_number: number, status: v('status') };
      if (s.full_name !== e.student.full_name || s.student_number !== (e.student.student_number || null) || s.status !== e.student.status)
        studentUpdates.push({ e, s });
      const en = { grade: Number(v('grade')), section: v('section') || null };
      if (en.grade !== e.grade || en.section !== (e.section || null)) enrollmentUpdates.push({ e, en });
    }
    try {
      for (const { e, s } of studentUpdates) {
        const { error } = await supabase.from('students').update(s).eq('id', e.student.id);
        if (error) throw Object.assign(error, { who: e.student.full_name });
        Object.assign(e.student, s);
      }
      for (const { e, en } of enrollmentUpdates) {
        const { error } = await supabase.from('enrollments').update(en).eq('id', e.id);
        if (error) throw Object.assign(error, { who: e.student.full_name });
        Object.assign(e, en);
      }
    } catch (err) {
      toast(`${err.who ? err.who + ': ' : ''}${errorText(err)}`, 'error', 6000);
      return;
    }
    const n = new Set([...studentUpdates, ...enrollmentUpdates].map((x) => x.e.id)).size;
    await logActivity('تعديل بيانات طلاب', `${n} طالب — ${sel?.year?.name || ''}`);
    toast(`تم حفظ تعديلات ${n} طالب`);
    // إعادة التحميل لتطبيق الفلتر بعد تغيير الصف أو الشعبة
    await load(read());
  }

  let t;
  $('#st-search', box).addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(draw, 200);
  });
  $('#st-status', box).onchange = draw;

  load(read());
  return { reload: () => load(read()) };
}
