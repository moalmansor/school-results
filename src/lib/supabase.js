import { createClient } from '@supabase/supabase-js';

/**
 * توحيد رابط المشروع: يقبل الأخطاء الشائعة عند النسخ مثل
 * https://xxx.supabase.co/rest/v1/  أو  رابط لوحة التحكم supabase.com/dashboard/project/xxx
 * ويحوّلها إلى https://xxx.supabase.co فقط
 */
export function normalizeSupabaseUrl(raw) {
  let s = String(raw || '').trim().replace(/^["']|["']$/g, '');
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    const dash = /\/project\/([a-z0-9]{10,})/i.exec(u.pathname);
    if (/(^|\.)supabase\.com$/i.test(u.hostname) && dash) return `https://${dash[1].toLowerCase()}.supabase.co`;
    return u.origin;
  } catch {
    return s;
  }
}

const url = normalizeSupabaseUrl(import.meta.env.VITE_SUPABASE_URL);
const key = (import.meta.env.VITE_SUPABASE_KEY || '').trim();

/** منع استخدام المفتاح السري في الواجهة */
function isSecretKey(k) {
  if (k.startsWith('sb_secret_')) return true;
  if (k.startsWith('eyJ')) {
    try {
      const payload = JSON.parse(atob(k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      return payload.role === 'service_role';
    } catch {
      return false;
    }
  }
  return false;
}

export const configError = !url || !key
  ? 'لم يتم ضبط إعدادات الاتصال بقاعدة البيانات (VITE_SUPABASE_URL و VITE_SUPABASE_KEY). راجع ملف README.'
  : isSecretKey(key)
    ? 'خطأ أمني: تم وضع المفتاح السري (service_role / secret) في إعدادات الموقع. استبدله فوراً بالمفتاح العام (publishable أو anon).'
    : null;

export const supabase = configError
  ? null
  : createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' },
    });
