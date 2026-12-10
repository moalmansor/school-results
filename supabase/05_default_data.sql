-- =====================================================================
-- 05_default_data.sql — بيانات أساسية (الفصول، السنة الحالية، المواد)
-- يمكن تعديلها لاحقاً من لوحة الإدارة. تشغيله أكثر من مرة آمن.
-- =====================================================================

insert into public.terms (name, kind, sort_order) values
  ('نصف السنة',   'regular',      1),
  ('نهاية السنة', 'final',        2),
  ('الدور الثاني', 'second_round', 3)
on conflict (name) do nothing;

insert into public.academic_years (name, is_current)
select '2025-2026', true
where not exists (select 1 from public.academic_years);

insert into public.subjects (name, sort_order) values
  ('التربية الإسلامية', 1),
  ('اللغة العربية',     2),
  ('اللغة الإنكليزية',  3),
  ('الرياضيات',         4),
  ('العلوم',            5)
on conflict (name) do nothing;

-- ربط المواد الخمس بكل الصفوف (1 إلى 6)
insert into public.grade_subjects (grade, subject_id)
select g, s.id
  from generate_series(1, 6) g
 cross join public.subjects s
 where s.name in ('التربية الإسلامية','اللغة العربية','اللغة الإنكليزية','الرياضيات','العلوم')
on conflict do nothing;
