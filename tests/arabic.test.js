import { describe, it, expect } from 'vitest';
import { normalizeArabic, parseGrade, toWesternDigits } from '../src/lib/arabic.js';

describe('توحيد النص العربي', () => {
  it('الهمزات والتاء المربوطة والألف المقصورة والتشكيل', () => {
    expect(normalizeArabic('أحمد')).toBe(normalizeArabic('احمد'));
    expect(normalizeArabic('إسراء')).toBe('اسراء');
    expect(normalizeArabic('آمنة')).toBe('امنه');
    expect(normalizeArabic('مُصْطَفَى')).toBe('مصطفي');
    expect(normalizeArabic('فاطمـــة  الزهراء')).toBe('فاطمه الزهراء');
  });
  it('الأرقام', () => {
    expect(toWesternDigits('٢٠٢٥-٢٠٢٦')).toBe('2025-2026');
  });
});

describe('قراءة الصف', () => {
  it('صيغ متعددة', () => {
    expect(parseGrade(1)).toBe(1);
    expect(parseGrade('٣')).toBe(3);
    expect(parseGrade('الصف الأول')).toBe(1);
    expect(parseGrade('الثاني')).toBe(2);
    expect(parseGrade('السادس')).toBe(6);
    expect(parseGrade('صف خامس')).toBe(5);
  });
  it('قيم غير صحيحة', () => {
    expect(parseGrade(7)).toBeNull();
    expect(parseGrade('السابع')).toBeNull();
    expect(parseGrade('')).toBeNull();
    expect(parseGrade(null)).toBeNull();
    expect(parseGrade(1.5)).toBeNull();
  });
});
