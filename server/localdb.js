'use strict';
/* =========================================================================
   Supabase sozlanmagan bo'lsa вЂ” testlarni serverning o'z diskiga saqlash.
   server/data/quizzes/<slug>.json ko'rinishida.
   Eslatma: Render/Heroku kabi bepul tariflarda disk vaqtinchalik bo'lishi
   mumkin (qayta ishga tushganda tozalanadi) вЂ” uzoq muddatli saqlash uchun
   Supabase sozlangani yaxshi.
   ========================================================================= */

const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, 'data', 'quizzes');

function ensureDir() {
  fs.mkdirSync(DIR, { recursive: true });
}

// Havolalar o'qiladigan bo'lgani uchun ("7-sinf-informatika-...") chiziqcha
// ham ruxsat etiladi. Nuqta va "/" tashlab yuboriladi — fayl nomi xavfsiz bo'lsin.
function fileFor(slug) {
  const safe = String(slug || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 90);
  if (!safe) throw new Error('bad_slug');
  return path.join(DIR, safe + '.json');
}

function insert(row) {
  ensureDir();
  const out = Object.assign({ created_at: new Date().toISOString() }, row);
  fs.writeFileSync(fileFor(out.slug), JSON.stringify(out, null, 2), 'utf8');
  return out;
}

function getBySlug(slug) {
  let raw;
  try {
    raw = fs.readFileSync(fileFor(slug), 'utf8');
  } catch (e) {
    return null;
  }
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function list(filter) {
  let names;
  try {
    names = fs.readdirSync(DIR).filter((n) => n.endsWith('.json'));
  } catch (e) {
    return [];
  }
  const rows = [];
  names.forEach((n) => {
    const r = getBySlug(n.replace(/\.json$/, ''));
    if (!r) return;
    if (filter && Number.isFinite(filter.grade) && r.grade !== filter.grade) return;
    if (filter && filter.subject && String(r.subject || '').toLowerCase() !== String(filter.subject).toLowerCase()) return;
    rows.push({
      slug: r.slug,
      mode: r.mode,
      title: r.title,
      grade: r.grade,
      subject: r.subject,
      topic: r.topic,
      book_title: r.book_title,
      book_file: r.book_file,
      page_from: r.page_from,
      page_to: r.page_to,
      source: r.source,
      teacher_email: r.teacher_email,
      created_at: r.created_at
    });
  });
  rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return rows.slice(0, 100);
}

/* Saqlangan testni tahrirlash: faqat berilgan maydonlar almashtiriladi.
   `slug` va `created_at` o'zgartirilmaydi — havola va sana o'z joyida qoladi. */
function update(slug, patch) {
  const row = getBySlug(slug);
  if (!row) throw new Error('not_found');
  const out = Object.assign({}, row, patch || {});
  out.slug = row.slug;
  out.created_at = row.created_at;
  out.updated_at = new Date().toISOString();
  fs.writeFileSync(fileFor(out.slug), JSON.stringify(out, null, 2), 'utf8');
  return out;
}

function remove(slug) {
  const file = fileFor(slug);
  try {
    fs.unlinkSync(file);
    return true;
  } catch (e) {
    if (e && e.code === 'ENOENT') return false;
    throw e;
  }
}

// Tashqi API bir xil kitob bet/mavzudan qayta so'rov yuborsa — yangi
// nusxa saqlamasdan avvalgisini topib qaytarish uchun (qarang quizzes.js
// findExisting).
function find(predicate) {
  let names;
  try {
    names = fs.readdirSync(DIR).filter((n) => n.endsWith('.json'));
  } catch (e) {
    return null;
  }
  for (const n of names) {
    const r = getBySlug(n.replace(/\.json$/, ''));
    if (r && predicate(r)) return r;
  }
  return null;
}

module.exports = { insert, getBySlug, list, update, remove, find };

