-- =====================================================================
-- 09_final_result.sql — تحديث: حساب النتيجة النهائية لكل مادة
--
--   معدل الفصل = متوسط امتحاناته
--   السعي السنوي = (معدل الفصل الأول + نصف السنة + معدل الفصل الثاني) ÷ 3
--   الدرجة النهائية = (السعي السنوي + الامتحان النهائي) ÷ 2
--
-- آمن على البيانات: يضيف عموداً واحداً للفصول فقط، ولا يغيّر أي طالب أو درجة.
-- شغّله بعد الملف 08. تشغيله أكثر من مرة آمن.
-- =====================================================================

-- دور كل امتحان في النتيجة النهائية:
--   s1 = الفصل الأول، mid = نصف السنة، s2 = الفصل الثاني، final = الامتحان النهائي
alter table public.terms add column if not exists final_part text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'terms_final_part_check') then
    alter table public.terms add constraint terms_final_part_check
      check (final_part is null or final_part in ('s1','mid','s2','final'));
  end if;
end;
$$;

-- تعيين الأدوار للامتحانات الموجودة (فقط إذا لم تُعيَّن من قبل)
update public.terms set final_part = 's1'    where final_part is null and group_name = 'الفصل الأول';
update public.terms set final_part = 's2'    where final_part is null and group_name = 'الفصل الثاني';
update public.terms set final_part = 'final' where final_part is null and group_name = 'الامتحان النهائي';
update public.terms set final_part = 'mid'   where final_part is null and name = 'نصف السنة'
  and not exists (select 1 from public.terms t2 where t2.final_part = 'mid');

-- دالة الأهل: نفس السابق مع دور كل امتحان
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
      select tm.id, tm.name, tm.kind, tm.sort_order, tm.group_name, tm.exam_label, tm.group_average, tm.final_part,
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
        'part',         t.final_part,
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
