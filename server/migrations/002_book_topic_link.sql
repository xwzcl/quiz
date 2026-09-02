-- ==========================================================
--  Quizai.uz — Supabase migratsiyasi (2)
--  Supabase → SQL Editor → shu faylni to'liq qo'yib "Run".
--  Bir necha marta bajarilsa ham xato bermaydi (idempotent).
--
--  "Kitobdan"/"Yillik reja" orqali saqlangan testni aynan qaysi
--  kitob bet oralig'iga tegishli ekanini bilish uchun (Kitoblar/Yillik
--  reja ro'yxatida ⚡ belgisini shu band uchun test saqlanganini
--  ko'rsatish uchun kerak). Eski qatorlarda bu ustunlar bo'sh qoladi.
-- ==========================================================

alter table public.saved_quizzes
  add column if not exists book_file text,
  add column if not exists page_from integer,
  add column if not exists page_to   integer;

create index if not exists saved_quizzes_book_topic_idx
  on public.saved_quizzes (book_file, page_from, page_to);
