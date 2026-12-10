import { describe, it, expect } from 'vitest';
import { generateCode, generateUniqueCodes, normalizeCode, isValidCodeFormat, CODE_ALPHABET } from '../src/lib/codes.js';

describe('توليد الرموز', () => {
  it('ينتج 8 أحرف من الأحرف المسموحة فقط', () => {
    for (let i = 0; i < 2000; i++) {
      const c = generateCode();
      expect(c).toHaveLength(8);
      expect(c).toMatch(/^[A-Z2-9]{8}$/);
      expect(c).not.toMatch(/[01OIL]/);
      expect(isValidCodeFormat(c)).toBe(true);
    }
  });

  it('الأبجدية لا تحتوي الأحرف المتشابهة وطولها 31', () => {
    expect(CODE_ALPHABET).toHaveLength(31);
    for (const ch of '01OIL') expect(CODE_ALPHABET).not.toContain(ch);
    expect(new Set(CODE_ALPHABET).size).toBe(31);
  });

  it('يتجاهل البايتات التي تسبب انحيازاً', () => {
    // 248 فما فوق يجب تجاهلها
    let call = 0;
    const fake = (n) => {
      call++;
      return Uint8Array.from({ length: n }, (_, i) => (call === 1 && i < 4 ? 250 : i));
    };
    const c = generateCode(8, fake);
    expect(c).toHaveLength(8);
  });

  it('الرموز المولدة غير مكررة ولا تتصادم مع الموجود', () => {
    const existing = new Set(generateUniqueCodes(500));
    const more = generateUniqueCodes(1000, existing);
    expect(new Set(more).size).toBe(1000);
    for (const c of more) expect(existing.has(c)).toBe(false);
  });

  it('يعيد المحاولة عند التصادم', () => {
    // مولد يعطي نفس الرمز أولاً ثم رموزاً مختلفة
    let n = 0;
    const seq = (len) => {
      n++;
      return Uint8Array.from({ length: len }, (_, i) => (n <= 2 ? 0 : (i + n) % 31));
    };
    const codes = generateUniqueCodes(2, new Set(), seq);
    expect(new Set(codes).size).toBe(2);
  });
});

describe('توحيد الرمز المُدخل', () => {
  it('يقبل الأحرف الصغيرة والمسافات والأرقام العربية', () => {
    expect(normalizeCode('  ab cd-٢٣٤٥ ')).toBe('ABCD2345');
    expect(normalizeCode('abcd۲۳۴۵')).toBe('ABCD2345');
    expect(normalizeCode(null)).toBe('');
  });
  it('يرفض الصيغ غير الصحيحة', () => {
    expect(isValidCodeFormat('ABC')).toBe(false);
    expect(isValidCodeFormat('ABCD-2345')).toBe(false);
    expect(isValidCodeFormat('ABCD2345')).toBe(true);
  });
});
