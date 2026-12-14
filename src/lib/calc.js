// حساب النجاح والرسوب
import { normalizeArabic, toWesternDigits } from './arabic.js';

export const DESCRIPTIVE_GRADES = ['ممتاز', 'جيد جداً', 'جيد', 'متوسط', 'مقبول', 'ضعيف'];
export const FAIL_GRADE = 'ضعيف';
export const ABSENT = 'غائب';

export const DEFAULT_RULES = { complement_max: 2, absent_is_fail: true };

export const RESULT = { PASS: 'ناجح', FAIL: 'راسب', COMPLEMENT: 'مكمل' };

/**
 * حالة المادة الواحدة
 * @returns {'pass'|'fail'|'missing'}
 */
export function subjectState(s, mode, rules = DEFAULT_RULES) {
  if (s.absent) return rules.absent_is_fail === false ? 'pass' : 'fail';
  if (mode === 'descriptive') {
    if (!s.grade) return 'missing';
    return s.grade === FAIL_GRADE ? 'fail' : 'pass';
  }
  if (s.mark === null || s.mark === undefined || s.mark === '') return 'missing';
  return Number(s.mark) >= Number(s.pass) ? 'pass' : 'fail';
}

/** النتيجة العامة حسب عدد المواد الراسبة */
export function overallResult(failCount, rules = DEFAULT_RULES, afterSecondRound = false) {
  if (failCount <= 0) return RESULT.PASS;
  if (afterSecondRound) return RESULT.FAIL;
  const max = Number(rules.complement_max ?? DEFAULT_RULES.complement_max);
  return failCount <= max ? RESULT.COMPLEMENT : RESULT.FAIL;
}

/**
 * ملخص فصل كامل
 * term = { mode, kind, subjects: [{name, max, pass, mark, grade, absent}] }
 */
export function summarizeTerm(term, rules = DEFAULT_RULES, { afterSecondRound = false } = {}) {
  const mode = term.mode || 'numeric';
  let total = 0;
  let maxTotal = 0;
  let failCount = 0;
  let missingCount = 0;
  const rows = (term.subjects || []).map((s) => {
    const state = subjectState(s, mode, rules);
    if (state === 'fail') failCount++;
    if (state === 'missing') missingCount++;
    if (mode === 'numeric') {
      maxTotal += Number(s.max) || 0;
      if (!s.absent && s.mark !== null && s.mark !== undefined && s.mark !== '') total += Number(s.mark);
    }
    return { ...s, state };
  });
  const percent = mode === 'numeric' && maxTotal > 0 ? Math.round((total / maxTotal) * 10000) / 100 : null;
  const result = missingCount > 0 ? null : overallResult(failCount, rules, afterSecondRound);
  return {
    rows,
    total: mode === 'numeric' ? Math.round(total * 100) / 100 : null,
    maxTotal: mode === 'numeric' ? maxTotal : null,
    percent,
    failCount,
    missingCount,
    result,
  };
}

/**
 * دمج نتيجة الدور الثاني مع نهاية السنة:
 * المواد التي أعيد امتحانها تُستبدل بدرجات الدور الثاني
 */
export function mergeSecondRound(finalTerm, secondTerm) {
  const byName = new Map((secondTerm.subjects || []).map((s) => [s.name, s]));
  const base = finalTerm ? finalTerm.subjects || [] : [];
  const subjects = base.map((s) => (byName.has(s.name) ? { ...s, ...byName.get(s.name), retaken: true } : s));
  // مواد في الدور الثاني غير موجودة في نهاية السنة
  for (const s of secondTerm.subjects || []) {
    if (!base.some((b) => b.name === s.name)) subjects.push({ ...s, retaken: true });
  }
  return { ...(finalTerm || secondTerm), mode: secondTerm.mode || finalTerm?.mode, subjects };
}

/** المواد الراسبة في فصل (لقالب الدور الثاني) */
export function failedSubjects(term, rules = DEFAULT_RULES) {
  return summarizeTerm(term, rules).rows.filter((r) => r.state === 'fail');
}

/** تقدير وصفي من نص مُدخل (يقبل "جيد جدا" بدون تنوين...) */
export function parseDescriptive(value) {
  const n = normalizeArabic(value);
  return DESCRIPTIVE_GRADES.find((g) => normalizeArabic(g) === n) || null;
}

export function isAbsentText(value) {
  const n = normalizeArabic(value);
  return n === 'غائب' || n === 'غ' || n === 'غايب';
}

/**
 * قراءة خلية درجة من Excel أو من الشاشة
 * @returns {{empty:true}|{absent:true}|{mark:number}|{grade:string}|{error:string}}
 */
export function parseMarkCell(value, mode, max = 100) {
  if (value === null || value === undefined) return { empty: true };
  if (typeof value === 'string' && value.trim() === '') return { empty: true };
  if (typeof value === 'string' && isAbsentText(value)) return { absent: true };
  if (mode === 'descriptive') {
    const g = typeof value === 'string' ? parseDescriptive(value) : null;
    return g ? { grade: g } : { error: `تقدير غير صحيح: "${value}" (المسموح: ${DESCRIPTIVE_GRADES.join('، ')}، غائب)` };
  }
  let num;
  if (typeof value === 'number') num = value;
  else {
    const s = toWesternDigits(value).trim().replace(/,/g, '.');
    if (!/^\d+(\.\d+)?$/.test(s)) return { error: `درجة غير صحيحة: "${value}"` };
    num = Number(s);
  }
  if (!Number.isFinite(num) || num < 0 || num > Number(max)) {
    return { error: `الدرجة ${value} خارج المدى (0 – ${Number(max)})` };
  }
  return { mark: Math.round(num * 100) / 100 };
}

/**
 * تجميع امتحانات المجموعة الواحدة (مثل: الفصل الأول ← 3 امتحانات) في جدول واحد.
 * المعدل لكل مادة = متوسط الامتحانات المُدخلة (الغائب = صفر، والفارغ لا يُحسب).
 * لا يحدد نجاحاً أو رسوباً: يعرض الدرجات كما هي.
 * @param terms [{label, mode, subjects:[{name,max,mark,grade,absent}]}]
 */
export function groupExams(terms, withAverage = true) {
  const mode = terms.some((t) => t.mode === 'descriptive') ? 'descriptive' : 'numeric';
  const order = [];
  const byName = new Map();
  terms.forEach((t, i) => {
    for (const s of t.subjects || []) {
      if (!byName.has(s.name)) {
        byName.set(s.name, { name: s.name, max: s.max, cells: terms.map(() => null) });
        order.push(s.name);
      }
      const row = byName.get(s.name);
      if (s.max !== undefined && s.max !== null) row.max = s.max;
      const has = s.absent || (mode === 'descriptive' ? !!s.grade : s.mark !== null && s.mark !== undefined && s.mark !== '');
      row.cells[i] = has ? { mark: s.mark ?? null, grade: s.grade ?? null, absent: !!s.absent } : null;
    }
  });
  const showAverage = withAverage && mode === 'numeric';
  const rows = order.map((n) => {
    const row = byName.get(n);
    if (showAverage) {
      const vals = row.cells.filter(Boolean).map((c) => (c.absent ? 0 : Number(c.mark)));
      row.count = vals.length;
      row.average = vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100 : null;
    }
    return row;
  });
  return { mode, showAverage, rows };
}

/** قيمة خانة واحدة: الغائب = صفر، الفارغ = null */
function cellNum(c) {
  if (!c) return null;
  if (c.absent) return 0;
  if (c.mark === null || c.mark === undefined || c.mark === '') return null;
  const n = Number(c.mark);
  return Number.isFinite(n) ? n : null;
}
const round2 = (n) => Math.round(n * 100 + 1e-7) / 100;
const avgOf = (cells) => {
  const v = (cells || []).map(cellNum).filter((x) => x !== null);
  return v.length ? round2(v.reduce((a, b) => a + b, 0) / v.length) : null;
};

/**
 * الدرجة النهائية لمادة واحدة:
 *   معدل الفصل = متوسط امتحاناته المُدخلة
 *   السعي السنوي = (معدل الفصل الأول + نصف السنة + معدل الفصل الثاني) ÷ 3
 *   الامتحان النهائي = آخر محاولة لها درجة
 *   الدرجة النهائية = (السعي السنوي + الامتحان النهائي) ÷ 2
 * أي جزء ناقص يجعل الناتج null (غير مكتمل).
 * @param p { s1:[cell], mid:cell|[cell], s2:[cell], final:[cell] , pass }
 */
export function subjectFinal(p) {
  const s1 = avgOf(p.s1);
  const mid = avgOf(Array.isArray(p.mid) ? p.mid : [p.mid]);
  const s2 = avgOf(p.s2);
  const tries = (p.final || []).map(cellNum);
  let finalExam = null;
  let tryNo = null;
  tries.forEach((v, i) => {
    if (v !== null) {
      finalExam = v;
      tryNo = i + 1;
    }
  });
  const yearly = s1 !== null && mid !== null && s2 !== null ? round2((s1 + mid + s2) / 3) : null;
  const total = yearly !== null && finalExam !== null ? round2((yearly + finalExam) / 2) : null;
  const state = total === null ? 'missing' : total >= Number(p.pass ?? 50) ? 'pass' : 'fail';
  return { s1, mid, s2, yearly, finalExam, tryNo, total, state };
}

/**
 * النتيجة النهائية للطالب من كل المواد
 * @param subjects [{name, max, pass, s1, mid, s2, final}]
 */
export function yearFinal(subjects, rules = DEFAULT_RULES) {
  const rows = subjects.map((s) => ({ name: s.name, max: s.max, pass: s.pass, ...subjectFinal(s) }));
  const complete = rows.length > 0 && rows.every((r) => r.total !== null);
  const fails = rows.filter((r) => r.state === 'fail').length;
  const sum = rows.reduce((a, r) => a + (r.total ?? 0), 0);
  const maxTotal = rows.reduce((a, r) => a + Number(r.max ?? 100), 0);
  return {
    rows,
    complete,
    fails,
    total: round2(sum),
    maxTotal,
    percent: complete && maxTotal ? round2((sum / maxTotal) * 100) : null,
    result: complete ? overallResult(fails, rules) : null,
  };
}

/**
 * النتيجة النهائية من قائمة امتحانات (كما تُرجعها get_results أو من بيانات الإدارة)
 * @param terms [{part:'s1'|'mid'|'s2'|'final'|null, subjects:[{name,max,pass,mark,absent}]}] بالترتيب
 */
export function finalFromTerms(terms, rules = DEFAULT_RULES) {
  const parts = terms.filter((t) => ['s1', 'mid', 's2', 'final'].includes(t.part));
  const order = [];
  const by = new Map();
  for (const t of parts) {
    for (const s of t.subjects || []) {
      if (!by.has(s.name)) {
        by.set(s.name, { name: s.name, max: s.max, pass: s.pass, s1: [], mid: [], s2: [], final: [] });
        order.push(s.name);
      }
      const row = by.get(s.name);
      if (s.max !== undefined && s.max !== null) row.max = s.max;
      if (s.pass !== undefined && s.pass !== null) row.pass = s.pass;
      row[t.part].push({ mark: s.mark, absent: !!s.absent });
    }
  }
  return yearFinal(order.map((n) => by.get(n)), rules);
}
