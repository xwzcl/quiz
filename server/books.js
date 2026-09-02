'use strict';
/* =========================================================================
   navoiy-ai kitoblar banki bilan integratsiya.
   Faqat o'qish: mundarijani (TOC) va tanlangan mavzu matnini olib keladi,
   xotirada keshlab turadi. navoiy-ai kodiga hech qanday yozuv qilinmaydi.
   ========================================================================= */

const config = require('./config');

const TOC_URL = 'https://navoiy-ai.uz/api/books/toc';
const YILLIK_URL = 'https://navoiy-ai.uz/api/yillik-reja';
const RAW_BASE = 'https://raw.githubusercontent.com/xwzcl/Navoiy-ai/main/books/';

const TOC_TTL = 60 * 60e3; // 1 soat
const BOOK_TTL = 24 * 60 * 60e3; // 1 kun (kitob matni deyarli o'zgarmaydi)
const MAX_TOPIC_TEXT = 12000; // AI promptga uzatiladigan matn chegarasi

let tocCache = null; // { at, data }
let yillikCache = null; // { at, data }
const bookCache = new Map(); // file -> { at, data }

function fetchJson(url, headers) {
  return fetch(url, { headers: Object.assign({ accept: 'application/json' }, headers || {}) }).then((r) => {
    if (!r.ok) throw new Error('http_' + r.status);
    return r.json();
  });
}

async function getToc() {
  if (tocCache && Date.now() - tocCache.at < TOC_TTL) return tocCache.data;
  const data = await fetchJson(TOC_URL);
  tocCache = { at: Date.now(), data: data };
  return data;
}

// "📅 Yillik reja" paneli uchun: fan -> sinf -> chorak/yarim yillik bo'lim ->
// darslar ro'yxati (har bir darsda betlar oralig'i bor — shundan foydalanib
// bir nechta bandga tegishli bo'lsa ham to'g'ri matn olinadi).
async function getYillikReja() {
  if (yillikCache && Date.now() - yillikCache.at < TOC_TTL) return yillikCache.data;
  const data = await fetchJson(YILLIK_URL);
  yillikCache = { at: Date.now(), data: data };
  return data;
}

async function getBookPages(file) {
  const safe = String(file || '').replace(/[^a-zA-Z0-9_.-]/g, '');
  if (!safe || !safe.endsWith('.json')) throw new Error('bad_file');
  const cached = bookCache.get(safe);
  if (cached && Date.now() - cached.at < BOOK_TTL) return cached.data;
  // navoiy-ai repo shaxsiy (private) — token bo'lmasa GitHub 404 qaytaradi
  const headers = config.github.token ? { Authorization: 'Bearer ' + config.github.token } : {};
  const data = await fetchJson(RAW_BASE + safe, headers);
  bookCache.set(safe, { at: Date.now(), data: data });
  return data;
}

/* Amaliy/mashq bo'limlari ("2.1-mashg'ulot", "Mashq", "Topshiriq",
   "Amaliy ko'nikma"...) test uchun yaramaydi: ular topshiriq matni, bilim
   emas. Mundarija bandlari bir-biriga tegib turgani uchun nazariy mavzu
   matnining oxiriga shu bo'limlar qo'shilib ketishi mumkin — shuning uchun
   birinchi shunday sarlavhadan keyingi qismni kesib tashlaymiz.
   Ehtiyot shart: agar kesilgandan keyin matnning yarmidan kami qolsa,
   demak sarlavha o'rtada oddiy eslatma sifatida uchragan — hech narsa
   kesilmaydi. */
const PRACTICE_HEADING_RE =
  /^[^\S\n]{0,6}(?:\d+(?:[.,]\d+)*[-.\s]*)?(?:amaliy\s+)?(?:mashg.{0,2}ulot|mashq|topshiriq|amaliy\s+ko.{0,2}nikma|amaliy\s+ish)\b/im;

function stripPractice(text) {
  const m = PRACTICE_HEADING_RE.exec(text);
  if (!m) return text;
  const cut = text.slice(0, m.index).trim();
  if (cut.length < text.length * 0.5) return text;
  return cut;
}

// [fromPage, toPage) oralig'idagi sahifalar matnini birlashtirib qaytaradi.
// MUHIM: mundarijada bir nechta band bitta betda boshlanishi mumkin (masalan
// 5.1-band ham, 5.2-band ham 56-bet). Bunda `to === from` bo'lib, oraliq bo'sh
// chiqardi va foydalanuvchi "Mavzu matnini yuklab bo'lmadi" xabarini ko'rardi.
// Shuning uchun oraliq har doim kamida bitta betni o'z ichiga oladi.
async function getTopicText(file, fromPage, toPage) {
  const book = await getBookPages(file);
  const from = Math.max(1, parseInt(fromPage, 10) || 1);
  const asked = parseInt(toPage, 10);
  const to = Number.isFinite(asked) ? Math.max(asked, from + 1) : Infinity;
  const pages = Array.isArray(book.pages) ? book.pages : [];
  const sorted = pages.slice().sort((a, b) => a.page - b.page);
  let chunks = sorted.filter((p) => p.page >= from && p.page < to).map((p) => String(p.text || ''));
  // Kitobda aynan shu bet raqami bo'lmasa (raqamlash siljigan bo'lsa) —
  // `from` dan keyingi eng yaqin betni olamiz, bo'sh qaytarmaymiz.
  if (!chunks.join('').trim()) {
    const near = sorted.filter((p) => p.page >= from).slice(0, 2);
    chunks = near.map((p) => String(p.text || ''));
  }
  let text = stripPractice(chunks.join('\n\n').trim());
  if (text.length > MAX_TOPIC_TEXT) text = text.slice(0, MAX_TOPIC_TEXT);
  return { title: book.title || file, text: text };
}

module.exports = { getToc, getTopicText, stripPractice, getYillikReja };
