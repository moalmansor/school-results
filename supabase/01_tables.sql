-- =====================================================================
-- 01_tables.sql — إنشاء الجداول
-- شغّل هذا الملف أولاً في محرر SQL في Supabase
-- =====================================================================

-- المشرفون (المستخدمون المسموح لهم بالدخول إلى لوحة الإدارة)
create table if not exists public.admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  email      text,
  created_at timestamptz not null default now()
);

-- الإعدادات العامة (صف واحد فقط id = 1)
create table if not exists public.settings (
  id                  smallint primary key default 1 check (id = 1),
  school_name         text not null default 'اسم المدرسة',
  logo                text,                      -- صورة الشعار (data URL صغيرة)
  site_url            text,                      -- رابط الموقع (يُستخدم في رموز QR)
  sections            text[] not null default array['أ','ب','ج'],
  complement_max      smallint not null default 2 check (complement_max between 0 and 20),
  absent_is_fail      boolean not null default true,
  show_days_absent    boolean not null default false,
  show_teacher_note   boolean not null default false,
  show_rank           boolean not null default false,
  updated_at          timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict (id) do nothing;

-- السنوات الدراسية
create table if not exists public.academic_years (
  id         bigint generated always as identity primary key,
  name       text not null unique,                -- مثال: 2025-2026
  is_current boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists academic_years_one_current
  on public.academic_years (is_current) where is_current;

-- إعدادات الصفوف (نوع التقييم لكل صف)
create table if not exists public.grade_settings (
  grade        smallint primary key check (grade between 1 and 6),
  grading_mode text not null default 'numeric' check (grading_mode in ('numeric','descriptive'))
);
insert into public.grade_settings (grade)
  select g from generate_series(1,6) g on conflict (grade) do nothing;

-- الفصول / الأدوار
--   kind: regular = فصل عادي، final = نهاية السنة، second_round = الدور الثاني
create table if not exists public.terms (
  id         bigint generated always as identity primary key,
  name       text not null unique,
  kind       text not null default 'regular' check (kind in ('regular','final','second_round')),
  sort_order int  not null default 0,
  created_at timestamptz not null default now()
);

-- المواد
create table if not exists public.subjects (
  id         bigint generated always as identity primary key,
  name       text not null unique,
  max_mark   numeric(6,2) not null default 100 check (max_mark > 0),
  pass_mark  numeric(6,2) not null default 50  check (pass_mark >= 0),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  check (pass_mark <= max_mark)
);

-- ربط المواد بالصفوف
create table if not exists public.grade_subjects (
  grade      smallint not null check (grade between 1 and 6),
  subject_id bigint not null references public.subjects(id) on delete cascade,
  primary key (grade, subject_id)
);

-- الطلاب (الهوية الثابتة للطالب + رمز الدخول)
create table if not exists public.students (
  id             bigint generated always as identity primary key,
  full_name      text not null check (length(trim(full_name)) > 0),
  student_number text,
  status         text not null default 'active'
                 check (status in ('active','transferred','withdrawn','graduated')),
  code           text not null unique check (code ~ '^[A-Z0-9]{8,20}$'),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index if not exists students_number_unique
  on public.students (student_number) where student_number is not null and student_number <> '';

-- تسجيل الطالب في سنة دراسية (الصف والشعبة لكل سنة)
create table if not exists public.enrollments (
  id         bigint generated always as identity primary key,
  student_id bigint not null references public.students(id) on delete cascade,
  year_id    bigint not null references public.academic_years(id) on delete cascade,
  grade      smallint not null check (grade between 1 and 6),
  section    text,
  created_at timestamptz not null default now(),
  unique (student_id, year_id)
);
create index if not exists enrollments_year_grade on public.enrollments (year_id, grade);

-- الدرجات: طالب (تسجيل) × مادة × فصل
create table if not exists public.results (
  enrollment_id bigint not null references public.enrollments(id) on delete cascade,
  term_id       bigint not null references public.terms(id) on delete cascade,
  subject_id    bigint not null references public.subjects(id) on delete cascade,
  mark          numeric(6,2) check (mark >= 0),
  grade_text    text check (grade_text in ('ممتاز','جيد جداً','جيد','متوسط','مقبول','ضعيف')),
  absent        boolean not null default false,
  updated_at    timestamptz not null default now(),
  primary key (enrollment_id, term_id, subject_id)
);
create index if not exists results_term on public.results (term_id);

-- حقول اختيارية لكل طالب في كل فصل
create table if not exists public.term_extras (
  enrollment_id bigint not null references public.enrollments(id) on delete cascade,
  term_id       bigint not null references public.terms(id) on delete cascade,
  days_absent   int check (days_absent >= 0),
  teacher_note  text,
  updated_at    timestamptz not null default now(),
  primary key (enrollment_id, term_id)
);

-- النشر: سنة × صف × فصل
create table if not exists public.publications (
  year_id      bigint not null references public.academic_years(id) on delete cascade,
  grade        smallint not null check (grade between 1 and 6),
  term_id      bigint not null references public.terms(id) on delete cascade,
  published    boolean not null default false,
  published_at timestamptz,
  updated_at   timestamptz,   -- آخر تعديل على الدرجات بعد النشر
  primary key (year_id, grade, term_id)
);

-- سجل النشاطات
create table if not exists public.activity_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  user_id    uuid default auth.uid(),
  user_email text,
  action     text not null,
  details    text
);
create index if not exists activity_log_at on public.activity_log (at desc);

-- محاولات البحث بالرمز (للحماية من التخمين)
create table if not exists public.lookup_attempts (
  id      bigint generated always as identity primary key,
  client  text not null,
  at      timestamptz not null default now(),
  success boolean not null default false
);
create index if not exists lookup_attempts_client_at on public.lookup_attempts (client, at);
create index if not exists lookup_attempts_at on public.lookup_attempts (at);
