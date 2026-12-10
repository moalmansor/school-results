// أدوات النصوص العربية: توحيد الأحرف، الأرقام، أسماء الصفوف

export const GRADE_NAMES = ['', 'الصف الأول', 'الصف الثاني', 'الصف الثالث', 'الصف الرابع', 'الصف الخامس', 'الصف السادس'];
export const GRADES = [1, 2, 3, 4, 5, 6];

export function gradeName(g) {
  return GRADE_NAMES[Number(g)] || '';
}

/** تحويل الأرقام العربية-الهندية والفارسية إلى أرقام عادية */
export function toWesternDigits(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.') // الفاصلة العشرية العربية
    .replace(/٬/g, ''); // فاصل الآلاف العربي
}

/**
 * توحيد النص العربي للبحث والمقارنة:
 * أ/إ/آ/ٱ → ا ، ة → ه ، ى → ي ، حذف التشكيل والتطويل ، توحيد المسافات
 */
export function normalizeArabic(value) {
  return toWesternDigits(value)
    .replace(/[ً-ٰٟـ]/g, '') // التشكيل + التطويل
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const ORDINALS = {
  'اول': 1, 'الاول': 1, 'اولي': 1, 'الاولي': 1,
  'ثاني': 2, 'الثاني': 2, 'ثانيه': 2, 'الثانيه': 2,
  'ثالث': 3, 'الثالث': 3, 'ثالثه': 3, 'الثالثه': 3,
  'رابع': 4, 'الرابع': 4, 'رابعه': 4, 'الرابعه': 4,
  'خامس': 5, 'الخامس': 5, 'خامسه': 5, 'الخامسه': 5,
  'سادس': 6, 'السادس': 6, 'سادسه': 6, 'السادسه': 6,
};

/** قراءة الصف من خلية: 1 أو ١ أو "الصف الأول" أو "الأول" → 1 ، وإلا null */
export function parseGrade(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isInteger(value) && value >= 1 && value <= 6 ? value : null;
  let s = normalizeArabic(value).replace(/^الصف\s*/, '').replace(/^صف\s*/, '').trim();
  if (/^[1-6]$/.test(s)) return Number(s);
  return ORDINALS[s] || null;
}

/** مقارنة نصين بعد التوحيد */
export function sameArabic(a, b) {
  return normalizeArabic(a) === normalizeArabic(b);
}
