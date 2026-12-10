// المواد وربطها بالصفوف
import { supabase } from '../../lib/supabase.js';
import { ref, loadRef, logActivity } from '../../lib/db.js';
import { GRADES, toWesternDigits } from '../../lib/arabic.js';
import { esc, toast, errorText, busy, $ } from '../../lib/ui.js';

export async function render(el) {
  el.innerHTML = `
    <h1>📚 المواد</h1>
    <div class="card">
      <p class="muted">حدّد لكل مادة الدرجة العظمى ودرجة النجاح والصفوف التي تُدرَّس فيها. (في التقييم الوصفي لا تُستخدم الدرجات.)</p>
      <div id="list"></div>
    </div>
    <div class="card">
      <h2>إضافة مادة</h2>
      <div class="grid">
        <div class="field"><label>اسم المادة</label><input id="n-name" type="text" placeholder="مثال: التربية الفنية"></div>
        <div class="field"><label>الدرجة العظمى</label><input id="n-max" type="number" value="100" min="1"></div>
        <div class="field"><label>درجة النجاح</label><input id="n-pass" type="number" value="50" min="0"></div>
        <div class="field"><label>الترتيب</label><input id="n-order" type="number" value="${ref.subjects.length + 1}"></div>
      </div>
      <div class="field" style="margin-top:.6rem"><label>الصفوف</label>
        <div class="actions">${GRADES.map((g) => `<label class="check"><input type="checkbox" data-ng="${g}" checked> ${g}</label>`).join('')}</div></div>
      <button class="btn" id="add">➕ إضافة المادة</button>
    </div>`;
  renderList();

  $('#add').onclick = (e) =>
    busy(e.currentTarget, async () => {
      const row = readRow({
        name: $('#n-name').value,
        max: $('#n-max').value,
        pass: $('#n-pass').value,
        order: $('#n-order').value,
      });
      if (!row) return;
      const { data, error } = await supabase.from('subjects').insert(row).select().single();
      if (error) return toast(errorText(error), 'error');
      const grades = GRADES.filter((g) => $(`[data-ng="${g}"]`).checked);
      if (grades.length) {
        const { error: e2 } = await supabase.from('grade_subjects').insert(grades.map((g) => ({ grade: g, subject_id: data.id })));
        if (e2) return toast(errorText(e2), 'error');
      }
      await logActivity('إضافة مادة', row.name);
      await loadRef(true);
      $('#n-name').value = '';
      renderList();
      toast('تمت إضافة المادة');
    });
}

function readRow({ name, max, pass, order }) {
  const row = {
    name: String(name).trim(),
    max_mark: Number(toWesternDigits(max)),
    pass_mark: Number(toWesternDigits(pass)),
    sort_order: Number(toWesternDigits(order)) || 0,
  };
  if (!row.name) return toast('اكتب اسم المادة', 'error'), null;
  if (!(row.max_mark > 0)) return toast('الدرجة العظمى يجب أن تكون أكبر من صفر', 'error'), null;
  if (!(row.pass_mark >= 0 && row.pass_mark <= row.max_mark)) return toast('درجة النجاح يجب أن تكون بين صفر والدرجة العظمى', 'error'), null;
  return row;
}

function renderList() {
  const box = $('#list');
  if (!ref.subjects.length) {
    box.innerHTML = '<p class="muted">لا توجد مواد بعد.</p>';
    return;
  }
  const has = (g, id) => ref.gradeSubjects.some((x) => x.grade === g && x.subject_id === id);
  box.innerHTML = `<div class="table-wrap"><table class="table">
    <thead><tr><th>المادة</th><th>العظمى</th><th>النجاح</th><th>الترتيب</th>${GRADES.map((g) => `<th class="c">ص${g}</th>`).join('')}<th></th></tr></thead>
    <tbody>${ref.subjects
      .map(
        (s) => `<tr data-id="${s.id}">
        <td><input type="text" data-f="name" value="${esc(s.name)}" style="min-width:150px"></td>
        <td><input type="number" data-f="max" value="${esc(Number(s.max_mark))}" class="mark"></td>
        <td><input type="number" data-f="pass" value="${esc(Number(s.pass_mark))}" class="mark"></td>
        <td><input type="number" data-f="order" value="${esc(s.sort_order)}" class="mark"></td>
        ${GRADES.map((g) => `<td class="c"><input type="checkbox" data-g="${g}" ${has(g, s.id) ? 'checked' : ''} title="الصف ${g}" style="width:20px;height:20px"></td>`).join('')}
        <td class="actions"><button class="btn btn-light btn-sm" data-save>حفظ</button><button class="btn btn-danger btn-sm" data-del>حذف</button></td>
      </tr>`,
      )
      .join('')}</tbody></table></div>`;

  box.querySelectorAll('tr[data-id]').forEach((tr) => {
    const id = Number(tr.dataset.id);
    $('[data-save]', tr).onclick = (e) =>
      busy(e.currentTarget, async () => {
        const row = readRow({
          name: $('[data-f=name]', tr).value,
          max: $('[data-f=max]', tr).value,
          pass: $('[data-f=pass]', tr).value,
          order: $('[data-f=order]', tr).value,
        });
        if (!row) return;
        const { error } = await supabase.from('subjects').update(row).eq('id', id);
        if (error) return toast(errorText(error), 'error');
        const want = GRADES.filter((g) => $(`[data-g="${g}"]`, tr).checked);
        const remove = GRADES.filter((g) => !want.includes(g));
        if (remove.length) {
          const { error: e1 } = await supabase.from('grade_subjects').delete().eq('subject_id', id).in('grade', remove);
          if (e1) return toast(errorText(e1), 'error');
        }
        if (want.length) {
          const { error: e2 } = await supabase
            .from('grade_subjects')
            .upsert(want.map((g) => ({ grade: g, subject_id: id })), { onConflict: 'grade,subject_id', ignoreDuplicates: true });
          if (e2) return toast(errorText(e2), 'error');
        }
        await logActivity('تعديل مادة', `${row.name} — الصفوف: ${want.join('، ') || 'لا شيء'}`);
        await loadRef(true);
        toast('تم الحفظ');
      });
    $('[data-del]', tr).onclick = async () => {
      const s = ref.subjects.find((x) => x.id === id);
      if (!confirm(`⚠️ حذف مادة "${s.name}" سيحذف كل درجاتها المسجلة. إذا أردت فقط إزالتها من صف معيّن فألغِ تحديد الصف واضغط حفظ.\n\nهل تريد الحذف نهائياً؟`)) return;
      const { error } = await supabase.from('subjects').delete().eq('id', id);
      if (error) return toast(errorText(error), 'error');
      await logActivity('حذف مادة', s.name);
      await loadRef(true);
      renderList();
      toast('تم الحذف');
    };
  });
}
