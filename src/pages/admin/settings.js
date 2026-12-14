// الإعدادات: المدرسة، القواعد، نوع التقييم، السنوات، الفصول
import { supabase } from '../../lib/supabase.js';
import { ref, loadRef, logActivity, q } from '../../lib/db.js';
import { GRADES, gradeName, toWesternDigits } from '../../lib/arabic.js';
import { esc, toast, errorText, busy, options, $, $$, KIND_LABELS } from '../../lib/ui.js';

export async function render(el) {
  const s = ref.settings;
  el.innerHTML = `
  <h1>⚙️ الإعدادات</h1>

  <section class="card">
    <h2>بيانات المدرسة</h2>
    <div class="field"><label for="school_name">اسم المدرسة</label><input id="school_name" type="text" value="${esc(s.school_name)}"></div>
    <div class="field"><label>الشعار</label>
      <div class="actions">
        <img id="logo-preview" src="${esc(s.logo || '')}" alt="" style="max-height:72px;max-width:120px;${s.logo ? '' : 'display:none'}">
        <button class="btn btn-light btn-sm" id="logo-pick" type="button">اختيار صورة…</button>
        <button class="btn btn-danger btn-sm" id="logo-remove" type="button">إزالة الشعار</button>
      </div>
      <p class="muted small">يُصغَّر الشعار تلقائياً. يفضّل صورة مربعة بخلفية بيضاء أو شفافة.</p>
    </div>
    <div class="field"><label for="site_url">رابط الموقع (اختياري — يظهر في بطاقات الرموز ورمز QR)</label>
      <input id="site_url" type="url" class="ltr" placeholder="${esc(location.origin + location.pathname)}" value="${esc(s.site_url || '')}">
      <p class="muted small">اتركه فارغاً لاستخدام رابط هذا الموقع تلقائياً.</p></div>
  </section>

  <section class="card">
    <h2>قواعد النتيجة وما يظهر للأهل</h2>
    <div class="grid">
      <div class="field"><label for="complement_max">الحد الأعلى لمواد "مكمل"</label>
        <input id="complement_max" type="number" min="0" max="20" value="${esc(s.complement_max)}">
      </div>
      <div class="field"><label for="sections">الشعب (افصل بينها بفاصلة)</label>
        <input id="sections" type="text" value="${esc((s.sections || []).join('، '))}">
      </div>
    </div>
    <p class="muted small">مثال: إذا كانت القيمة 2 ← الرسوب في مادة أو مادتين = <strong>مكمل</strong>، وفي أكثر من ذلك = <strong>راسب</strong>. صفر يعني لا يوجد مكمل.</p>
    <label class="check"><input type="checkbox" id="absent_is_fail" ${s.absent_is_fail ? 'checked' : ''}> الغائب في مادة يُعتبر راسباً فيها</label>
    <label class="check"><input type="checkbox" id="show_days_absent" ${s.show_days_absent ? 'checked' : ''}> إظهار أيام الغياب للأهل</label>
    <label class="check"><input type="checkbox" id="show_teacher_note" ${s.show_teacher_note ? 'checked' : ''}> إظهار ملاحظة المعلم للأهل</label>
    <label class="check"><input type="checkbox" id="show_rank" ${s.show_rank ? 'checked' : ''}> إظهار ترتيب الطالب على الصف (للدرجات الرقمية فقط)</label>
    <div class="actions" style="margin-top:1rem"><button class="btn" id="save-settings">💾 حفظ الإعدادات</button></div>
  </section>

  <section class="card">
    <h2>نوع التقييم لكل صف</h2>
    <div class="grid">${GRADES.map(
      (g) => `<div class="field"><label>${gradeName(g)}</label><select data-mode="${g}">
        <option value="numeric" ${ref.modes[g] !== 'descriptive' ? 'selected' : ''}>درجات رقمية</option>
        <option value="descriptive" ${ref.modes[g] === 'descriptive' ? 'selected' : ''}>تقييم وصفي</option></select></div>`,
    ).join('')}</div>
    <p class="muted small">التقييم الوصفي: ممتاز، جيد جداً، جيد، متوسط، مقبول، ضعيف (ضعيف = راسب).</p>
    <div class="actions"><button class="btn" id="save-modes">💾 حفظ نوع التقييم</button></div>
  </section>

  <section class="card">
    <h2>السنوات الدراسية</h2>
    <div id="years"></div>
    <div class="actions" style="margin-top:.8rem">
      <input id="new-year" type="text" class="ltr" placeholder="2026-2027" style="max-width:200px">
      <button class="btn" id="add-year">➕ إضافة سنة</button>
    </div>
  </section>

  <section class="card">
    <h2>الفصول والأدوار</h2>
    <p class="muted small">"نهاية السنة" تُستخدم لحساب المكملين، و"الدور الثاني" لدرجات المكملين فقط.<br>
    <strong>المجموعة:</strong> الامتحانات التي لها نفس اسم المجموعة (مثل "الفصل الأول") تظهر للأهل في جدول واحد، كل امتحان في عمود باسم "عنوان العمود".
    فعّل <strong>المعدل</strong> ليحسب النظام معدل امتحانات المجموعة لكل مادة (الغائب يُحسب صفراً، والامتحان الذي لم تُدخل درجته لا يدخل في المعدل). اترك المجموعة فارغة للامتحان المنفرد مثل "نصف السنة".<br>
    <strong>في النتيجة النهائية:</strong> السعي السنوي = (معدل الفصل الأول + نصف السنة + معدل الفصل الثاني) ÷ 3، والدرجة النهائية = (السعي السنوي + الامتحان النهائي) ÷ 2. للامتحان النهائي تُستخدم آخر محاولة لها درجة.</p>
    <div id="terms"></div>
    <div class="grid" style="margin-top:.8rem">
      <div class="field"><label>اسم الفصل</label><input id="new-term" type="text" placeholder="مثال: الفصل الأول — الامتحان الأول"></div>
      <div class="field"><label>النوع</label><select id="new-term-kind">${options(Object.entries(KIND_LABELS).map(([id, name]) => ({ id, name })), 'regular')}</select></div>
      <div class="field"><label>المجموعة (اختياري)</label><input id="new-term-group" type="text" placeholder="مثال: الفصل الأول"></div>
      <div class="field"><label>عنوان العمود (اختياري)</label><input id="new-term-label" type="text" placeholder="مثال: الامتحان الأول"></div>
      <div class="field"><label>الترتيب</label><input id="new-term-order" type="number" value="${Math.max(0, ...ref.terms.map((t) => Number(t.sort_order) || 0)) + 1}"></div>
      <div class="field"><button class="btn" id="add-term">➕ إضافة فصل</button></div>
    </div>
  </section>`;

  renderYears();
  renderTerms();

  let logo = s.logo || null;
  $('#logo-pick').onclick = async () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async () => {
      const f = input.files[0];
      if (!f) return;
      try {
        logo = await resizeImage(f, 256);
        $('#logo-preview').src = logo;
        $('#logo-preview').style.display = '';
        toast('تم اختيار الشعار — اضغط "حفظ الإعدادات"', 'warn');
      } catch {
        toast('تعذّر قراءة الصورة', 'error');
      }
    };
    input.click();
  };
  $('#logo-remove').onclick = () => {
    logo = null;
    $('#logo-preview').style.display = 'none';
    toast('اضغط "حفظ الإعدادات" لتأكيد الإزالة', 'warn');
  };

  $('#save-settings').onclick = (e) =>
    busy(e.currentTarget, async () => {
      const name = $('#school_name').value.trim();
      if (!name) return toast('اكتب اسم المدرسة', 'error');
      const sections = $('#sections').value.split(/[,،؛;]/).map((x) => x.trim()).filter(Boolean);
      const cm = Number(toWesternDigits($('#complement_max').value));
      if (!Number.isInteger(cm) || cm < 0 || cm > 20) return toast('الحد الأعلى للمكمل يجب أن يكون رقماً من 0 إلى 20', 'error');
      const { error } = await supabase
        .from('settings')
        .update({
          school_name: name,
          logo,
          site_url: $('#site_url').value.trim() || null,
          sections,
          complement_max: cm,
          absent_is_fail: $('#absent_is_fail').checked,
          show_days_absent: $('#show_days_absent').checked,
          show_teacher_note: $('#show_teacher_note').checked,
          show_rank: $('#show_rank').checked,
        })
        .eq('id', 1);
      if (error) return toast(errorText(error), 'error');
      await logActivity('تعديل الإعدادات');
      await loadRef(true);
      toast('تم حفظ الإعدادات');
    });

  $('#save-modes').onclick = (e) =>
    busy(e.currentTarget, async () => {
      const rows = $$('[data-mode]').map((s) => ({ grade: Number(s.dataset.mode), grading_mode: s.value }));
      const { error } = await supabase.from('grade_settings').upsert(rows);
      if (error) return toast(errorText(error), 'error');
      await logActivity('تعديل نوع التقييم', rows.map((r) => `${gradeName(r.grade)}: ${r.grading_mode === 'numeric' ? 'رقمي' : 'وصفي'}`).join('، '));
      await loadRef(true);
      toast('تم الحفظ');
    });

  $('#add-year').onclick = (e) =>
    busy(e.currentTarget, async () => {
      const name = toWesternDigits($('#new-year').value).replace(/\s+/g, '').replace(/[\/\\]/g, '-');
      if (!/^\d{4}-\d{4}$/.test(name)) return toast('اكتب السنة بالشكل 2026-2027', 'error');
      const { error } = await supabase.from('academic_years').insert({ name, is_current: ref.years.length === 0 });
      if (error) return toast(errorText(error), 'error');
      await logActivity('إضافة سنة دراسية', name);
      await loadRef(true);
      $('#new-year').value = '';
      renderYears();
      toast('تمت إضافة السنة');
    });

  $('#add-term').onclick = (e) =>
    busy(e.currentTarget, async () => {
      const name = $('#new-term').value.trim();
      if (!name) return toast('اكتب اسم الفصل', 'error');
      const { error } = await supabase
        .from('terms')
        .insert({
          name,
          kind: $('#new-term-kind').value,
          ...('group_name' in (ref.terms[0] || {}) ? { group_name: $('#new-term-group').value.trim() || null, exam_label: $('#new-term-label').value.trim() || null } : {}),
          sort_order: Number(toWesternDigits($('#new-term-order').value)) || 0,
        });
      if (error) return toast(errorText(error), 'error');
      await logActivity('إضافة فصل', name);
      await loadRef(true);
      $('#new-term').value = '';
      renderTerms();
      toast('تمت إضافة الفصل');
    });
}

function renderYears() {
  const box = $('#years');
  if (!ref.years.length) {
    box.innerHTML = '<p class="muted">لا توجد سنوات بعد.</p>';
    return;
  }
  box.innerHTML = `<div class="table-wrap"><table class="table"><thead><tr><th>السنة</th><th>الحالة</th><th></th></tr></thead><tbody>
    ${ref.years
      .map(
        (y) => `<tr><td class="num">${esc(y.name)}</td>
        <td>${y.is_current ? '<span class="badge badge-ok">السنة الحالية</span>' : ''}</td>
        <td class="actions">${y.is_current ? '' : `<button class="btn btn-light btn-sm" data-current="${y.id}">اجعلها الحالية</button>`}
          <button class="btn btn-danger btn-sm" data-del-year="${y.id}">حذف</button></td></tr>`,
      )
      .join('')}</tbody></table></div>`;
  box.querySelectorAll('[data-current]').forEach(
    (b) =>
      (b.onclick = () =>
        busy(b, async () => {
          const id = Number(b.dataset.current);
          await q(supabase.from('academic_years').update({ is_current: false }).eq('is_current', true));
          await q(supabase.from('academic_years').update({ is_current: true }).eq('id', id));
          await logActivity('تغيير السنة الحالية', ref.years.find((y) => y.id === id)?.name);
          await loadRef(true);
          renderYears();
          toast('تم تغيير السنة الحالية');
        })),
  );
  box.querySelectorAll('[data-del-year]').forEach(
    (b) =>
      (b.onclick = async () => {
        const y = ref.years.find((x) => x.id === Number(b.dataset.delYear));
        const typed = prompt(`⚠️ حذف السنة ${y.name} سيحذف كل تسجيلات الطلاب ودرجاتهم في هذه السنة نهائياً.\nللتأكيد اكتب السنة كما هي: ${y.name}`);
        if (typed === null) return;
        if (toWesternDigits(typed.trim()) !== y.name) return toast('لم يتم الحذف — النص غير مطابق', 'warn');
        const { error } = await supabase.from('academic_years').delete().eq('id', y.id);
        if (error) return toast(errorText(error), 'error');
        await logActivity('حذف سنة دراسية', y.name);
        await loadRef(true);
        renderYears();
        toast('تم الحذف');
      }),
  );
}

const FINAL_PARTS = [
  { id: '', name: '— لا يدخل' },
  { id: 's1', name: 'الفصل الأول' },
  { id: 'mid', name: 'نصف السنة' },
  { id: 's2', name: 'الفصل الثاني' },
  { id: 'final', name: 'الامتحان النهائي' },
];

function renderTerms() {
  const box = $('#terms');
  const kinds = Object.entries(KIND_LABELS).map(([id, name]) => ({ id, name }));
  box.innerHTML = `<div class="table-wrap"><table class="table"><thead><tr><th>الاسم</th><th>النوع</th><th>المجموعة</th><th>عنوان العمود</th><th class="c">المعدل</th><th>في النتيجة النهائية</th><th>الترتيب</th><th></th></tr></thead><tbody>
    ${ref.terms
      .map(
        (t) => `<tr data-term="${t.id}">
        <td><input type="text" data-f="name" value="${esc(t.name)}" style="min-width:250px"></td>
        <td><select data-f="kind">${options(kinds, t.kind)}</select></td>
        <td><input type="text" data-f="group_name" value="${esc(t.group_name || '')}" style="min-width:120px"></td>
        <td><input type="text" data-f="exam_label" value="${esc(t.exam_label || '')}" style="min-width:120px"></td>
        <td class="c"><input type="checkbox" data-f="group_average" ${t.group_average ? 'checked' : ''}></td>
        <td><select data-f="final_part">${options(FINAL_PARTS, t.final_part || '')}</select></td>
        <td><input type="number" data-f="sort_order" value="${esc(t.sort_order)}" style="width:80px"></td>
        <td class="actions"><button class="btn btn-light btn-sm" data-save>حفظ</button><button class="btn btn-danger btn-sm" data-del>حذف</button></td></tr>`,
      )
      .join('')}</tbody></table></div>`;
  box.querySelectorAll('tr[data-term]').forEach((tr) => {
    const id = Number(tr.dataset.term);
    $('[data-save]', tr).onclick = (e) =>
      busy(e.currentTarget, async () => {
        const row = {
          name: $('[data-f=name]', tr).value.trim(),
          kind: $('[data-f=kind]', tr).value,
          sort_order: Number(toWesternDigits($('[data-f=sort_order]', tr).value)) || 0,
        };
        // هذه الأعمدة موجودة فقط بعد تشغيل ملفي التحديث 08 و 09
        const t0 = ref.terms.find((x) => x.id === id) || {};
        if ('group_name' in t0) {
          row.group_name = $('[data-f=group_name]', tr).value.trim() || null;
          row.exam_label = $('[data-f=exam_label]', tr).value.trim() || null;
          row.group_average = $('[data-f=group_average]', tr).checked;
        }
        if ('final_part' in t0) row.final_part = $('[data-f=final_part]', tr).value || null;
        if (!row.name) return toast('اكتب اسم الفصل', 'error');
        const { error } = await supabase.from('terms').update(row).eq('id', id);
        if (error) return toast(errorText(error), 'error');
        await logActivity('تعديل فصل', row.name);
        await loadRef(true);
        toast('تم الحفظ');
      });
    $('[data-del]', tr).onclick = async () => {
      const t = ref.terms.find((x) => x.id === id);
      if (!confirm(`⚠️ حذف "${t.name}" سيحذف كل الدرجات المسجلة فيه في كل السنوات. هل أنت متأكد؟`)) return;
      const { error } = await supabase.from('terms').delete().eq('id', id);
      if (error) return toast(errorText(error), 'error');
      await logActivity('حذف فصل', t.name);
      await loadRef(true);
      renderTerms();
      toast('تم الحذف');
    };
  });
}

/** تصغير الصورة إلى حجم مناسب وإرجاعها كـ data URL */
function resizeImage(file, max) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}
