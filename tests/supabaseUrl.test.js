import { describe, it, expect } from 'vitest';
import { normalizeSupabaseUrl } from '../src/lib/supabase.js';

describe('توحيد رابط Supabase', () => {
  it('يحذف أي مسار زائد بعد العنوان', () => {
    expect(normalizeSupabaseUrl('https://abcdefghij.supabase.co/rest/v1/')).toBe('https://abcdefghij.supabase.co');
    expect(normalizeSupabaseUrl(' https://abcdefghij.supabase.co/ ')).toBe('https://abcdefghij.supabase.co');
    expect(normalizeSupabaseUrl('abcdefghij.supabase.co')).toBe('https://abcdefghij.supabase.co');
    expect(normalizeSupabaseUrl('"https://abcdefghij.supabase.co"')).toBe('https://abcdefghij.supabase.co');
  });
  it('يحوّل رابط لوحة التحكم إلى رابط المشروع', () => {
    expect(normalizeSupabaseUrl('https://supabase.com/dashboard/project/abcdefghijklmnop/settings/api')).toBe('https://abcdefghijklmnop.supabase.co');
  });
});
