// رموز الطلاب: 8 أحرف من أحرف كبيرة وأرقام بدون الأحرف المتشابهة 0/O/1/I/L
import { toWesternDigits } from './arabic.js';

export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 8;

function cryptoBytes(n) {
  const arr = new Uint8Array(n);
  globalThis.crypto.getRandomValues(arr);
  return arr;
}

/** توليد رمز عشوائي آمن (بدون انحياز) */
export function generateCode(length = CODE_LENGTH, randomBytes = cryptoBytes) {
  const n = CODE_ALPHABET.length; // 31
  const limit = 256 - (256 % n); // لتجنّب الانحياز
  let out = '';
  while (out.length < length) {
    const bytes = randomBytes(length * 2);
    for (const b of bytes) {
      if (b < limit) out += CODE_ALPHABET[b % n];
      if (out.length === length) break;
    }
  }
  return out;
}

/** توليد عدد من الرموز غير المكررة وغير الموجودة في المجموعة المعطاة */
export function generateUniqueCodes(count, existing = new Set(), randomBytes = cryptoBytes) {
  const taken = new Set(existing);
  const codes = [];
  while (codes.length < count) {
    const c = generateCode(CODE_LENGTH, randomBytes);
    if (!taken.has(c)) {
      taken.add(c);
      codes.push(c);
    }
  }
  return codes;
}

/** توحيد الرمز المُدخل: حذف المسافات والشرطات، أرقام عربية → عادية، أحرف كبيرة */
export function normalizeCode(value) {
  return toWesternDigits(value).replace(/[\s\-_ـ]/g, '').toUpperCase();
}

export function isValidCodeFormat(code) {
  return /^[A-Z0-9]{8,20}$/.test(code);
}
