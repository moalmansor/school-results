// الدور الثاني: المكملون فقط والمواد التي رسبوا فيها
import { ref, loadEnrollments, loadResults, subjectsForGrade, upsertResults, deleteResults, logActivity, rulesFromSettings, toCalcSubject } from '../../lib/db.js';
import { gradeName } from '../../lib/arabic.js';
import { summarizeTerm, mergeSecondRound, parseMarkCell, DESCRIPTIVE_GRADES, ABSENT, RESULT } from '../../lib/calc.js';
import { validateSecondRoundRows } from '../../lib/validate.js';
import { esc, toast, errorText, busy, pickFile, errorReport, fmtNum, $, $$ } from '../../lib/ui.js';
import { selectorBar, noYearsMessage, resultBadge } from './common.js';

export async function render(el) {
  if (!ref.years.length) {
    el.innerHTML = `<h1>🔁 الدور الثاني</h1>${noYearsMessage()}`;
    return;
  }
  const finalTerm = [...ref.terms].filter((t) => t.kind === 'final').sort((a, b) => b.sort_order - a.sort_order)[0];
  const secondTerm = ref.terms.find((t) => t.kind === 'second_round');
  if (!finalTerm || !secondTerm) {
    el.innerHTML = `<h1>🔁 الدور الثاني</h1><div class="alert alert-warn">يجب وجود فصل من نوع "نهاية السنة" وفصل من نوع "الدور الثاني". أضفهما من <a href="#/admin/settings">الإعدادات</a>.</div>`;
    return;
  }
  el.innerHTML = `
    <h1>🔁 الدور الثاني</h1>
    <div class="card"><div id="sel"></div>
      <p class="muted small">تظهر هنا قائمة الطلاب <strong>المكملين</strong> حسب نتيجة "${esc(finalTerm.name)}" والمواد التي رسبوا فيها فقط. بعد إدخال الدرجات انشر "${esc(secondTerm.name)}" من صفحة <a href="#/admin/publish">النشر</a>.</p>
      <div class="actions">
        <button class="btn btn-light" id="tpl">⬇️ تنزيل قالب الدور الثاني</button>
        <button class="btn" id="upload">⬆️ رفع ملف الدور الثاني</button>
      </div>
      <div id="report"></div>
    </div>
    <div id="list"></div>`;

  let ctx = null;
  const read = selectorBar($('#sel'), { grade: true }, (s) => load(s));

  async function load(sel) {
    $('#report').innerHTML = '';
    const list = $('#list');
    list.innerHTML = '<div class="loading">جارٍ التحميل…</div>';
    const mode = ref.modes[sel.grade] || 'numeric';
    const subjects = subjectsForGrade(sel.grade);
    const rules = rulesFromSettings();
    const enrollments = await loadEnrollments({ yearId: sel.yearId, grade: sel.grade, activeOnly: true });
    const res = enrollments.length ? await loadResults(enrollments.map((e) => e.id), [finalTerm.id, secondTerm.id]) : [];
    const get = (eid, tid, sid) => res.find((r) => r.enrollment_id === eid && r.term_id === tid && r.subject_id === sid);
    const items = []; // { enrollment, subject, current }
    const students = [];
    for (const e of enrollments) {
      const term = { mode, subjects: subjects.map((s) => toCalcSubject(s, get(e.id, finalTerm.id, s.id))) };
      const sum = summarizeTerm(term, rules);
      if (sum.result !== RESULT.COMPLEMENT) continue;
      const failed = sum.rows.filter((r) => r.state === 'fail').map((r) => subjects.find((s) => s.id === r.id));
      const st = { enrollment: e, failed, finalTerm: term, items: [] };
      for (const s of failed) {
        const it = { enrollment: e, subject: s, current: get(e.id, secondTerm.id, s.id) || null };
        items.push(it);
        st.items.push(it);
      }
      students.push(st);
    }
    ctx = { sel, mode, subjects, items, students, rules };
    renderList(list, ctx);
  }

  $('#tpl').onclick = async () => {
    if (!ctx) return;
    if (!ctx.items.length) return toast('لا يوجد طلاب مكملون في هذا الصف', 'warn');
    const { downloadSecondRoundTemplate } = await import('../../lib/excel.js');
    downloadSecondRoundTemplate({ year: ctx.sel.year, grade: ctx.sel.grade, term: secondTerm, mode: ctx.mode, items: ctx.items });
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
      if (meta && (meta.type !== 'second_round' || Number(meta.year_id) !== ctx.sel.yearId || Number(meta.grade) !== ctx.sel.grade)) {
        report.innerHTML = `<div class="alert alert-error">هذا الملف ليس قالب الدور الثاني لـ ${esc(gradeName(ctx.sel.grade))} — <bdi dir="ltr">${esc(ctx.sel.year.name)}</bdi>. غيّر الاختيار أعلاه أو ارفع الملف الصحيح.</div>`;
        return;
      }
      const students = new Map(ctx.students.map((s) => [s.enrollment.id, { name: s.enrollment.student.full_name, subjects: new Set(s.failed.map((f) => f.id)) }]));
      const { rows, firstRow } = sheetRows(wb, 'الدور الثاني');
      const { updates, errors } = validateSecondRoundRows(rows, { mode: ctx.mode, subjects: ctx.subjects, students }, firstRow);
      if (errors.length) return (report.innerHTML = errorReport(errors));
      if (!updates.length) return (report.innerHTML = '<div class="alert alert-warn">لا توجد درجات في الملف.</div>');
      report.innerHTML = `<div class="alert alert-ok">✅ الملف سليم: ${updates.length} درجة.</div><button class="btn btn-lg" id="confirm">💾 حفظ درجات الدور الثاني</button>`;
      $('#confirm').onclick = (e) =>
        busy(e.currentTarget, async () => {
          try {
            await upsertResults(updates.map((u) => ({ ...u, term_id: secondTerm.id })));
            await logActivity('رفع درجات الدور الثاني', `${ctx.sel.year.name} — ${gradeName(ctx.sel.grade)} — ${updates.length} درجة`);
            toast('تم الحفظ');
            await load(read());
            $('#report').innerHTML = `<div class="alert alert-ok">✅ تم حفظ ${updates.length} درجة. لا تنسَ <a href="#/admin/publish">نشر</a> "${esc(secondTerm.name)}".</div>`;
          } catch (err) {
            toast(errorText(err), 'error');
          }
        });
    } catch (err) {
      report.innerHTML = `<div class="alert alert-error">تعذّرت قراءة الملف: ${esc(errorText(err))}</div>`;
    }
  };

  function renderList(list, ctx) {
    const { students, mode, rules } = ctx;
    if (!students.length) {
      list.innerHTML = `<div class="card"><p class="muted">لا يوجد طلاب مكملون في ${esc(gradeName(ctx.sel.grade))} حسب درجات "${esc(finalTerm.name)}".</p></div>`;
      return;
    }
    const cell = (it) => {
      const r = it.current;
      const v = !r ? '' : r.absent ? ABSENT : mode === 'descriptive' ? r.grade_text || '' : r.mark === null ? '' : fmtNum(r.mark);
      if (mode === 'descriptive')
        return `<select data-e="${it.enrollment.id}" data-s="${it.subject.id}" data-orig="${esc(v)}"><option value=""></option>${[...DESCRIPTIVE_GRADES, ABSENT].map((g) => `<option ${g === v ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select>`;
      return `<input class="mark" type="text" inputmode="decimal" data-e="${it.enrollment.id}" data-s="${it.subject.id}" data-orig="${esc(v)}" value="${esc(v)}">`;
    };
    list.innerHTML = `<div class="card">
      <div class="actions" style="justify-content:space-between;margin-bottom:.6rem"><span class="muted">${students.length} طالب مكمل</span><button class="btn" id="save">💾 حفظ التعديلات</button></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>الطالب</th><th>الشعبة</th><th>المادة</th><th class="c">درجة ${esc(finalTerm.name)}</th><th class="c">درجة ${esc(secondTerm.name)}</th><th class="c">النتيجة النهائية</th></tr></thead><tbody>
      ${students
        .map((st) => {
          const second = { mode, subjects: st.items.filter((i) => i.current).map((i) => toCalcSubject(i.subject, i.current)) };
          const done = second.subjects.length === st.items.length;
          const finalRes = done ? summarizeTerm(mergeSecondRound(st.finalTerm, second), rules, { afterSecondRound: true }).result : null;
          return st.items
            .map((it, idx) => {
              const f = st.finalTerm.subjects.find((s) => s.id === it.subject.id);
              const fv = f.absent ? ABSENT : mode === 'descriptive' ? f.grade : fmtNum(f.mark);
              return `<tr>${idx === 0 ? `<td rowspan="${st.items.length}"><strong>${esc(st.enrollment.student.full_name)}</strong></td><td rowspan="${st.items.length}">${esc(st.enrollment.section || '')}</td>` : ''}
                <td>${esc(it.subject.name)}</td><td class="c mark-fail">${esc(fv)}</td><td class="c">${cell(it)}</td>
                ${idx === 0 ? `<td class="c" rowspan="${st.items.length}">${resultBadge(finalRes)}</td>` : ''}</tr>`;
            })
            .join('');
        })
        .join('')}</tbody></table></div></div>`;

    const subjById = new Map(ctx.subjects.map((s) => [s.id, s]));
    $$('[data-e]', list).forEach((inp) => {
      const f = () => {
        inp.dataset.changed = inp.value.trim() !== inp.dataset.orig ? '1' : '';
        inp.classList.toggle('cell-err', !!parseMarkCell(inp.value, mode, subjById.get(Number(inp.dataset.s)).max_mark).error);
      };
      inp.addEventListener('input', f);
      inp.addEventListener('change', f);
    });
    $('#save', list).onclick = (ev) =>
      busy(ev.currentTarget, async () => {
        if ($$('.cell-err', list).length) return toast('صحّح الخانات الحمراء أولاً', 'error');
        const changed = $$('[data-changed="1"]', list);
        if (!changed.length) return toast('لا توجد تعديلات', 'warn');
        const ups = [];
        const dels = [];
        for (const inp of changed) {
          const eid = Number(inp.dataset.e);
          const s = subjById.get(Number(inp.dataset.s));
          const r = parseMarkCell(inp.value, mode, s.max_mark);
          if (r.empty) dels.push({ enrollment_id: eid, term_id: secondTerm.id, subject_id: s.id });
          else ups.push({ enrollment_id: eid, term_id: secondTerm.id, subject_id: s.id, mark: r.mark ?? null, grade_text: r.grade ?? null, absent: !!r.absent });
        }
        try {
          if (ups.length) await upsertResults(ups);
          if (dels.length) await deleteResults(dels);
          await logActivity('تعديل درجات الدور الثاني', `${ctx.sel.year.name} — ${gradeName(ctx.sel.grade)} — ${changed.length} خانة`);
          toast('تم الحفظ');
          await load(read());
        } catch (err) {
          toast(errorText(err), 'error');
        }
      });
  }

  load(read());
}
