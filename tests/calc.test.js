import { describe, it, expect } from 'vitest';
import { summarizeTerm, overallResult, mergeSecondRound, parseMarkCell, subjectState, failedSubjects } from '../src/lib/calc.js';

const subj = (name, mark, extra = {}) => ({ name, max: 100, pass: 50, mark, grade: null, absent: false, ...extra });
const rules = { complement_max: 2, absent_is_fail: true };

describe('النتيجة العامة', () => {
  it('ناجح / مكمل / راسب حسب عدد المواد', () => {
    expect(overallResult(0, rules)).toBe('ناجح');
    expect(overallResult(1, rules)).toBe('مكمل');
    expect(overallResult(2, rules)).toBe('مكمل');
    expect(overallResult(3, rules)).toBe('راسب');
  });
  it('قاعدة قابلة للتعديل', () => {
    expect(overallResult(3, { complement_max: 3 })).toBe('مكمل');
    expect(overallResult(1, { complement_max: 0 })).toBe('راسب');
  });
  it('بعد الدور الثاني لا يوجد مكمل', () => {
    expect(overallResult(1, rules, true)).toBe('راسب');
    expect(overallResult(0, rules, true)).toBe('ناجح');
  });
});

describe('ملخص الفصل (درجات)', () => {
  it('يحسب المجموع والنسبة والنتيجة', () => {
    const s = summarizeTerm({ mode: 'numeric', subjects: [subj('أ', 90), subj('ب', 80), subj('ج', 70)] }, rules);
    expect(s.total).toBe(240);
    expect(s.maxTotal).toBe(300);
    expect(s.percent).toBe(80);
    expect(s.result).toBe('ناجح');
  });
  it('درجة النجاح بالضبط = ناجح، وأقل = راسب', () => {
    expect(subjectState(subj('x', 50), 'numeric')).toBe('pass');
    expect(subjectState(subj('x', 49.5), 'numeric')).toBe('fail');
  });
  it('مكمل عند الرسوب في مادة أو مادتين', () => {
    const s = summarizeTerm({ mode: 'numeric', subjects: [subj('أ', 40), subj('ب', 45), subj('ج', 70)] }, rules);
    expect(s.failCount).toBe(2);
    expect(s.result).toBe('مكمل');
  });
  it('راسب عند الرسوب في أكثر من مادتين', () => {
    const s = summarizeTerm({ mode: 'numeric', subjects: [subj('أ', 40), subj('ب', 45), subj('ج', 10), subj('د', 90)] }, rules);
    expect(s.result).toBe('راسب');
  });
  it('الغائب يُحسب راسباً (افتراضياً) ودرجته صفر في المجموع', () => {
    const s = summarizeTerm({ mode: 'numeric', subjects: [subj('أ', null, { absent: true }), subj('ب', 80)] }, rules);
    expect(s.failCount).toBe(1);
    expect(s.total).toBe(80);
    expect(s.result).toBe('مكمل');
    const s2 = summarizeTerm({ mode: 'numeric', subjects: [subj('أ', null, { absent: true }), subj('ب', 80)] }, { ...rules, absent_is_fail: false });
    expect(s2.result).toBe('ناجح');
  });
  it('درجة ناقصة = النتيجة غير مكتملة', () => {
    const s = summarizeTerm({ mode: 'numeric', subjects: [subj('أ', null), subj('ب', 80)] }, rules);
    expect(s.missingCount).toBe(1);
    expect(s.result).toBeNull();
  });
  it('مواد بدرجات عظمى مختلفة', () => {
    const s = summarizeTerm({ mode: 'numeric', subjects: [subj('أ', 45, { max: 50, pass: 25 }), subj('ب', 100)] }, rules);
    expect(s.percent).toBe(96.67);
  });
});

describe('التقييم الوصفي', () => {
  it('ضعيف = راسب، والباقي ناجح، ولا مجموع', () => {
    const t = { mode: 'descriptive', subjects: [{ name: 'أ', grade: 'ممتاز' }, { name: 'ب', grade: 'ضعيف' }, { name: 'ج', grade: 'مقبول' }] };
    const s = summarizeTerm(t, rules);
    expect(s.failCount).toBe(1);
    expect(s.result).toBe('مكمل');
    expect(s.total).toBeNull();
    expect(s.percent).toBeNull();
    expect(failedSubjects(t, rules).map((r) => r.name)).toEqual(['ب']);
  });
});

describe('الدور الثاني', () => {
  const final = { mode: 'numeric', subjects: [subj('عربي', 40), subj('رياضيات', 80), subj('علوم', 30)] };
  it('ينجح إذا نجح في كل مواد الدور الثاني', () => {
    const merged = mergeSecondRound(final, { mode: 'numeric', subjects: [subj('عربي', 60), subj('علوم', 55)] });
    const s = summarizeTerm(merged, rules, { afterSecondRound: true });
    expect(s.result).toBe('ناجح');
    expect(merged.subjects.find((x) => x.name === 'رياضيات').mark).toBe(80);
    expect(merged.subjects.find((x) => x.name === 'عربي').retaken).toBe(true);
  });
  it('يرسب إذا رسب في أي مادة من الدور الثاني', () => {
    const merged = mergeSecondRound(final, { mode: 'numeric', subjects: [subj('عربي', 60), subj('علوم', 20)] });
    expect(summarizeTerm(merged, rules, { afterSecondRound: true }).result).toBe('راسب');
  });
});

describe('قراءة خلية الدرجة', () => {
  it('أرقام عادية وعربية وكسور', () => {
    expect(parseMarkCell(85, 'numeric', 100)).toEqual({ mark: 85 });
    expect(parseMarkCell('٨٥', 'numeric', 100)).toEqual({ mark: 85 });
    expect(parseMarkCell('٧٥٫٥', 'numeric', 100)).toEqual({ mark: 75.5 });
    expect(parseMarkCell(' 90 ', 'numeric', 100)).toEqual({ mark: 90 });
  });
  it('خارج المدى أو نص غير صحيح', () => {
    expect(parseMarkCell(101, 'numeric', 100).error).toBeTruthy();
    expect(parseMarkCell(-1, 'numeric', 100).error).toBeTruthy();
    expect(parseMarkCell('abc', 'numeric', 100).error).toBeTruthy();
    expect(parseMarkCell(60, 'numeric', 50).error).toBeTruthy();
  });
  it('غائب وفارغ', () => {
    expect(parseMarkCell('غائب', 'numeric', 100)).toEqual({ absent: true });
    expect(parseMarkCell('غ', 'descriptive')).toEqual({ absent: true });
    expect(parseMarkCell('', 'numeric')).toEqual({ empty: true });
    expect(parseMarkCell(null, 'numeric')).toEqual({ empty: true });
  });
  it('تقديرات وصفية مع اختلاف الكتابة', () => {
    expect(parseMarkCell('جيد جدا', 'descriptive')).toEqual({ grade: 'جيد جداً' });
    expect(parseMarkCell('ممتاز', 'descriptive')).toEqual({ grade: 'ممتاز' });
    expect(parseMarkCell('رائع', 'descriptive').error).toBeTruthy();
    expect(parseMarkCell(90, 'descriptive').error).toBeTruthy();
  });
});
