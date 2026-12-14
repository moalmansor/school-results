-- =====================================================================
-- 08_exams_and_student_numbers.sql — تحديث: الامتحانات والمحاولات + رقم طالب تلقائي
--
-- آمن على البيانات الموجودة: يضيف أعمدة وفصولاً جديدة فقط، ولا يحذف ولا يغيّر
-- أي طالب أو درجة. الطلاب الذين ليس لديهم "رقم طالب" يحصلون على رقم جديد،
-- والأرقام الموجودة تبقى كما هي. تشغيله أكثر من مرة آمن.
-- =====================================================================

-- 1) تجميع الامتحانات تحت عنوان واحد (مثل: الفصل الأول ← 3 امتحانات + المعدل)
alter table public.terms add column if not exists group_name    text;
alter table public.terms add column if not exists exam_label    text;
alter table public.terms add column if not exists group_average boolean not null default false;

-- 2) الامتحانات الجديدة
insert into public.terms (name, kind, sort_order, group_name, exam_label, group_average) values
  ('الفصل الأول — الامتحان الأول',       'regular', 101, 'الفصل الأول',       'الامتحان الأول',  true),
  ('الفصل الأول — الامتحان الثاني',      'regular', 102, 'الفصل الأول',       'الامتحان الثاني', true),
  ('الفصل الأول — الامتحان الثالث',      'regular', 103, 'الفصل الأول',       'الامتحان الثالث', true),
  ('الفصل الثاني — الامتحان الأول',      'regular', 301, 'الفصل الثاني',      'الامتحان الأول',  true),
  ('الفصل الثاني — الامتحان الثاني',     'regular', 302, 'الفصل الثاني',      'الامتحان الثاني', true),
  ('الفصل الثاني — الامتحان الثالث',     'regular', 303, 'الفصل الثاني',      'الامتحان الثالث', true),
  ('الامتحان النهائي — المحاولة الأولى',  'regular', 401, 'الامتحان النهائي',  'المحاولة الأولى',  false),
  ('الامتحان النهائي — المحاولة الثانية', 'regular', 402, 'الامتحان النهائي',  'المحاولة الثانية', false),
  ('الامتحان النهائي — المحاولة الثالثة', 'regular', 403, 'الامتحان النهائي',  'المحاولة الثالثة', false)
on conflict (name) do nothing;

-- ترتيب العرض فقط: نصف السنة بين الفصلين، والفصول القديمة بعد الامتحان النهائي
-- (يُطبّق فقط إذا لم يغيّر المشرف ترتيبها من قبل)
update public.terms set sort_order = 200 where name = 'نصف السنة'   and sort_order = 1;
update public.terms set sort_order = 500 where name = 'نهاية السنة' and sort_order = 2;
update public.terms set sort_order = 600 where name = 'الدور الثاني' and sort_order = 3;

-- 3) رقم طالب فريد لكل طالب، يُعطى تلقائياً عند الإضافة
create sequence if not exists public.student_number_seq;

select setval('public.student_number_seq', greatest(
  1000,
  coalesce((select max(student_number::bigint) from public.students where student_number ~ '^[0-9]{1,15}$'), 0),
  (select last_value from public.student_number_seq)
));

create or replace function public.next_student_number()
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v text;
begin
  loop
    v := nextval('public.student_number_seq')::text;
    exit when not exists (select 1 from public.students s where s.student_number = v);
  end loop;
  return v;
end;
$$;

-- قبل الحفظ: توحيد الأرقام العربية، وإعطاء رقم جديد إن كان فارغاً،
-- ومنع مسح رقم موجود (يبقى الرقم القديم)
create or replace function public.students_assign_number()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.student_number := nullif(trim(translate(coalesce(new.student_number, ''),
                          '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')), '');
  if new.student_number is null then
    if tg_op = 'UPDATE' and nullif(trim(coalesce(old.student_number, '')), '') is not null then
      new.student_number := old.student_number;
    else
      new.student_number := public.next_student_number();
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists students_assign_number on public.students;
create trigger students_assign_number
  before insert or update of student_number on public.students
  for each row execute function public.students_assign_number();

-- إعطاء أرقام للطلاب الموجودين الذين ليس لديهم رقم (الأرقام الموجودة لا تتغير)
do $$
declare
  r record;
  n int := 0;
begin
  for r in select id from public.students
            where nullif(trim(coalesce(student_number, '')), '') is null
            order by id
  loop
    update public.students set student_number = public.next_student_number() where id = r.id;
    n := n + 1;
  end loop;
  if n > 0 then
    insert into public.activity_log (action, details)
    values ('إعطاء أرقام للطلاب', 'عدد الطلاب الذين حصلوا على رقم جديد: ' || n);
  end if;
end;
$$;

revoke all on function public.next_student_number()    from public, anon, authenticated;
revoke all on function public.students_assign_number() from public, anon, authenticated;
grant usage, select on sequence public.student_number_seq to authenticated;

-- 4) دالة الأهل: نفس السابق مع معلومات التجميع (العنوان، اسم العمود، المعدل)
create or replace function public.get_results(code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_code      text := public.normalize_code(get_results.code);
  v_client    text := public.client_ip();
  v_limit     int  := case when public.client_ip() = 'unknown' then 300 else 10 end;
  v_fails     int;
  v_student   public.students%rowtype;
  v_settings  public.settings%rowtype;
  v_years     jsonb := '[]'::jsonb;
  v_terms     jsonb;
  v_subjects  jsonb;
  v_days      int;
  v_note      text;
  v_rank      int;
  v_rank_of   int;
  e record;
  t record;
begin
  -- تنظيف المحاولات القديمة
  delete from public.lookup_attempts where at < now() - interval '1 day';

  select count(*) into v_fails
    from public.lookup_attempts la
   where la.client = v_client and not la.success
     and la.at > now() - interval '15 minutes';
  if v_fails >= v_limit then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  if v_code is not null and v_code ~ '^[A-Z0-9]{8,20}$' then
    select * into v_student from public.students s where s.code = v_code;
  end if;

  if v_student.id is null then
    insert into public.lookup_attempts (client, success) values (v_client, false);
    perform pg_sleep(0.6);   -- إبطاء بسيط ضد التخمين
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  select * into v_settings from public.settings where id = 1;

  for e in
    select en.id, en.year_id, en.grade, en.section, y.name as year_name,
           coalesce(gs.grading_mode, 'numeric') as mode
      from public.enrollments en
      join public.academic_years y on y.id = en.year_id
      left join public.grade_settings gs on gs.grade = en.grade
     where en.student_id = v_student.id
     order by y.name desc
  loop
    v_terms := '[]'::jsonb;

    for t in
      select tm.id, tm.name, tm.kind, tm.sort_order, tm.group_name, tm.exam_label, tm.group_average,
             p.published_at, p.updated_at
        from public.publications p
        join public.terms tm on tm.id = p.term_id
       where p.year_id = e.year_id and p.grade = e.grade and p.published
       order by tm.sort_order, tm.id
    loop
      select coalesce(jsonb_agg(jsonb_build_object(
               'name',   sb.name,
               'max',    sb.max_mark,
               'pass',   sb.pass_mark,
               'mark',   r.mark,
               'grade',  r.grade_text,
               'absent', coalesce(r.absent, false)
             ) order by sb.sort_order, sb.id), '[]'::jsonb)
        into v_subjects
        from public.subjects sb
        left join public.results r
          on r.subject_id = sb.id and r.enrollment_id = e.id and r.term_id = t.id
       where (t.kind = 'second_round' and r.enrollment_id is not null)
          or (t.kind <> 'second_round' and (
                r.enrollment_id is not null
                or sb.id in (select g.subject_id from public.grade_subjects g where g.grade = e.grade)));

      -- الدور الثاني يظهر فقط للطالب الذي لديه مواد فيه
      if jsonb_array_length(v_subjects) = 0 then
        continue;
      end if;

      v_days := null; v_note := null; v_rank := null; v_rank_of := null;
      if v_settings.show_days_absent or v_settings.show_teacher_note then
        select x.days_absent, x.teacher_note into v_days, v_note
          from public.term_extras x where x.enrollment_id = e.id and x.term_id = t.id;
        if not v_settings.show_days_absent then v_days := null; end if;
        if not v_settings.show_teacher_note then v_note := null; end if;
      end if;

      if v_settings.show_rank and e.mode = 'numeric' and t.kind <> 'second_round' then
        select z.rk, z.cnt into v_rank, v_rank_of
          from (
            select r2.enrollment_id,
                   rank() over (order by sum(coalesce(r2.mark, 0)) desc) as rk,
                   count(*) over () as cnt
              from public.results r2
              join public.enrollments en2 on en2.id = r2.enrollment_id
              join public.students s2 on s2.id = en2.student_id
             where en2.year_id = e.year_id and en2.grade = e.grade
               and r2.term_id = t.id and s2.status = 'active'
             group by r2.enrollment_id
          ) z
         where z.enrollment_id = e.id;
      end if;

      v_terms := v_terms || jsonb_build_object(
        'name',         t.name,
        'kind',         t.kind,
        'group',        nullif(trim(coalesce(t.group_name, '')), ''),
        'label',        coalesce(nullif(trim(coalesce(t.exam_label, '')), ''), t.name),
        'average',      coalesce(t.group_average, false),
        'published_at', t.published_at,
        'updated_at',   t.updated_at,
        'mode',         e.mode,
        'subjects',     v_subjects,
        'days_absent',  v_days,
        'teacher_note', v_note,
        'rank',         v_rank,
        'rank_of',      v_rank_of
      );
    end loop;

    if jsonb_array_length(v_terms) > 0 then
      v_years := v_years || jsonb_build_object(
        'year',    e.year_name,
        'grade',   e.grade,
        'section', e.section,
        'terms',   v_terms
      );
    end if;
  end loop;

  if jsonb_array_length(v_years) = 0 then
    return jsonb_build_object('ok', false, 'error', 'not_published');
  end if;

  return jsonb_build_object(
    'ok', true,
    'student', jsonb_build_object('name', v_student.full_name),
    'years', v_years,
    'rules', jsonb_build_object(
      'complement_max', v_settings.complement_max,
      'absent_is_fail', v_settings.absent_is_fail
    )
  );
end;
$$;

grant execute on function public.get_results(text) to anon, authenticated;
