-- =====================================================================
-- 02_functions.sql — الدوال والمشغّلات (Triggers)
-- =====================================================================

-- توحيد صيغة الرمز: إزالة المسافات والشرطات، تحويل الأرقام العربية/الفارسية، أحرف كبيرة
create or replace function public.normalize_code(p text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select nullif(
    upper(
      regexp_replace(
        translate(coalesce(p, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
        '[\s\-_ـ]', '', 'g'
      )
    ), '')
$$;

-- هل المستخدم الحالي مشرف؟
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.admins a where a.user_id = auth.uid())
$$;

-- عنوان العميل (من ترويسات الطلب التي يمررها Supabase)
create or replace function public.client_ip()
returns text
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  h json;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    h := null;
  end;
  return coalesce(
    nullif(trim(split_part(h ->> 'cf-connecting-ip', ',', 1)), ''),
    nullif(trim(split_part(h ->> 'x-real-ip', ',', 1)), ''),
    nullif(trim(split_part(h ->> 'x-forwarded-for', ',', 1)), ''),
    'unknown'
  );
end;
$$;

-- ---------------------------------------------------------------------
-- دالة الأهل: عرض النتيجة بالرمز
--   * لا تُرجع إلا بيانات الطالب صاحب الرمز
--   * لا تُرجع إلا الفصول المنشورة
--   * ترفض بعد 10 محاولات خاطئة خلال 15 دقيقة من نفس العميل
-- ---------------------------------------------------------------------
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
      select tm.id, tm.name, tm.kind, tm.sort_order, p.published_at, p.updated_at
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

-- ---------------------------------------------------------------------
-- دالة صغيرة غير ضارة: تُستخدم لإبقاء المشروع نشطاً ولعرض اسم المدرسة وشعارها
-- ---------------------------------------------------------------------
create or replace function public.ping()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'ok', true,
    'school_name', s.school_name,
    'logo', s.logo,
    'site_url', s.site_url,
    'time', now()
  )
  from public.settings s where s.id = 1
$$;

-- ---------------------------------------------------------------------
-- دوال الإدارة (تعمل بصلاحيات المستخدم + سياسات RLS + فحص is_admin)
-- ---------------------------------------------------------------------

-- استيراد الطلاب دفعة واحدة (كل شيء أو لا شيء)
create or replace function public.admin_import_students(p_rows jsonb)
returns int
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  r record;
  v_id bigint;
  n int := 0;
begin
  if not public.is_admin() then
    raise exception 'غير مصرح';
  end if;
  for r in
    select * from jsonb_to_recordset(p_rows)
      as x(full_name text, student_number text, code text, year_id bigint, grade smallint, section text)
  loop
    insert into public.students (full_name, student_number, code)
    values (trim(r.full_name), nullif(trim(coalesce(r.student_number, '')), ''), public.normalize_code(r.code))
    returning id into v_id;
    insert into public.enrollments (student_id, year_id, grade, section)
    values (v_id, r.year_id, r.grade, nullif(trim(coalesce(r.section, '')), ''));
    n := n + 1;
  end loop;
  insert into public.activity_log (action, details) values ('استيراد طلاب', 'عدد الطلاب: ' || n);
  return n;
end;
$$;

-- ترحيل الطلاب إلى سنة جديدة
--   p_rows: [{student_id, grade (null = تخرج / لا يُرحّل), section, new_code (اختياري), graduate (bool)}]
create or replace function public.admin_promote(p_target_year bigint, p_rows jsonb)
returns int
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  r record;
  n int := 0;
begin
  if not public.is_admin() then
    raise exception 'غير مصرح';
  end if;
  for r in
    select * from jsonb_to_recordset(p_rows)
      as x(student_id bigint, grade smallint, section text, new_code text, graduate boolean)
  loop
    if coalesce(r.graduate, false) then
      update public.students set status = 'graduated' where id = r.student_id;
    elsif r.grade is not null then
      insert into public.enrollments (student_id, year_id, grade, section)
      values (r.student_id, p_target_year, r.grade, nullif(trim(coalesce(r.section, '')), ''))
      on conflict (student_id, year_id) do nothing;
      if nullif(r.new_code, '') is not null then
        update public.students set code = public.normalize_code(r.new_code) where id = r.student_id;
      end if;
      n := n + 1;
    end if;
  end loop;
  insert into public.activity_log (action, details)
  values ('ترحيل الطلاب', 'إلى السنة: ' || (select name from public.academic_years where id = p_target_year) || ' — عدد: ' || n);
  return n;
end;
$$;

-- نشر أو إلغاء نشر نتيجة (سنة × صف × فصل)
create or replace function public.admin_set_published(p_year bigint, p_grade smallint, p_term bigint, p_published boolean)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'غير مصرح';
  end if;
  insert into public.publications (year_id, grade, term_id, published, published_at, updated_at)
  values (p_year, p_grade, p_term, p_published, case when p_published then now() end, null)
  on conflict (year_id, grade, term_id) do update
     set published    = excluded.published,
         published_at = case when excluded.published then now() else publications.published_at end,
         updated_at   = case when excluded.published then null else publications.updated_at end;
  insert into public.activity_log (action, details)
  values (case when p_published then 'نشر النتائج' else 'إلغاء النشر' end,
          (select name from public.academic_years where id = p_year) || ' — الصف ' || p_grade || ' — ' ||
          (select name from public.terms where id = p_term));
end;
$$;

-- اكتمال الدرجات لكل (سنة × صف × فصل)
create or replace function public.admin_completeness()
returns table (year_id bigint, grade smallint, term_id bigint, students int, complete int)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  with act as (
    select e.id, e.year_id, e.grade
      from public.enrollments e
      join public.students s on s.id = e.student_id
     where s.status = 'active'
  ),
  need as (
    select g.grade, count(*) as n from public.grade_subjects g group by g.grade
  ),
  filled as (
    select r.enrollment_id, r.term_id,
           count(*) filter (where r.mark is not null or r.grade_text is not null or r.absent) as f,
           count(*) as total
      from public.results r
     group by r.enrollment_id, r.term_id
  ),
  filled_grade as (
    select r.enrollment_id, r.term_id, count(*) as f
      from public.results r
      join public.enrollments e on e.id = r.enrollment_id
      join public.grade_subjects g on g.grade = e.grade and g.subject_id = r.subject_id
     where r.mark is not null or r.grade_text is not null or r.absent
     group by r.enrollment_id, r.term_id
  )
  -- الفصول العادية ونهاية السنة: كل الطلاب الفعّالين × كل مواد الصف
  select a.year_id, a.grade, t.id,
         count(*)::int,
         count(*) filter (where coalesce(n.n, 0) > 0 and coalesce(fg.f, 0) >= n.n)::int
    from act a
    cross join public.terms t
    left join need n on n.grade = a.grade
    left join filled_grade fg on fg.enrollment_id = a.id and fg.term_id = t.id
   where t.kind <> 'second_round'
   group by a.year_id, a.grade, t.id
  union all
  -- الدور الثاني: فقط الطلاب الذين لديهم مواد فيه
  select a.year_id, a.grade, t.id,
         count(*)::int,
         count(*) filter (where fl.f >= fl.total)::int
    from act a
    join filled fl on fl.enrollment_id = a.id
    join public.terms t on t.id = fl.term_id and t.kind = 'second_round'
   group by a.year_id, a.grade, t.id
$$;

-- ---------------------------------------------------------------------
-- المشغّلات (Triggers)
-- ---------------------------------------------------------------------

-- تحديث updated_at تلقائياً
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_touch_students on public.students;
create trigger trg_touch_students before update on public.students
  for each row execute function public.touch_updated_at();
drop trigger if exists trg_touch_results on public.results;
create trigger trg_touch_results before update on public.results
  for each row execute function public.touch_updated_at();
drop trigger if exists trg_touch_extras on public.term_extras;
create trigger trg_touch_extras before update on public.term_extras
  for each row execute function public.touch_updated_at();
drop trigger if exists trg_touch_settings on public.settings;
create trigger trg_touch_settings before update on public.settings
  for each row execute function public.touch_updated_at();

-- تعبئة بريد المستخدم في سجل النشاطات
create or replace function public.fill_activity_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.user_id := coalesce(new.user_id, auth.uid());
  if new.user_email is null and new.user_id is not null then
    select u.email into new.user_email from auth.users u where u.id = new.user_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_fill_activity_user on public.activity_log;
create trigger trg_fill_activity_user before insert on public.activity_log
  for each row execute function public.fill_activity_user();

-- عند تعديل الدرجات بعد النشر: تسجيل تاريخ التحديث + إضافة سطر في سجل النشاطات
create or replace function public.on_marks_changed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_enr   bigint;
  v_term  bigint;
  v_year  bigint;
  v_grade smallint;
  v_prev  timestamptz;
begin
  if tg_op = 'UPDATE' and (to_jsonb(old) - 'updated_at') = (to_jsonb(new) - 'updated_at') then
    return null;  -- لا تغيير فعلي
  end if;
  if tg_op = 'DELETE' then
    v_enr := old.enrollment_id; v_term := old.term_id;
  else
    v_enr := new.enrollment_id; v_term := new.term_id;
  end if;

  select e.year_id, e.grade into v_year, v_grade from public.enrollments e where e.id = v_enr;
  if v_year is null then
    return null;
  end if;

  select p.updated_at into v_prev
    from public.publications p
   where p.year_id = v_year and p.grade = v_grade and p.term_id = v_term and p.published;
  if not found then
    return null;
  end if;

  update public.publications p
     set updated_at = now()
   where p.year_id = v_year and p.grade = v_grade and p.term_id = v_term;

  -- سطر واحد في السجل كل 10 دقائق على الأكثر لكل نتيجة منشورة
  if v_prev is null or v_prev < now() - interval '10 minutes' then
    insert into public.activity_log (action, details)
    values ('تعديل درجات بعد النشر',
            (select name from public.academic_years where id = v_year) || ' — الصف ' || v_grade || ' — ' ||
            (select name from public.terms where id = v_term));
  end if;
  return null;
end;
$$;

drop trigger if exists trg_results_changed on public.results;
create trigger trg_results_changed after insert or update or delete on public.results
  for each row execute function public.on_marks_changed();
drop trigger if exists trg_extras_changed on public.term_extras;
create trigger trg_extras_changed after insert or update or delete on public.term_extras
  for each row execute function public.on_marks_changed();
