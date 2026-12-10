import { createClient } from '@supabase/supabase-js';

const url = (import.meta.env.VITE_SUPABASE_URL || '').trim();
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
