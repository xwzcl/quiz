'use strict';
/* =========================================================================
   Testlarni doimiy saqlash va havola orqali ulashish.

   Saqlash joyi:
     вЂў Supabase sozlangan bo'lsa (SUPABASE_URL + kalit) вЂ” Supabase REST API;
     вЂў sozlanmagan bo'lsa вЂ” serverning o'z diski (server/localdb.js).
   Ikkalasida ham qatorlar bir xil ko'rinishda bo'ladi, shuning uchun
   qolgan kod qayerda saqlanganini bilishi shart emas.

   Individual (har o'quvchiga har xil savol) rejimida AI generatsiya qilgan
   savollar banki ham saqlanadi: `questions` ustunida { bank: {...} } shaklida.
   Shu sababli havola bo'yicha ochilgan test AI'ni qaytadan chaqirmaydi вЂ”
   aynan saqlangan savollar bilan boshlanadi.
   ========================================================================= */

const crypto = require('crypto');
const config = require('./config');
const local = require('./localdb');
const QT = require('../js/qtypes');
const QB = require('../js/qbank');

const TABLE = 'saved_quizzes';

function headers(extra) {
  return Object.assign(
    {
      apikey: config.supabase.serviceKey,
      Authorization: 'Bearer ' + config.supabase.serviceKey,
      'Content-Type': 'application/json'
    },
    extra || {}
  );
}

function restUrl(path) {
  return config.supabase.url + '/rest/v1/' + path;
}

function newSlug() {
  return crypto.randomBytes(5).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
}

/* Bankni tozalash: faqat mavjud turlar, faqat to'liq savollar.
   Kelgan ma'lumot brauzerdan bo'lishi mumkin вЂ” shuning uchun ishonmaymiz. */
function sanitizeBank(bank) {
  if (!bank || typeof bank !== 'object') return null;
  const out = {};
  let total = 0;
  QB.TYPES_WITH_BANK.forEach((type) => {
    const pool = Array.isArray(bank[type]) ? bank[type] : [];
    const clean = pool
      .slice(0, 40)
      .map((raw) => QT.normalize(Object.assign({}, raw, { type: type })))
      .filter(QT.isComplete);
    if (clean.length) {
      out[type] = clean;
      total += clean.length;
    }
  });
  return total ? out : null;
}

// Saqlangan qatordan bankni ajratib olish (individual rejim uchun).
function bankOf(row) {
  if (!row || !row.questions || Array.isArray(row.questions)) return null;
  return sanitizeBank(row.questions.bank);
}

async function saveQuiz(data) {
  const individual = data.mode === 'individual';

  const row = {
    slug: newSlug(),
    mode: individual ? 'individual' : 'fixed',
    title: String(data.title || '').slice(0, 80) || 'Quiz',
    grade: Number.isFinite(data.grade) ? data.grade : null,
    subject: data.subject ? String(data.subject).slice(0, 60) : null,
    topic: data.topic ? String(data.topic).slice(0, 200) : null,
    book_title: data.bookTitle ? String(data.bookTitle).slice(0, 200) : null,
    teacher_email: data.teacherEmail ? String(data.teacherEmail).slice(0, 160) : null
  };

  if (individual) {
    // Yoki eski (demo) statik mavzu, yoki kitobdan/matndan AI banki.
    if (data.topicId) {
      if (!QB.TOPICS[data.topicId]) throw new Error('bad_topic');
      row.topic_id = data.topicId;
      row.slot_template = QB.normalizeTemplate(data.topicId, data.slotTemplate);
      row.questions = null;
    } else {
      row.topic_id = null;
      // AI generatsiya qilgan bank вЂ” havola qayta ishlatilsin uchun saqlanadi.
      const bank = sanitizeBank(data.bank);
      if (!bank) throw new Error('no_questions');
      row.slot_template = QB.normalizeTemplateForBank(bank, data.slotTemplate);
      row.questions = { bank: bank };
    }
  } else {
    const questions = (Array.isArray(data.questions) ? data.questions : [])
      .map(QT.normalize)
      .filter(QT.isComplete)
      .slice(0, 60);
    if (!questions.length) throw new Error('no_questions');
    row.questions = questions;
  }

  if (!config.supabase.enabled) return local.insert(row);

  const r = await fetch(restUrl(TABLE), {
    method: 'POST',
    headers: headers({ Prefer: 'return=representation' }),
    body: JSON.stringify(row)
  });
  if (!r.ok) throw new Error('supabase_insert_failed_' + r.status);
  const out = await r.json();
  return out[0];
}

async function getBySlug(slug) {
  const safe = String(slug || '').replace(/[^a-z0-9]/g, '');
  if (!safe) throw new Error('bad_slug');

  if (!config.supabase.enabled) return local.getBySlug(safe);

  const r = await fetch(restUrl(TABLE) + '?slug=eq.' + safe + '&select=*&limit=1', { headers: headers() });
  if (!r.ok) throw new Error('supabase_read_failed_' + r.status);
  const rows = await r.json();
  return rows[0] || null;
}

async function listQuizzes(filter) {
  if (!config.supabase.enabled) return local.list(filter);

  const params = ['select=id,slug,title,grade,subject,topic,book_title,teacher_email,created_at', 'order=created_at.desc', 'limit=100'];
  if (filter && Number.isFinite(filter.grade)) params.push('grade=eq.' + filter.grade);
  if (filter && filter.subject) params.push('subject=eq.' + encodeURIComponent(filter.subject));

  const r = await fetch(restUrl(TABLE) + '?' + params.join('&'), { headers: headers() });
  if (!r.ok) throw new Error('supabase_list_failed_' + r.status);
  return r.json();
}

async function removeQuiz(slug) {
  const safe = String(slug || '').replace(/[^a-z0-9]/g, '');
  if (!safe) throw new Error('bad_slug');
  if (!config.supabase.enabled) return local.remove(safe);
  const r = await fetch(restUrl(TABLE) + '?slug=eq.' + safe, { method: 'DELETE', headers: headers({ Prefer: 'return=minimal' }) });
  if (!r.ok) throw new Error('supabase_delete_failed_' + r.status);
  return true;
}

module.exports = { saveQuiz, getBySlug, listQuizzes, removeQuiz, sanitizeBank, bankOf };

