-- =====================================================================
-- 06_make_admin.sql — جعل مستخدم موجود مشرفاً
-- 1) أنشئ المستخدم أولاً من: Authentication > Users > Add user
-- 2) ضع بريده الإلكتروني مكان admin@example.com ثم شغّل الملف
-- =====================================================================

insert into public.admins (user_id, email)
select u.id, u.email
  from auth.users u
 where lower(u.email) = lower('admin@example.com')   -- ← غيّر البريد هنا
on conflict (user_id) do nothing;

-- للتحقق: يجب أن يظهر البريد في النتيجة
select * from public.admins;

-- لإزالة مشرف (اختياري):
-- delete from public.admins where lower(email) = lower('admin@example.com');
