-- ==========================================================
--  Quizai.uz — Supabase migratsiyasi (3)
--  Supabase → SQL Editor → shu faylni to'liq qo'yib "Run".
--  Bir necha marta bajarilsa ham xato bermaydi (idempotent).
--
--  Saqlangan test qaysi bo'limdan (Mavzu/Matn/PDF/Kitobdan/Yillik reja/
--  To'garak) yaratilganini bildiradi — "Saqlangan testlar" sahifasida
--  shu bo'limlar bo'yicha filtrlash uchun kerak.
-- ==========================================================

alter table public.saved_quizzes
  add column if not exists source text;

create index if not exists saved_quizzes_source_idx on public.saved_quizzes (source);
