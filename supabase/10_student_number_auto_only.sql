-- =====================================================================
-- 10_student_number_auto_only.sql — رقم الطالب يعطيه النظام فقط
--
-- * كل طالب جديد يحصل على رقم فريد تلقائياً (أي رقم يُرسل من المستخدم يُتجاهل).
-- * رقم الطالب لا يمكن تغييره بعد إعطائه.
-- * الأرقام الموجودة حالياً تبقى كما هي، ولا تتغير أي بيانات أخرى.
-- شغّله بعد الملف 08. تشغيله أكثر من مرة آمن.
-- =====================================================================

create or replace function public.students_assign_number()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and nullif(trim(coalesce(old.student_number, '')), '') is not null then
    -- لا يمكن تغيير رقم موجود
    new.student_number := old.student_number;
  else
    -- طالب جديد (أو طالب قديم بلا رقم): رقم جديد من النظام
    new.student_number := public.next_student_number();
  end if;
  return new;
end;
$$;

drop trigger if exists students_assign_number on public.students;
create trigger students_assign_number
  before insert or update of student_number on public.students
  for each row execute function public.students_assign_number();

revoke all on function public.students_assign_number() from public, anon, authenticated;

-- احتياط: أي طالب بقي بلا رقم يحصل على رقم الآن (الأرقام الموجودة لا تتغير)
update public.students set student_number = null
 where nullif(trim(coalesce(student_number, '')), '') is null;
