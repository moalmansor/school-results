// الدرجات: قالب Excel، رفع، وجدول تعديل على الشاشة
import { supabase } from '../../lib/supabase.js';
import { ref, q, rulesFromSettings, loadEnrollments, loadResults, loadExtras, subjectsForGrade, upsertResults, upsertExtras, deleteResults, logActivity } from '../../lib/db.js';
import { gradeName, toWesternDigits } from '../../lib/arabic.js';
import { parseMarkCell, groupExams, finalFromTerms, DESCRIPTIVE_GRADES, ABSENT } from '../../lib/calc.js';
import { validateResultRows } from '../../lib/validate.js';
import { esc, toast, errorText, busy, pickFile, errorReport, fmtNum, fmtDate, $, $$ } from '../../lib/ui.js';
import { selectorBar, noYearsMessage, modeLabel, resultBadge } from './common.js';

export async function render(el) {
  if (!ref.years.length) {
    el.innerHTML = `<h1>📝 الدرجات</h1>${noYearsMessage()}`;
    return;
  }
  el.innerHTML = `
    <h1>📝 الدرجات</h1>
    <div class="card"><div id="sel"></div>
      <div class="actions" style="margin-top:.8rem">
        <button class="btn btn-light" id="tpl">⬇️ تنزيل قالب الدرجات</button>
        <button class="btn" id="upload">⬆️ رفع ملف الدرجات</button>
        <button class="btn btn-light" id="avg" hidden style="display:none">📊 عرض المعدل</button>
        <button class="btn btn-light" id="final">🏁 النتيجة النهائية</button>
      </div>
      <p class="muted small">القالب يحتوي على الطلاب الفعّالين والمواد، مع الدرجات المسجلة سابقاً. يمكنك رفعه أكثر من مرة؛ الخلايا الفارغة لا تغيّر شيئاً. اكتب "غائب" للطالب الغائب.</p>
      <div id="report"></div>
    </div>
    <div id="grid"></div>`;

  let ctx = null;
  const read = selectorBar($('#sel'), { grade: true, section: true, term: true, termKinds: ['regular', 'final'] }, (sel) => load(sel));

  async function load(sel) {
    $('#report').innerHTML = '';
    const avgBtn = $('#avg');
    if (!avgBtn) return; // الصفحة تغيّرت
    const group = sel.term && sel.term.group_name && sel.term.group_average ? groupTerms(sel.term) : null;
    avgBtn.hidden = !group;
    avgBtn.style.display = group ? '' : 'none';
    if (group) avgBtn.textContent = `📊 عرض معدل ${sel.term.group_name}`;
    const grid = $('#grid');
    grid.innerHTML = '<div class="loading">جارٍ التحميل…</div>';
    if (!sel.term) {
      grid.innerHTML = '<div class="alert alert-warn">لا توجد فصول. أضفها من الإعدادات.</div>';
      return;
    }
    const subjects = subjectsForGrade(sel.grade);
    const mode = ref.modes[sel.grade] || 'numeric';
    const enrollments = await loadEnrollments({ yearId: sel.yearId, grade: sel.grade, section: sel.section, activeOnly: true });
    const ids = enrollments.map((e) => e.id);
    const resRows = ids.length ? await loadResults(ids, [sel.termId]) : [];
    const showDays = !!ref.settings.show_days_absent;
    const showNote = !!ref.settings.show_teacher_note;
    const extraRows = ids.length && (showDays || showNote) ? await loadExtras(ids, sel.termId) : [];
    const pub = await q(supabase.from('publications').select('*').eq('year_id', sel.yearId).eq('grade', sel.grade).eq('term_id', sel.termId).maybeSingle());
    ctx = {
      sel,
      mode,
      subjects,
      enrollments,
      showDays,
      showNote,
      results: new Map(resRows.map((r) => [`${r.enrollment_id}|${r.subject_id}`, r])),
      extras: new Map(extraRows.map((x) => [x.enrollment_id, x])),
    };
    renderGrid(grid, ctx, pub);
  }

  $('#avg').onclick = (ev) =>
    busy(ev.currentTarget, async () => {
      if (!ctx || !ctx.enrollments.length || !ctx.subjects.length) return toast('لا يوجد طلاب أو مواد في هذا الاختيار', 'warn');
      const terms = groupTerms(ctx.sel.term);
      const rows = await loadResults(ctx.enrollments.map((e) => e.id), terms.map((t) => t.id));
      $('#report').innerHTML = '';
      renderAverages($('#grid'), ctx, terms, rows);
    });

  $('#final').onclick = (ev) =>
    busy(ev.currentTarget, async () => {
      if (!ctx || !ctx.enrollments.length || !ctx.subjects.length) return toast('لا يوجد طلاب أو مواد في هذا الاختيار', 'warn');
      const terms = ref.terms.filter((t) => t.final_part);
      if (!terms.length) return toast('لم تُحدَّد امتحانات النتيجة النهائية. شغّل ملف التحديث 09 أو حدّدها من الإعدادات.', 'error', 6000);
      const rows = await loadResults(ctx.enrollments.map((e) => e.id), terms.map((t) => t.id));
      $('#report').innerHTML = '';
      renderFinal($('#grid'), ctx, terms, rows);
    });

  $('#tpl').onclick = async () => {
    if (!ctx) return;
    if (!ctx.subjects.length) return toast('لا توجد مواد لهذا الصف', 'error');
    if (!ctx.enrollments.length) return toast('لا يوجد طلاب فعّالون في هذا الاختيار', 'error');
    const { downloadResultsTemplate } = await import('../../lib/excel.js');
    downloadResultsTemplate({ ...ctx, year: ctx.sel.year, grade: ctx.sel.grade, term: ctx.sel.term, section: ctx.sel.section, extrasMap: ctx.extras });
  };

  $('#upload').onclick = async () => {
    if (!ctx) return;
    const file = await pickFile();
    if (!file) return;
    const report = $('#report');
    report.innerHTML = '<div class="loading">⏳ جارٍ فحص الملف…</div>';
    try {
      const { readWorkbook, sheetRows, readMeta } = await import('../../lib/excel.js');
      const wb = await readWorkbook(file);
      const meta = readMeta(wb);
      const { sel } = ctx;
      if (meta && (meta.type !== 'results' || Number(meta.year_id) !== sel.yearId || Number(meta.grade) !== sel.grade || Number(meta.term_id) !== sel.termId)) {
        const y = ref.years.find((x) => x.id === Number(meta.year_id));
        const t = ref.terms.find((x) => x.id === Number(meta.term_id));
        report.innerHTML = `<div class="alert alert-error">هذا الملف خاص بـ ${meta.type === 'second_round' ? 'الدور الثاني' : `${esc(gradeName(meta.grade))} — ${esc(t?.name || '؟')} — <bdi dir="ltr">${esc(y?.name || '؟')}</bdi>`}، بينما الاختيار الحالي ${esc(gradeName(sel.grade))} — ${esc(sel.term.name)} — <bdi dir="ltr">${esc(sel.year.name)}</bdi>. غيّر الاختيار أعلاه أو ارفع الملف الصحيح.</div>`;
        return;
      }
      // كل طلاب الصف الفعّالين (بغض النظر عن الشعبة المختارة)
      const all = await loadEnrollments({ yearId: sel.yearId, grade: sel.grade, activeOnly: true });
      const students = new Map(all.map((e) => [e.id, { name: e.student.full_name }]));
      const { rows, firstRow } = sheetRows(wb, 'الدرجات');
      const { updates, extras, errors } = validateResultRows(rows, { mode: ctx.mode, subjects: ctx.subjects, students, termName: sel.term.name }, firstRow);
      if (errors.length) {
        report.innerHTML = errorReport(errors);
        return;
      }
      if (!updates.length && !extras.length) {
        report.innerHTML = '<div class="alert alert-warn">لا توجد درجات في الملف.</div>';
        return;
      }
      const nStudents = new Set([...updates, ...extras].map((u) => u.enrollment_id)).size;
      report.innerHTML = `<div class="alert alert-ok">✅ الملف سليم: ${updates.length} درجة لـ ${nStudents} طالب${extras.length ? ` (+ بيانات إضافية لـ ${extras.length} طالب)` : ''}.</div>
        <button class="btn btn-lg" id="confirm">💾 حفظ الدرجات</button>`;
      $('#confirm').onclick = (e) =>
        busy(e.currentTarget, async () => {
          try {
            await upsertResults(updates.map((u) => ({ ...u, term_id: sel.termId })));
            if (extras.length) await upsertExtras(extras.map((x) => ({ ...x, term_id: sel.termId })));
            await logActivity('رفع درجات', `${sel.year.name} — ${gradeName(sel.grade)} — ${sel.term.name} — ${updates.length} درجة`);
            report.innerHTML = `<div class="alert alert-ok">✅ تم حفظ ${updates.length} درجة.</div>`;
            toast('تم حفظ الدرجات');
            await load(read());
          } catch (err) {
            toast(errorText(err), 'error');
          }
        });
    } catch (err) {
      console.error(err);
      report.innerHTML = `<div class="alert alert-error">تعذّرت قراءة الملف: ${esc(errorText(err))}</div>`;
    }
  };

  load(read());
}

/** امتحانات نفس المجموعة (مثل الفصل الأول) بالترتيب */
function groupTerms(term) {
  return ref.terms.filter((t) => t.group_name && t.group_name === term.group_name);
}

/** جدول للعرض فقط: درجات امتحانات المجموعة ومعدلها لكل طالب ومادة */
function renderAverages(grid, ctx, terms, resRows) {
  const { subjects, enrollments, sel, mode } = ctx;
  if (mode !== 'numeric') {
    grid.innerHTML = '<div class="alert alert-info">المعدل يُحسب فقط للصفوف التي تستخدم الدرجات الرقمية.</div>';
    return;
  }
  const res = new Map(resRows.map((r) => [`${r.enrollment_id}|${r.term_id}|${r.subject_id}`, r]));
  const data = enrollments.map((e) => {
    const g = groupExams(
      terms.map((t) => ({
        label: t.exam_label || t.name,
        mode,
        subjects: subjects.map((s) => {
          const r = res.get(`${e.id}|${t.id}|${s.id}`);
          return { name: s.name, max: s.max_mark, mark: r ? r.mark : null, absent: !!r?.absent };
        }),
      })),
    );
    return { e, rows: g.rows };
  });
  const cellText = (c) => (!c ? '' : c.absent ? ABSENT : fmtNum(c.mark));
  const short = (t) => t.exam_label || t.name;
  grid.innerHTML = `<div class="card">
      <div class="actions" style="justify-content:space-between;margin-bottom:.6rem">
        <h2 style="margin:0">📊 معدل ${esc(sel.term.group_name)} <span class="muted small">— ${esc(gradeName(sel.grade))} · <bdi dir="ltr">${esc(sel.year.name)}</bdi></span></h2>
        <span class="actions"><button class="btn btn-light" id="avg-xlsx">⬇️ تصدير Excel</button><button class="btn btn-light" id="avg-back">↩️ رجوع لإدخال الدرجات</button></span>
      </div>
      <p class="muted small">للعرض فقط. المعدل = متوسط الامتحانات التي أُدخلت درجتها (الغائب يُحسب صفراً، والفارغ لا يدخل في المعدل). لا يحدد النظام نجاحاً أو رسوباً هنا.</p>
      <div class="table-wrap" style="max-height:70vh"><table class="table">
        <thead><tr><th rowspan="2">#</th><th rowspan="2">الاسم</th><th rowspan="2">الشعبة</th>${subjects.map((s) => `<th class="c" colspan="${terms.length + 1}">${esc(s.name)}</th>`).join('')}</tr>
        <tr>${subjects.map(() => terms.map((t) => `<th class="c small">${esc(short(t))}</th>`).join('') + '<th class="c small">المعدل</th>').join('')}</tr></thead>
        <tbody>${data
          .map(
            ({ e, rows }, i) => `<tr><td class="num">${i + 1}</td><td style="white-space:nowrap">${esc(e.student.full_name)}</td><td>${esc(e.section || '')}</td>
            ${rows.map((r) => r.cells.map((c) => `<td class="c num">${cellText(c) || '—'}</td>`).join('') + `<td class="c num"><strong>${r.average === null ? '—' : fmtNum(r.average)}</strong></td>`).join('')}</tr>`,
          )
          .join('')}</tbody></table></div>
    </div>`;
  $('#avg-back', grid).onclick = () => $('#sel-term')?.dispatchEvent(new Event('change'));
  $('#avg-xlsx', grid).onclick = async () => {
    const { exportSheets } = await import('../../lib/excel.js');
    const head = ['اسم الطالب', 'الشعبة', 'رقم الطالب'];
    for (const s of subjects) {
      for (const t of terms) head.push(`${s.name} — ${short(t)}`);
      head.push(`${s.name} — المعدل`);
    }
    const out = [head];
    for (const { e, rows } of data) {
      const line = [e.student.full_name, e.section || '', e.student.student_number || ''];
      for (const r of rows) {
        for (const c of r.cells) line.push(!c ? '' : c.absent ? ABSENT : Number(c.mark));
        line.push(r.average === null ? '' : r.average);
      }
      out.push(line);
    }
    const termIdx = ref.terms.filter((t) => t.group_name).map((t) => t.group_name);
    const gi = [...new Set(termIdx)].indexOf(sel.term.group_name) + 1;
    exportSheets([{ name: 'المعدل', rows: out, widths: head.map((_, i) => (i === 0 ? 30 : 14)) }], `average_group${gi}_grade${sel.grade}_${String(sel.year.name).replace(/[^0-9A-Za-z-]/g, '')}.xlsx`);
  };
}

/** جدول للعرض فقط: النتيجة النهائية لكل طالب (من كل الدرجات المُدخلة، منشورة أو لا) */
function renderFinal(grid, ctx, terms, resRows) {
  const { subjects, enrollments, sel, mode } = ctx;
  if (mode !== 'numeric') {
    grid.innerHTML = '<div class="alert alert-info">النتيجة النهائية تُحسب فقط للصفوف التي تستخدم الدرجات الرقمية.</div>';
    return;
  }
  const rules = rulesFromSettings(ref.settings);
  const res = new Map(resRows.map((r) => [`${r.enrollment_id}|${r.term_id}|${r.subject_id}`, r]));
  const data = enrollments.map((e) => ({
    e,
    f: finalFromTerms(
      terms.map((t) => ({
        part: t.final_part,
        subjects: subjects.map((s) => {
          const r = res.get(`${e.id}|${t.id}|${s.id}`);
          return { name: s.name, max: s.max_mark, pass: s.pass_mark, mark: r ? r.mark : null, absent: !!r?.absent };
        }),
      })),
      rules,
    ),
  }));
  const n = (v) => (v === null || v === undefined ? '—' : fmtNum(v));
  grid.innerHTML = `<div class="card">
      <div class="actions" style="justify-content:space-between;margin-bottom:.6rem">
        <h2 style="margin:0">🏁 النتيجة النهائية <span class="muted small">— ${esc(gradeName(sel.grade))} · <bdi dir="ltr">${esc(sel.year.name)}</bdi></span></h2>
        <span class="actions"><button class="btn btn-light" id="fin-xlsx">⬇️ تصدير Excel (بالتفصيل)</button><button class="btn btn-light" id="fin-back">↩️ رجوع لإدخال الدرجات</button></span>
      </div>
      <p class="muted small">للعرض فقط، من كل الدرجات المُدخلة (حتى غير المنشورة). السعي السنوي = (معدل الفصل الأول + نصف السنة + معدل الفصل الثاني) ÷ 3، والدرجة النهائية = (السعي السنوي + آخر محاولة في الامتحان النهائي) ÷ 2. الغائب يُحسب صفراً، و"—" تعني أن جزءاً من الدرجات لم يُدخل بعد.</p>
      <div class="table-wrap" style="max-height:70vh"><table class="table">
        <thead><tr><th>#</th><th>الاسم</th><th>الشعبة</th>${subjects.map((s) => `<th class="c">${esc(s.name)}</th>`).join('')}<th class="c">المجموع</th><th class="c">النسبة</th><th class="c">النتيجة</th></tr></thead>
        <tbody>${data
          .map(
            ({ e, f }, i) => `<tr><td class="num">${i + 1}</td><td style="white-space:nowrap">${esc(e.student.full_name)}</td><td>${esc(e.section || '')}</td>
            ${f.rows.map((r) => `<td class="c num ${r.state === 'fail' ? 'mark-fail' : ''}" title="الفصل الأول ${n(r.s1)} · نصف السنة ${n(r.mid)} · الفصل الثاني ${n(r.s2)} · السعي ${n(r.yearly)} · النهائي ${n(r.finalExam)}">${n(r.total)}</td>`).join('')}
            <td class="c num">${f.complete ? fmtNum(f.total) : '—'}</td><td class="c num">${f.percent === null ? '—' : fmtNum(f.percent) + '%'}</td><td class="c">${resultBadge(f.result)}</td></tr>`,
          )
          .join('')}</tbody></table></div>
      <p class="muted small">مرّر المؤشر فوق الدرجة لرؤية تفاصيلها، أو صدّر ملف Excel بالتفصيل.</p>
    </div>`;
  $('#fin-back', grid).onclick = () => $('#sel-term')?.dispatchEvent(new Event('change'));
  $('#fin-xlsx', grid).onclick = async () => {
    const { exportSheets } = await import('../../lib/excel.js');
    const parts = [['s1', 'معدل الفصل الأول'], ['mid', 'نصف السنة'], ['s2', 'معدل الفصل الثاني'], ['yearly', 'السعي السنوي'], ['finalExam', 'الامتحان النهائي'], ['total', 'الدرجة النهائية']];
    const head = ['اسم الطالب', 'الشعبة', 'رقم الطالب'];
    for (const s of subjects) for (const [, label] of parts) head.push(`${s.name} — ${label}`);
    head.push('المجموع', 'النسبة %', 'النتيجة');
    const out = [head];
    for (const { e, f } of data) {
      const line = [e.student.full_name, e.section || '', e.student.student_number || ''];
      for (const r of f.rows) for (const [k] of parts) line.push(r[k] ?? '');
      line.push(f.complete ? f.total : '', f.percent ?? '', f.result || 'غير مكتملة');
      out.push(line);
    }
    exportSheets([{ name: 'النتيجة النهائية', rows: out, widths: head.map((_, i) => (i === 0 ? 30 : 14)) }], `final_grade${sel.grade}_${String(sel.year.name).replace(/[^0-9A-Za-z-]/g, '')}.xlsx`);
  };
}

function cellValue(r, mode) {
  if (!r) return '';
  if (r.absent) return ABSENT;
  if (mode === 'descriptive') return r.grade_text || '';
  return r.mark === null ? '' : fmtNum(r.mark);
}

function renderGrid(grid, ctx, pub) {
  const { subjects, enrollments, mode, showDays, showNote, sel } = ctx;
  if (!subjects.length) {
    grid.innerHTML = `<div class="alert alert-warn">لا توجد مواد مرتبطة بـ ${esc(gradeName(sel.grade))}. أضفها من <a href="#/admin/subjects">صفحة المواد</a>.</div>`;
    return;
  }
  if (!enrollments.length) {
    grid.innerHTML = `<div class="alert alert-warn">لا يوجد طلاب فعّالون في هذا الاختيار. أضفهم من <a href="#/admin/students">صفحة الطلاب</a>.</div>`;
    return;
  }
  const pubNote = pub && pub.published
    ? `<div class="alert alert-warn">⚠️ هذه النتيجة <strong>منشورة</strong> منذ ${esc(fmtDate(pub.published_at))}. أي تعديل يظهر للأهل فوراً مع عبارة "تم التحديث بتاريخ…".</div>`
    : '<div class="alert alert-info">هذه النتيجة غير منشورة بعد. انشرها من صفحة <a href="#/admin/publish">النشر</a> عند اكتمال الدرجات.</div>';
  const input = (e, s) => {
    const v = cellValue(ctx.results.get(`${e.id}|${s.id}`), mode);
    if (mode === 'descriptive') {
      return `<select data-e="${e.id}" data-s="${s.id}" data-orig="${esc(v)}"><option value=""></option>${[...DESCRIPTIVE_GRADES, ABSENT]
        .map((g) => `<option ${g === v ? 'selected' : ''}>${esc(g)}</option>`)
        .join('')}</select>`;
    }
    return `<input class="mark" type="text" inputmode="decimal" data-e="${e.id}" data-s="${s.id}" data-orig="${esc(v)}" value="${esc(v)}" title="0 – ${fmtNum(s.max_mark)} أو غائب">`;
  };
  grid.innerHTML = `${pubNote}
    <div class="card">
      <div class="actions" style="justify-content:space-between;margin-bottom:.6rem">
        <span class="muted">${enrollments.length} طالب · ${esc(modeLabel(mode))}</span>
        <button class="btn" id="save-grid">💾 حفظ التعديلات</button>
      </div>
      <div class="table-wrap" style="max-height:70vh"><table class="table">
        <thead><tr><th>#</th><th>الاسم</th><th>الشعبة</th>${subjects.map((s) => `<th class="c">${esc(s.name)}${mode === 'numeric' ? `<div class="muted small">من ${fmtNum(s.max_mark)}</div>` : ''}</th>`).join('')}
        ${showDays ? '<th class="c">أيام الغياب</th>' : ''}${showNote ? '<th>ملاحظة المعلم</th>' : ''}</tr></thead>
        <tbody>${enrollments
          .map((e, i) => {
            const x = ctx.extras.get(e.id);
            return `<tr><td class="num">${i + 1}</td><td style="white-space:nowrap">${esc(e.student.full_name)}</td><td>${esc(e.section || '')}</td>
            ${subjects.map((s) => `<td class="c">${input(e, s)}</td>`).join('')}
            ${showDays ? `<td class="c"><input class="mark" type="text" inputmode="numeric" data-x="days" data-e="${e.id}" data-orig="${esc(x?.days_absent ?? '')}" value="${esc(x?.days_absent ?? '')}"></td>` : ''}
            ${showNote ? `<td><input type="text" data-x="note" data-e="${e.id}" data-orig="${esc(x?.teacher_note ?? '')}" value="${esc(x?.teacher_note ?? '')}" style="min-width:180px"></td>` : ''}
            </tr>`;
          })
          .join('')}</tbody></table></div>
      <p class="muted small">الحقول المعدّلة تظهر بلون أصفر. امسح الخانة لحذف الدرجة.</p>
    </div>`;

  const subjById = new Map(subjects.map((s) => [s.id, s]));
  $$('[data-e]', grid).forEach((inp) => {
    const onChange = () => {
      const changed = inp.value.trim() !== inp.dataset.orig;
      inp.closest('tr').classList.toggle('changed', $$('[data-e]', inp.closest('tr')).some((x) => x.value.trim() !== x.dataset.orig));
      let bad = false;
      if (inp.dataset.s) bad = !!parseMarkCell(inp.value, mode, subjById.get(Number(inp.dataset.s)).max_mark).error;
      else if (inp.dataset.x === 'days') bad = inp.value.trim() !== '' && !/^\d+$/.test(toWesternDigits(inp.value.trim()));
      inp.classList.toggle('cell-err', bad);
      inp.dataset.changed = changed ? '1' : '';
    };
    inp.addEventListener('input', onChange);
    inp.addEventListener('change', onChange);
  });

  $('#save-grid', grid).onclick = (ev) =>
    busy(ev.currentTarget, async () => {
      if ($$('.cell-err', grid).length) return toast('صحّح الخانات الحمراء أولاً', 'error');
      const changed = $$('[data-changed="1"]', grid);
      if (!changed.length) return toast('لا توجد تعديلات', 'warn');
      const ups = [];
      const dels = [];
      const extras = new Map();
      for (const inp of changed) {
        const eid = Number(inp.dataset.e);
        if (inp.dataset.s) {
          const s = subjById.get(Number(inp.dataset.s));
          const r = parseMarkCell(inp.value, mode, s.max_mark);
          if (r.empty) {
            if (ctx.results.has(`${eid}|${s.id}`)) dels.push({ enrollment_id: eid, term_id: sel.termId, subject_id: s.id });
          } else ups.push({ enrollment_id: eid, term_id: sel.termId, subject_id: s.id, mark: r.mark ?? null, grade_text: r.grade ?? null, absent: !!r.absent });
        } else {
          const tr = inp.closest('tr');
          const days = $('[data-x=days]', tr);
          const note = $('[data-x=note]', tr);
          const d = days ? toWesternDigits(days.value.trim()) : '';
          extras.set(eid, {
            enrollment_id: eid,
            term_id: sel.termId,
            days_absent: d === '' ? (days ? null : ctx.extras.get(eid)?.days_absent ?? null) : Number(d),
            teacher_note: note ? note.value.trim() || null : ctx.extras.get(eid)?.teacher_note ?? null,
          });
        }
      }
      try {
        if (ups.length) await upsertResults(ups);
        if (dels.length) await deleteResults(dels);
        if (extras.size) await upsertExtras([...extras.values()]);
        await logActivity('تعديل درجات من الشاشة', `${sel.year.name} — ${gradeName(sel.grade)} — ${sel.term.name} — ${ups.length + dels.length} خانة`);
        for (const u of ups) ctx.results.set(`${u.enrollment_id}|${u.subject_id}`, u);
        for (const d of dels) ctx.results.delete(`${d.enrollment_id}|${d.subject_id}`);
        for (const x of extras.values()) ctx.extras.set(x.enrollment_id, x);
        changed.forEach((inp) => {
          inp.dataset.orig = inp.value.trim();
          inp.dataset.changed = '';
          inp.closest('tr').classList.remove('changed');
        });
        toast('تم حفظ التعديلات');
      } catch (err) {
        toast(errorText(err), 'error');
      }
    });
}
