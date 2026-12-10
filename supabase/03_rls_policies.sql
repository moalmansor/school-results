-- =====================================================================
-- 03_rls_policies.sql — تفعيل أمان مستوى الصفوف (RLS) على كل الجداول
-- لا يستطيع الزائر (anon) قراءة أي جدول مباشرة.
-- المشرفون فقط (المسجلون في جدول admins) يقرؤون ويكتبون.
-- =====================================================================

do $$
declare
  t text;
begin
  foreach t in array array[
    'admins','settings','academic_years','grade_settings','terms','subjects',
    'grade_subjects','students','enrollments','results','term_extras',
    'publications','activity_log','lookup_attempts'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- جداول يديرها المشرف بالكامل
do $$
declare
  t text;
begin
  foreach t in array array[
    'settings','academic_years','grade_settings','terms','subjects',
    'grade_subjects','students','enrollments','results','term_extras','publications'
  ] loop
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format(
      'create policy admin_all on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- جدول المشرفين: قراءة فقط للمشرفين (الإضافة تتم من محرر SQL)
drop policy if exists admin_read on public.admins;
create policy admin_read on public.admins
  for select to authenticated using (public.is_admin());

-- سجل النشاطات: قراءة وإضافة فقط (لا تعديل ولا حذف)
drop policy if exists admin_read on public.activity_log;
create policy admin_read on public.activity_log
  for select to authenticated using (public.is_admin());
drop policy if exists admin_insert on public.activity_log;
create policy admin_insert on public.activity_log
  for insert to authenticated with check (public.is_admin());

-- lookup_attempts: بلا سياسات = لا أحد يصل إليه إلا دالة get_results
