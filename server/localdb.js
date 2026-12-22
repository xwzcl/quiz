'use strict';
/* =========================================================================
   Testlarni loyiha ildizidagi `data/quizzes/<slug>.json` ga saqlash va
   orqa fonda GitHub repozitoriyasiga doimiy sinxronlash.
   Supabase o'chib qolsa ham barcha testlar yo'qolmaydi va sayt ishlayveradi.
   ========================================================================= */

const fs = require('fs');
const path = require('path');
const githubSync = require('./githubSync');

const DIR = path.join(__dirname, '..', 'data', 'quizzes');

function ensureDir() {
  fs.mkdirSync(DIR, { recursive: true });
}

// Havolalar o'qiladigan bo'lgani uchun ("7-sinf-informatika-...") chiziqcha
// ham ruxsat etiladi. Nuqta va "/" tashlab yuboriladi — fayl nomi xavfsiz bo'lsin.
function safeName(slug) {
  const safe = String(slug || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 90);
  if (!safe) throw new Error('bad_slug');
  return safe;
}

function fileFor(slug) {
  return path.join(DIR, safeName(slug) + '.json');
}

function repoPathFor(slug) {
  return 'data/quizzes/' + safeName(slug) + '.json';
}

function insert(row, opts) {
  ensureDir();
  const out = Object.assign({ created_at: new Date().toISOString() }, row);
  const jsonStr = JSON.stringify(out, null, 2);
  fs.writeFileSync(fileFor(out.slug), jsonStr, 'utf8');
  if (!opts || opts.syncGithub !== false) {
    githubSync.putFile(repoPathFor(out.slug), jsonStr, 'feat(quiz): save ' + safeName(out.slug));
  }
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
  return rows.slice(0, 500);
}

/* Saqlangan testni tahrirlash: faqat berilgan maydonlar almashtiriladi.
   `slug` va `created_at` o'zgartirilmaydi — havola va sana o'z joyida qoladi. */
function update(slug, patch, opts) {
  const row = getBySlug(slug);
  if (!row) throw new Error('not_found');
  const out = Object.assign({}, row, patch || {});
  out.slug = row.slug;
  out.created_at = row.created_at;
  out.updated_at = new Date().toISOString();
  const jsonStr = JSON.stringify(out, null, 2);
  fs.writeFileSync(fileFor(out.slug), jsonStr, 'utf8');
  if (!opts || opts.syncGithub !== false) {
    githubSync.putFile(repoPathFor(out.slug), jsonStr, 'chore(quiz): update ' + safeName(out.slug));
  }
  return out;
}

function remove(slug, opts) {
  const file = fileFor(slug);
  let existed = false;
  try {
    fs.unlinkSync(file);
    existed = true;
  } catch (e) {
    if (!e || e.code !== 'ENOENT') throw e;
  }
  if (!opts || opts.syncGithub !== false) {
    githubSync.deleteFile(repoPathFor(slug), 'chore(quiz): delete ' + safeName(slug));
  }
  return existed;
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
