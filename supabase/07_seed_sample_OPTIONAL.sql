-- =====================================================================
-- 07_seed_sample_OPTIONAL.sql — بيانات تجريبية (اختياري — للتجربة فقط!)
-- لا تشغّل هذا الملف على بيانات المدرسة الحقيقية.
-- يضيف 6 طلاب تجريبيين مع درجات، وينشر بعض النتائج.
-- رموز التجربة: TEST2345 (ناجح)، TEST2346 (مكمل ثم ناجح في الدور الثاني)،
--               TEST2347 (راسب)، TEST2348 (غائب في مادة)، TEST2349 و TEST2352 (تقييم وصفي)
-- لحذف البيانات التجريبية لاحقاً:
--   delete from public.students where code like 'TEST%';
-- =====================================================================

-- الصف الثاني يستخدم التقييم الوصفي
update public.grade_settings set grading_mode = 'descriptive' where grade = 2;

do $$
declare
  y   bigint := (select id from public.academic_years where is_current limit 1);
  t1  bigint := (select id from public.terms where name = 'نصف السنة');
  t2  bigint := (select id from public.terms where name = 'نهاية السنة');
  t3  bigint := (select id from public.terms where name = 'الدور الثاني');
  rec record;
  sid bigint;
  eid bigint;
  subj record;
  i int;
  marks numeric[];
  grades text[];
begin
  if y is null then raise exception 'لا توجد سنة دراسية حالية — شغّل 05_default_data.sql أولاً'; end if;

  for rec in
    select * from (values
      ('أحمد علي حسن',      1, 'أ', 'TEST2345', '1001', array[95, 88, 90, 97, 85]::numeric[], null::text[]),
      ('زينب محمد جاسم',    1, 'أ', 'TEST2346', '1002', array[70, 45, 66, 80, 75]::numeric[], null::text[]),
      ('علي حسين كاظم',     1, 'ب', 'TEST2347', '1003', array[30, 40, 45, 70, 60]::numeric[], null::text[]),
      ('فاطمة عباس ناصر',   1, 'ب', 'TEST2348', '1004', array[88, 92, -1, 90, 79]::numeric[], null::text[]),
      ('مريم سعد عبد الله', 2, 'أ', 'TEST2349', '2001', null::numeric[], array['ممتاز','جيد جداً','ممتاز','جيد','ممتاز']),
      ('حسن كريم مهدي',     2, 'أ', 'TEST2352', '2002', null::numeric[], array['جيد','متوسط','مقبول','جيد','ضعيف'])
    ) as v(name, grade, section, code, num, marks, grades)
  loop
    insert into public.students (full_name, student_number, code)
    values (rec.name, rec.num, rec.code)
    on conflict (code) do nothing
    returning id into sid;
    continue when sid is null;

    insert into public.enrollments (student_id, year_id, grade, section)
    values (sid, y, rec.grade, rec.section) returning id into eid;

    i := 0;
    for subj in
      select s.id, s.max_mark from public.subjects s
        join public.grade_subjects g on g.subject_id = s.id and g.grade = rec.grade
       order by s.sort_order, s.id
    loop
      i := i + 1;
      exit when i > 5;
      -- نصف السنة ونهاية السنة
      if rec.marks is not null then
        insert into public.results (enrollment_id, term_id, subject_id, mark, absent)
        values (eid, t1, subj.id, case when rec.marks[i] < 0 then 60 else least(subj.max_mark, rec.marks[i] + 5) end, false),
               (eid, t2, subj.id, case when rec.marks[i] < 0 then null else rec.marks[i] end, rec.marks[i] < 0);
      else
        insert into public.results (enrollment_id, term_id, subject_id, grade_text)
        values (eid, t1, subj.id, rec.grades[i]),
               (eid, t2, subj.id, rec.grades[i]);
      end if;
    end loop;

    -- الدور الثاني لزينب (رسبت في مادة واحدة: اللغة العربية)
    if rec.code = 'TEST2346' then
      insert into public.results (enrollment_id, term_id, subject_id, mark)
      select eid, t3, s.id, 68 from public.subjects s where s.name = 'اللغة العربية';
    end if;
  end loop;

  insert into public.term_extras (enrollment_id, term_id, days_absent, teacher_note)
  select e.id, t2, 3, 'طالب مجتهد، نتمنى له دوام التوفيق.'
    from public.enrollments e join public.students s on s.id = e.student_id
   where s.code = 'TEST2345'
  on conflict do nothing;

  -- نشر النتائج التجريبية
  insert into public.publications (year_id, grade, term_id, published, published_at) values
    (y, 1, t1, true, now()), (y, 1, t2, true, now()), (y, 1, t3, true, now()),
    (y, 2, t1, true, now())
  on conflict (year_id, grade, term_id) do update set published = true, published_at = now();
end $$;
