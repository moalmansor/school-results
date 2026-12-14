// أدوات واجهة بسيطة

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function toast(message, type = 'ok', ms = 3500) {
  let box = $('#toasts');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toasts';
    box.setAttribute('aria-live', 'polite');
    document.body.appendChild(box);
  }
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  box.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

/** رسالة خطأ عربية من أخطاء Supabase */
export function errorText(err) {
  if (!err) return 'حدث خطأ غير معروف';
  const m = String(err.message || err);
  const all = `${m} ${err.details || ''}`;
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'تعذّر الاتصال بالخادم. تحقق من الإنترنت وحاول مرة أخرى.';
  if (/duplicate key|unique/i.test(m)) {
    if (/student_number|students_number/.test(all)) return 'رقم الطالب مستخدم مسبقاً لطالب آخر. اكتب رقماً غير مكرر.';
    if (/\bcode\b|_code_/.test(all)) return 'الرمز مستخدم مسبقاً، حاول مرة أخرى.';
    return 'هذه القيمة موجودة مسبقاً (تكرار).';
  }
  if (/foreign key/i.test(m)) return 'لا يمكن الحذف لأن هناك بيانات مرتبطة به.';
  if (/Invalid login credentials/i.test(m)) return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
  if (/Email not confirmed/i.test(m)) return 'البريد الإلكتروني غير مؤكد.';
  if (/Password should be|weak/i.test(m)) return 'كلمة المرور ضعيفة. استخدم 8 أحرف على الأقل.';
  if (/rate limit|too many/i.test(m)) return 'محاولات كثيرة، انتظر قليلاً ثم حاول مرة أخرى.';
  if (/JWT|not authorized|permission denied|row-level security|غير مصرح/i.test(m)) return 'ليست لديك صلاحية لهذا الإجراء. سجّل الدخول مجدداً.';
  return m;
}

export function fmtDate(iso, withTime = false) {
  if (!iso) return '';
  const d = new Date(iso);
  const opts = { year: 'numeric', month: 'long', day: 'numeric' };
  if (withTime) Object.assign(opts, { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleString('ar-u-nu-latn', opts);
}

export function fmtNum(n) {
  if (n === null || n === undefined || n === '') return '';
  const x = Number(n);
  return Number.isInteger(x) ? String(x) : String(Math.round(x * 100) / 100);
}

export function downloadBlob(data, filename, mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

/** اختيار ملف من الجهاز */
export function pickFile(accept = '.xlsx,.xls') {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files[0] || null);
    input.click();
  });
}

/** تعطيل زر أثناء التنفيذ */
export async function busy(btn, fn) {
  const old = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '⏳ جارٍ التنفيذ…';
  try {
    return await fn();
  } finally {
    btn.disabled = false;
    btn.innerHTML = old;
  }
}

/** جدول تقرير الأخطاء */
export function errorReport(errors, title = 'توجد أخطاء في الملف — صحّحها ثم ارفع الملف مرة أخرى') {
  const rows = errors
    .slice(0, 500)
    .map((e) => `<tr><td class="num">${esc(e.row)}</td><td>${esc(e.message)}</td></tr>`)
    .join('');
  return `<div class="alert alert-error"><strong>❌ ${esc(title)}</strong> (${errors.length} خطأ)</div>
    <div class="table-wrap"><table class="table"><thead><tr><th>رقم الصف في Excel</th><th>المشكلة</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${errors.length > 500 ? '<p class="muted">تم عرض أول 500 خطأ فقط.</p>' : ''}`;
}

export function options(list, selected, { valueKey = 'id', labelKey = 'name', empty = null } = {}) {
  let html = empty !== null ? `<option value="">${esc(empty)}</option>` : '';
  for (const item of list) {
    const v = typeof item === 'object' ? item[valueKey] : item;
    const l = typeof item === 'object' ? item[labelKey] : item;
    html += `<option value="${esc(v)}"${String(v) === String(selected ?? '') ? ' selected' : ''}>${esc(l)}</option>`;
  }
  return html;
}

export const STATUS_LABELS = { active: 'فعّال', transferred: 'منقول', withdrawn: 'منسحب', graduated: 'متخرج' };
export const KIND_LABELS = { regular: 'فصل عادي', final: 'نهاية السنة', second_round: 'الدور الثاني' };
