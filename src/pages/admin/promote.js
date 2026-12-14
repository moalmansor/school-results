// ترحيل الطلاب إلى السنة التالية
import { supabase } from '../../lib/supabase.js';
import { ref, q, fetchAll, loadEnrollments, loadResults, subjectsForGrade, uniqueCodes, rulesFromSettings, toCalcSubject } from '../../lib/db.js';
import { GRADES, gradeName } from '../../lib/arabic.js';
import { summarizeTerm, mergeSecondRound, finalFromTerms, RESULT } from '../../lib/calc.js';
import { esc, toast, errorText, busy, options, $, $$ } from '../../lib/ui.js';
import { resultBadge } from './common.js';

export async function render(el) {
  if (ref.years.length < 2) {
    el.innerHTML = `<h1>⏭️ ترحيل الطلاب</h1><div class="alert alert-warn">يجب وجود سنتين دراسيتين على الأقل. أضف السنة الجديدة من <a href="#/admin/settings">الإعدادات</a> أولاً.</div>`;
    return;
  }
  const from = ref.currentYear || ref.years[0];
  const next = [...ref.years].sort((a, b) => a.name.localeCompare(b.name)).find((y) => y.name > from.name) || ref.years.find((y) => y.id !== from.id);
  el.innerHTML = `
    <h1>⏭️ ترحيل الطلاب إلى سنة جديدة</h1>
    <div class="card">
      <div class="grid">
        <div class="field"><label>من السنة</label><select id="from">${options(ref.years, from.id)}</select></div>
        <div class="field"><label>إلى السنة</label><select id="to">${options(ref.years, next.id)}</select></div>
      </div>
      <p class="muted small">يقترح النظام الصف الجديد حسب النتيجة النهائية: الناجح ← الصف التالي (وطالب السادس ← متخرج)، والراسب ← نفس الصف. يمكنك تغيير الاقتراح لكل طالب. الطلاب المسجلون مسبقاً في السنة الجديدة يُتجاهلون.</p>
      <label class="check"><input type="checkbox" id="newcodes"> توليد رموز جديدة للطلاب المرحَّلين (الرموز القديمة تتوقف عن العمل)</label>
    </div>
    <div id="list"></div>`;

  const load = async () => {
    const list = $('#list');
    const fromId = Number($('#from').value);
    const toId = Number($('#to').value);
    if (fromId === toId) {
      list.innerHTML = '<div class="alert alert-warn">اختر سنتين مختلفتين.</div>';
      return;
    }
    list.innerHTML = '<div class="loading">جارٍ حساب النتائج…</div>';
    const source = await loadEnrollments({ yearId: fromId, activeOnly: true });
    const already = new Set((await fetchAll(() => supabase.from('enrollments').select('student_id').eq('year_id', toId).order('id'))).map((r) => r.student_id));
    const finalTerm = [...ref.terms].filter((t) => t.kind === 'final').sort((a, b) => b.sort_order - a.sort_order)[0];
    const secondTerm = ref.terms.find((t) => t.kind === 'second_round');
    // النظام الجديد: النتيجة النهائية من الفصلين ونصف السنة والامتحان النهائي
    const partTerms = ref.terms.filter((t) => t.final_part);
    const termIds = [finalTerm?.id, secondTerm?.id, ...partTerms.map((t) => t.id)].filter(Boolean);
    const res = source.length && termIds.length ? await loadResults(source.map((e) => e.id), termIds) : [];
    const rules = rulesFromSettings();
    const rows = [];
    for (const e of source) {
      if (already.has(e.student.id)) continue;
      const mode = ref.modes[e.grade] || 'numeric';
      const subjects = subjectsForGrade(e.grade);
      let result = null;
      const mine = res.filter((r) => r.enrollment_id === e.id);
      const finalTries = partTerms.filter((t) => t.final_part === 'final').map((t) => t.id);
      if (mode === 'numeric' && mine.some((r) => finalTries.includes(r.term_id))) {
        // الطالب لديه درجات في الامتحان النهائي الجديد ← نستخدم النتيجة النهائية الجديدة
        result = finalFromTerms(
          partTerms.map((t) => ({
            part: t.final_part,
            subjects: subjects.map((s) => {
              const r = mine.find((x) => x.term_id === t.id && x.subject_id === s.id);
              return { name: s.name, max: s.max_mark, pass: s.pass_mark, mark: r ? r.mark : null, absent: !!r?.absent };
            }),
          })),
          rules,
        ).result;
      } else if (finalTerm) {
        const ft = { mode, subjects: subjects.map((s) => toCalcSubject(s, mine.find((r) => r.term_id === finalTerm.id && r.subject_id === s.id))) };
        result = summarizeTerm(ft, rules).result;
        const sr = secondTerm ? mine.filter((r) => r.term_id === secondTerm.id) : [];
        if (result === RESULT.COMPLEMENT && sr.length) {
          const st = { mode, subjects: sr.map((r) => toCalcSubject(ref.subjects.find((s) => s.id === r.subject_id), r)) };
          result = summarizeTerm(mergeSecondRound(ft, st), rules, { afterSecondRound: true }).result || RESULT.COMPLEMENT;
        }
      }
      let suggest;
      if (result === RESULT.FAIL || result === RESULT.COMPLEMENT) suggest = String(e.grade);
      else suggest = e.grade >= 6 ? 'graduate' : String(e.grade + 1);
      rows.push({ e, result, suggest });
    }
    if (!rows.length) {
      list.innerHTML = `<div class="card"><p class="muted">لا يوجد طلاب للترحيل (${already.size ? 'كل الطلاب مسجلون مسبقاً في السنة الجديدة' : 'لا يوجد طلاب فعّالون'}).</p></div>`;
      return;
    }
    const choice = (v) =>
      `<option value="skip" ${v === 'skip' ? 'selected' : ''}>لا يُرحّل</option>` +
      GRADES.map((g) => `<option value="${g}" ${String(g) === v ? 'selected' : ''}>${gradeName(g)}</option>`).join('') +
      `<option value="graduate" ${v === 'graduate' ? 'selected' : ''}>متخرج</option>`;
    list.innerHTML = `<div class="card">
      <div class="actions" style="justify-content:space-between;margin-bottom:.6rem"><span class="muted">${rows.length} طالب${already.size ? ` (تم تجاهل ${already.size} مسجلين مسبقاً)` : ''}</span>
        <button class="btn btn-lg" id="go">⏭️ تنفيذ الترحيل</button></div>
      <div class="table-wrap" style="max-height:65vh"><table class="table"><thead><tr><th>الطالب</th><th>الصف الحالي</th><th>الشعبة</th><th class="c">النتيجة النهائية</th><th>إلى</th></tr></thead><tbody>
      ${rows
        .map(
          (r, i) => `<tr><td>${esc(r.e.student.full_name)}</td><td>${esc(gradeName(r.e.grade))}</td><td>${esc(r.e.section || '')}</td>
          <td class="c">${r.result ? resultBadge(r.result) : '<span class="badge badge-muted">لا توجد نتيجة</span>'}</td>
          <td><select data-i="${i}">${choice(r.suggest)}</select></td></tr>`,
        )
        .join('')}</tbody></table></div></div>`;

    $('#go', list).onclick = (ev) =>
      busy(ev.currentTarget, async () => {
        const picks = $$('select[data-i]').map((s) => ({ r: rows[Number(s.dataset.i)], v: s.value }));
        const move = picks.filter((p) => p.v !== 'skip' && p.v !== 'graduate');
        const grad = picks.filter((p) => p.v === 'graduate');
        const toYear = ref.years.find((y) => y.id === toId);
        if (!confirm(`سيتم ترحيل ${move.length} طالب إلى سنة ${toYear.name}${grad.length ? ` وتسجيل ${grad.length} طالب كمتخرج` : ''}. متابعة؟`)) return;
        const newCodes = $('#newcodes').checked ? await uniqueCodes(move.length) : [];
        const payload = [
          ...move.map((p, i) => ({ student_id: p.r.e.student.id, grade: Number(p.v), section: p.r.e.section, new_code: newCodes[i] || null })),
          ...grad.map((p) => ({ student_id: p.r.e.student.id, graduate: true })),
        ];
        try {
          const n = await q(supabase.rpc('admin_promote', { p_target_year: toId, p_rows: payload }));
          toast(`تم ترحيل ${n} طالب`);
          if (!toYear.is_current && confirm(`هل تريد جعل ${toYear.name} السنة الحالية الآن؟`)) {
            await q(supabase.from('academic_years').update({ is_current: false }).eq('is_current', true));
            await q(supabase.from('academic_years').update({ is_current: true }).eq('id', toId));
          }
          location.hash = '#/admin';
        } catch (err) {
          toast(errorText(err), 'error');
        }
      });
  };
  $('#from').onchange = load;
  $('#to').onchange = load;
  load();
}
