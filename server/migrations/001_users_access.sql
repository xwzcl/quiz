-- ==========================================================
--  Quizai.uz — Supabase migratsiyasi
--  Supabase → SQL Editor → shu faylni to'liq qo'yib "Run".
--  Bir necha marta bajarilsa ham xato bermaydi (idempotent).
-- ==========================================================

-- ---------- 1. Foydalanuvchilar (host/o'qituvchilar) ----------
create table if not exists public.users (
  id          bigserial primary key,
  email       text not null,
  name        text,
  picture     text,
  first_login timestamptz default now(),
  last_login  timestamptz,
  login_count integer not null default 1
);

alter table public.users
  add column if not exists access_level text        not null default 'trial',
  add column if not exists access_until  timestamptz,
  add column if not exists quota_limit   integer     not null default 10,
  add column if not exists quota_used    integer     not null default 0,
  add column if not exists note          text,
  add column if not exists updated_at    timestamptz not null default now();

alter table public.users drop constraint if exists users_access_level_chk;
alter table public.users add constraint users_access_level_chk
  check (access_level in ('trial', 'day', 'unlimited', 'blocked'));

create unique index if not exists users_email_uidx on public.users (lower(email));
create index        if not exists users_access_idx on public.users (access_level);

-- Loyiha egasiga cheksiz ruhsat.
update public.users
   set access_level = 'unlimited', access_until = null, updated_at = now()
 where lower(email) = 'obidbekqobilov@gmail.com';

-- ---------- 2. Saqlangan testlar ----------
create table if not exists public.saved_quizzes (
  id            bigserial primary key,
  slug          text not null unique,
  mode          text not null default 'fixed',
  title         text not null,
  grade         integer,
  subject       text,
  topic         text,
  book_title    text,
  teacher_email text,
  topic_id      text,
  slot_template jsonb,
  questions     jsonb,
  created_at    timestamptz not null default now()
);

create index if not exists saved_quizzes_created_idx on public.saved_quizzes (created_at desc);
create index if not exists saved_quizzes_subject_idx on public.saved_quizzes (subject);
create index if not exists saved_quizzes_grade_idx   on public.saved_quizzes (grade);

-- ---------- 3. Xavfsizlik ----------
-- Server service_role kaliti bilan ishlaydi va RLS'dan o'tadi; anon kalit
-- bilan tashqaridan o'qish/yozish yopiladi (siyosat qo'shilmagani uchun).
alter table public.users        enable row level security;
alter table public.saved_quizzes enable row level security;

drop policy if exists "users_no_public_access"         on public.users;
drop policy if exists "saved_quizzes_no_public_access" on public.saved_quizzes;
