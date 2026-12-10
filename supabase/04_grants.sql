-- =====================================================================
-- 04_grants.sql — صلاحيات واجهة البيانات (Data API)
-- مشاريع Supabase الجديدة (بعد 30 مايو 2026) تحتاج صلاحيات GRANT صريحة.
-- الزائر (anon) يملك فقط صلاحية تنفيذ get_results و ping.
-- =====================================================================

-- 1) سحب كل الصلاحيات الافتراضية أولاً
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

grant usage on schema public to anon, authenticated, service_role;

-- 2) الزائر (الأهل): دالتان فقط
grant execute on function public.get_results(text) to anon, authenticated;
grant execute on function public.ping()            to anon, authenticated;

-- 3) المستخدم المسجّل: الجداول (و RLS تمنع غير المشرفين)
grant select, insert, update, delete on
  public.settings, public.academic_years, public.grade_settings, public.terms,
  public.subjects, public.grade_subjects, public.students, public.enrollments,
  public.results, public.term_extras, public.publications
to authenticated;
grant select on public.admins to authenticated;
grant select, insert on public.activity_log to authenticated;
grant usage, select on all sequences in schema public to authenticated;

grant execute on function public.is_admin()                                    to authenticated;
grant execute on function public.normalize_code(text)                          to authenticated;
grant execute on function public.admin_import_students(jsonb)                  to authenticated;
grant execute on function public.admin_promote(bigint, jsonb)                  to authenticated;
grant execute on function public.admin_set_published(bigint, smallint, bigint, boolean) to authenticated;
grant execute on function public.admin_completeness()                          to authenticated;

-- 4) دور الخدمة (لا يُستخدم في الواجهة أبداً)
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
