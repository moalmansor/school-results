// صفحة الأهل (عامة، بدون تسجيل دخول)
import { supabase } from '../lib/supabase.js';
import { normalizeCode, isValidCodeFormat } from '../lib/codes.js';
import { summarizeTerm, mergeSecondRound, RESULT, DEFAULT_RULES } from '../lib/calc.js';
import { gradeName } from '../lib/arabic.js';
import { esc, fmtDate, fmtNum, $ } from '../lib/ui.js';

const KEY = 'school-results:saved-codes';
let schoolInfo = null;
let current = null; // { code, name }

function getSaved() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
function setSaved(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* التخزين غير متاح */
  }
}

export async function renderParent(app, initialCode) {
  document.title = 'نتائج الطلاب';
  app.innerHTML = `
    <div class="container narrow">
      <header class="public-header" id="hdr"><h1>نتائج الطلاب</h1></header>
      <div class="card no-print">
        <form id="f" autocomplete="off">
          <label for="code">رمز الطالب</label>
          <input id="code" type="text" class="code-input" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="24" placeholder="XXXXXXXX" aria-describedby="code-help">
          <p class="muted small" id="code-help">الرمز مكتوب على البطاقة التي استلمتموها من المدرسة (8 أحرف وأرقام إنكليزية).</p>
          <button class="btn btn-block btn-lg" id="go" type="submit">عرض النتيجة</button>
        </form>
        <div id="saved"></div>
      </div>
      <div id="msg" aria-live="polite"></div>
      <div id="result"></div>
    </div>
    <footer class="footer no-print"><a href="#/admin">دخول الإدارة</a></footer>`;

  loadSchoolInfo();
  renderSaved();
  $('#f').onsubmit = (e) => {
    e.preventDefault();
    lookup($('#code').value);
  };
  if (initialCode) {
    $('#code').value = normalizeCode(initialCode);
    lookup(initialCode);
  }
}

async function loadSchoolInfo() {
  try {
    if (!schoolInfo) {
      const { data, error } = await supabase.rpc('ping');
      if (error) throw error;
      schoolInfo = data || {};
    }
    const hdr = $('#hdr');
    if (!hdr) return;
    hdr.innerHTML = `${schoolInfo.logo ? `<img src="${esc(schoolInfo.logo)}" alt="شعار المدرسة">` : ''}
      <h1>${esc(schoolInfo.school_name || 'نتائج الطلاب')}</h1>
      <p class="muted no-print">بوابة نتائج الطلاب للأهل</p>`;
    if (schoolInfo.school_name) document.title = `النتائج — ${schoolInfo.school_name}`;
  } catch {
    /* العنوان الافتراضي يكفي */
  }
}

function renderSaved() {
  const box = $('#saved');
  if (!box) return;
  const list = getSaved();
  if (!list.length) {
    box.innerHTML = '';
    return;
  }
  box.innerHTML = `<hr style="border:0;border-top:1px solid var(--border);margin:1rem 0">
    <div class="muted small" style="margin-bottom:.4rem">أبنائي المحفوظون على هذا الجهاز:</div>
    <div class="saved-list">${list
      .map(
        (s) => `<span class="chip ${current && current.code === s.code ? 'active' : ''}">
          <button type="button" class="open" data-code="${esc(s.code)}">👤 ${esc(s.name)}</button>
          <button type="button" class="del" data-del="${esc(s.code)}" title="حذف من القائمة">حذف</button></span>`,
      )
      .join('')}</div>`;
  box.querySelectorAll('[data-code]').forEach((b) => {
    b.onclick = () => {
      $('#code').value = b.dataset.code;
      lookup(b.dataset.code);
    };
  });
  box.querySelectorAll('[data-del]').forEach((b) => {
    b.onclick = () => {
      const item = getSaved().find((s) => s.code === b.dataset.del);
      if (item && !confirm(`حذف "${item.name}" من القائمة المحفوظة على هذا الجهاز؟`)) return;
      setSaved(getSaved().filter((s) => s.code !== b.dataset.del));
      renderSaved();
      updateSaveButton();
    };
  });
}

function showMessage(html, type = 'error') {
  $('#msg').innerHTML = html ? `<div class="alert alert-${type}">${html}</div>` : '';
}

const ERRORS = {
  format: 'الرمز غير مكتمل. يتكوّن الرمز من 8 أحرف وأرقام إنكليزية كما هو مكتوب على البطاقة.',
  not_found: 'الرمز غير صحيح. تأكد من كتابة الرمز كما هو على بطاقة الطالب ثم حاول مرة أخرى.',
  not_published: 'لم تُنشر نتائج هذا الطالب بعد. يرجى المحاولة لاحقاً.',
  rate_limited: 'تم إدخال رموز خاطئة عدة مرات. يرجى الانتظار 15 دقيقة ثم المحاولة مرة أخرى.',
  network: 'تعذّر الاتصال بالخادم. تحقق من اتصالك بالإنترنت وحاول مرة أخرى.',
};

async function lookup(raw) {
  const code = normalizeCode(raw);
  $('#code').value = code;
  $('#result').innerHTML = '';
  if (!isValidCodeFormat(code)) return showMessage(ERRORS.format);
  showMessage('⏳ جارٍ البحث عن النتيجة…', 'info');
  const btn = $('#go');
  btn.disabled = true;
  try {
    const { data, error } = await supabase.rpc('get_results', { code });
    if (error) throw error;
    if (!data || !data.ok) {
      current = null;
      renderSaved();
      return showMessage(ERRORS[data && data.error] || ERRORS.not_found, data && data.error === 'not_published' ? 'warn' : 'error');
    }
    showMessage('');
    current = { code, name: data.student.name };
    // تحديث الاسم المحفوظ إن تغيّر
    const saved = getSaved();
    const item = saved.find((s) => s.code === code);
    if (item && item.name !== current.name) {
      item.name = current.name;
      setSaved(saved);
    }
    renderSaved();
    renderResult(data);
  } catch (err) {
    console.error(err);
    showMessage(ERRORS.network);
  } finally {
    btn.disabled = false;
  }
}

function updateSaveButton() {
  const b = $('#save');
  if (!b || !current) return;
  const isSaved = getSaved().some((s) => s.code === current.code);
  b.textContent = isSaved ? '✓ محفوظ في قائمة أبنائي' : '⭐ حفظ في قائمة أبنائي';
  b.disabled = isSaved;
}

function resultClass(r) {
  return r === RESULT.PASS ? 'result-pass' : r === RESULT.FAIL ? 'result-fail' : r === RESULT.COMPLEMENT ? 'result-comp' : '';
}

function stateBadge(state) {
  if (state === 'pass') return '<span class="badge badge-ok">ناجح</span>';
  if (state === 'fail') return '<span class="badge badge-bad">راسب</span>';
  return '<span class="badge badge-muted">—</span>';
}

function markText(s, mode) {
  if (s.absent) return 'غائب';
  if (mode === 'descriptive') return s.grade ? esc(s.grade) : '—';
  return s.mark === null || s.mark === undefined ? '—' : fmtNum(s.mark);
}

function subjectsTable(rows, mode) {
  const numeric = mode === 'numeric';
  return `<div class="table-wrap"><table class="table">
    <thead><tr><th>المادة</th><th class="c">${numeric ? 'الدرجة' : 'التقدير'}</th>${numeric ? '<th class="c">الدرجة العظمى</th>' : ''}<th class="c">النتيجة</th></tr></thead>
    <tbody>${rows
      .map(
        (s) => `<tr><td>${esc(s.name)}</td>
          <td class="c num ${s.state === 'fail' ? 'mark-fail' : ''}">${markText(s, mode)}</td>
          ${numeric ? `<td class="c num">${fmtNum(s.max)}</td>` : ''}
          <td class="c">${stateBadge(s.state)}</td></tr>`,
      )
      .join('')}</tbody></table></div>`;
}

function datesLine(t) {
  let s = '';
  if (t.published_at) s += `نُشرت بتاريخ ${fmtDate(t.published_at)}`;
  if (t.updated_at) s += `${s ? ' — ' : ''}<strong>تم التحديث بتاريخ ${fmtDate(t.updated_at)}</strong>`;
  return s ? `<p class="muted small" style="margin:.6rem 0 0">${s}</p>` : '';
}

function extrasHtml(t) {
  let h = '';
  if (t.days_absent !== null && t.days_absent !== undefined) h += `<div><div class="l">أيام الغياب</div><div class="v num">${fmtNum(t.days_absent)}</div></div>`;
  if (t.rank) h += `<div><div class="l">الترتيب على الصف</div><div class="v num">${t.rank} من ${t.rank_of}</div></div>`;
  return h;
}

function termCard(t, year, rules) {
  if (t.kind === 'second_round') {
    const final = year.terms.find((x) => x.kind === 'final');
    const merged = mergeSecondRound(final, t);
    const sum = summarizeTerm(merged, rules, { afterSecondRound: true });
    const secondRows = summarizeTerm(t, rules, { afterSecondRound: true }).rows;
    return `<section class="card term-card">
      <h3><span>📝 ${esc(t.name)}</span></h3>
      ${subjectsTable(secondRows, t.mode)}
      <div class="summary">
        <div><div class="l">النتيجة النهائية بعد ${esc(t.name)}</div>
        <div class="v result-big ${resultClass(sum.result)}">${sum.result ? esc(sum.result) : 'غير مكتملة'}</div></div>
        ${t.mode === 'numeric' && sum.percent !== null && final ? `<div><div class="l">النسبة النهائية</div><div class="v num">${fmtNum(sum.percent)}%</div></div>` : ''}
      </div>
      ${t.teacher_note ? `<div class="note-box"><strong>ملاحظة المعلم:</strong> ${esc(t.teacher_note)}</div>` : ''}
      ${datesLine(t)}
    </section>`;
  }
  const sum = summarizeTerm(t, rules);
  const hasSecond = t.kind === 'final' && sum.result === RESULT.COMPLEMENT && year.terms.some((x) => x.kind === 'second_round');
  return `<section class="card term-card">
    <h3><span>📘 ${esc(t.name)}</span></h3>
    ${subjectsTable(sum.rows, t.mode)}
    <div class="summary">
      ${t.mode === 'numeric' ? `<div><div class="l">المجموع</div><div class="v num">${fmtNum(sum.total)} / ${fmtNum(sum.maxTotal)}</div></div>
      <div><div class="l">النسبة</div><div class="v num">${sum.percent === null ? '—' : fmtNum(sum.percent) + '%'}</div></div>` : ''}
      <div><div class="l">النتيجة</div><div class="v result-big ${resultClass(sum.result)}">${sum.result ? esc(sum.result) : 'غير مكتملة'}</div></div>
      ${extrasHtml(t)}
    </div>
    ${hasSecond ? '<p class="alert alert-info small">صدرت نتيجة الدور الثاني — انظر أدناه.</p>' : ''}
    ${t.teacher_note ? `<div class="note-box"><strong>ملاحظة المعلم:</strong> ${esc(t.teacher_note)}</div>` : ''}
    ${datesLine(t)}
  </section>`;
}

function renderResult(data) {
  const rules = { ...DEFAULT_RULES, ...(data.rules || {}) };
  let html = `<div class="card">
    <div class="student-head">
      <div><div class="muted small">اسم الطالب</div><h2>${esc(data.student.name)}</h2></div>
      <div class="actions no-print">
        <button class="btn btn-light" id="save" type="button">⭐ حفظ في قائمة أبنائي</button>
        <button class="btn btn-light" id="print" type="button">🖨️ طباعة</button>
      </div>
    </div></div>
    <section class="official-note" role="note">تنبيه: هذه الوثيقة لا تُعدّ وثيقة رسمية.<br>يرجى مراجعة المدرسة لاستلام النتيجة الرسمية.</section>`;
  for (const y of data.years) {
    html += `<h2 style="margin:1.2rem 0 .6rem">${esc(gradeName(y.grade))}${y.section ? ` — شعبة ${esc(y.section)}` : ''} <span class="muted small">· السنة الدراسية <bdi dir="ltr">${esc(y.year)}</bdi></span></h2>`;
    for (const t of y.terms) html += termCard(t, y, rules);
  }
  $('#result').innerHTML = html;
  updateSaveButton();
  $('#save').onclick = () => {
    if (!current) return;
    const list = getSaved().filter((s) => s.code !== current.code);
    list.push(current);
    setSaved(list);
    renderSaved();
    updateSaveButton();
  };
  $('#print').onclick = () => window.print();
  $('#result').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
