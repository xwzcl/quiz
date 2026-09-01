-- =========================================================================
--  Quizai.uz — foydalanuvchilarni boshqarish uchun `users` jadvalini
--  kengaytirish. Supabase → SQL Editor → shu faylni to'liq nusxalab
--  "Run" bosing. Bir marta bajarilsa yetarli (IF NOT EXISTS bilan
--  yozilgani uchun qayta ishga tushirish ham xavfsiz).
-- =========================================================================

-- 1) Yangi ustunlar --------------------------------------------------------
alter table public.users
  add column if not exists access_level text        not null default 'trial',
  add column if not exists access_until  timestamptz,
  add column if not exists quota_limit   integer    not null default 10,
  add column if not exists quota_used    integer    not null default 0,
  add column if not exists note          text,
  add column if not exists updated_at    timestamptz not null default now();

-- 2) access_level faqat to'rt qiymatdan biri bo'lsin ----------------------
--    trial     — sinov: quota_limit ta test tuzishga ruhsat (standart 10)
--    day       — access_until sanasigacha cheksiz
--    unlimited — cheksiz, muddatsiz
--    blocked   — bloklangan, test tuza olmaydi
alter table public.users
  drop constraint if exists users_access_level_chk;

alter table public.users
  add constraint users_access_level_chk
  check (access_level in ('trial', 'day', 'unlimited', 'blocked'));

-- 3) Tezkor izlash uchun indekslar ---------------------------------------
create unique index if not exists users_email_uidx on public.users (lower(email));
create index        if not exists users_access_idx on public.users (access_level);

-- 4) Mavjud qatorlarni to'g'rilash ---------------------------------------
update public.users
   set access_level = coalesce(access_level, 'trial'),
       quota_limit  = coalesce(quota_limit, 10),
       quota_used   = coalesce(quota_used, 0)
 where access_level is null or quota_limit is null or quota_used is null;

-- 5) Loyiha egasiga darhol cheksiz ruhsat -------------------------------
update public.users
   set access_level = 'unlimited',
       access_until = null,
       updated_at   = now()
 where lower(email) = 'obidbekqobilov@gmail.com';

-- 6) RLS: jadvalga faqat server (service_role) kirsin -------------------
--    Frontend hech qachon bu jadvalga to'g'ridan-to'g'ri murojaat qilmaydi,
--    hamma o'qish/yozish server orqali (service key bilan) boradi.
alter table public.users enable row level security;

drop policy if exists "users_no_public_access" on public.users;
-- Hech qanday `anon`/`authenticated` policy yaratilmaydi — demak ular
-- uchun jadval yopiq. service_role RLS'ni chetlab o'tadi.
