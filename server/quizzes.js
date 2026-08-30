'use strict';
/* =========================================================================
   Testlarni doimiy saqlash va havola orqali ulashish (Supabase REST API).
   ========================================================================= */

const crypto = require('crypto');
const config = require('./config');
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

async function saveQuiz(data) {
  if (!config.supabase.enabled) throw new Error('supabase_not_configured');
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
    // Yoki eski (demo) statik mavzu, yoki yangi kitobdan/matn AI banki —
    // ikkalasi ham topic_id/topic/book_title orqali faqat ma'lumot uchun saqlanadi.
    if (data.topicId) {
      if (!QB.TOPICS[data.topicId]) throw new Error('bad_topic');
      row.topic_id = data.topicId;
      row.slot_template = QB.normalizeTemplate(data.topicId, data.slotTemplate);
    } else {
      row.topic_id = null;
      row.slot_template = QB.normalizeTemplateForBank(null, null); // standart SLOT_TEMPLATE
      if (Array.isArray(data.slotTemplate) && data.slotTemplate.length) {
        const ok = data.slotTemplate.map(String).filter((t) => QB.TYPES_WITH_BANK.indexOf(t) >= 0);
        if (ok.length) row.slot_template = ok.slice(0, 20);
      }
    }
    row.questions = null;
  } else {
    const questions = (Array.isArray(data.questions) ? data.questions : [])
      .map(QT.normalize)
      .filter(QT.isComplete)
      .slice(0, 60);
    if (!questions.length) throw new Error('no_questions');
    row.questions = questions;
  }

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
  if (!config.supabase.enabled) throw new Error('supabase_not_configured');
  const safe = String(slug || '').replace(/[^a-z0-9]/g, '');
  if (!safe) throw new Error('bad_slug');

  const r = await fetch(restUrl(TABLE) + '?slug=eq.' + safe + '&select=*&limit=1', { headers: headers() });
  if (!r.ok) throw new Error('supabase_read_failed_' + r.status);
  const rows = await r.json();
  return rows[0] || null;
}

async function listQuizzes(filter) {
  if (!config.supabase.enabled) throw new Error('supabase_not_configured');
  const params = ['select=id,slug,title,grade,subject,topic,book_title,teacher_email,created_at', 'order=created_at.desc', 'limit=100'];
  if (filter && Number.isFinite(filter.grade)) params.push('grade=eq.' + filter.grade);
  if (filter && filter.subject) params.push('subject=eq.' + encodeURIComponent(filter.subject));

  const r = await fetch(restUrl(TABLE) + '?' + params.join('&'), { headers: headers() });
  if (!r.ok) throw new Error('supabase_list_failed_' + r.status);
  return r.json();
}

module.exports = { saveQuiz, getBySlug, listQuizzes };
