'use strict';
/* =========================================================================
   navoiy-ai kitoblar banki bilan integratsiya.
   Faqat o'qish: mundarijani (TOC) va tanlangan mavzu matnini olib keladi,
   xotirada keshlab turadi. navoiy-ai kodiga hech qanday yozuv qilinmaydi.
   ========================================================================= */

const fs = require('fs');
const path = require('path');

// Ilgari TOC/yillik reja/to'garak/kitob matnlari navoiy-ai.uz API'sidan
// yoki GitHub'dan (token bilan, tarmoq orqali) olinardi. Endi hammasi shu
// loyihaning o'zida, `books-data/` papkasida turadi (xwzcl/Navoiy-ai
// repo'sidagi JSON'lardan ko'chirilgan) — tashqi tarmoq/tokenga umuman
// bog'liqlik yo'q, o'qish tezroq va ishonchliroq.
const DATA_DIR = path.join(__dirname, 'books-data');
const MAX_TOPIC_TEXT = 12000; // AI promptga uzatiladigan matn chegarasi

let tocCache = null; // data
let yillikCache = null; // data
let togarakCache = null; // data
const bookCache = new Map(); // file -> data

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
}

async function getToc() {
  if (!tocCache) tocCache = readJson('toc.json');
  return tocCache;
}

// "📅 Yillik reja" paneli uchun: fan -> sinf -> chorak/yarim yillik bo'lim ->
// darslar ro'yxati (har bir darsda betlar oralig'i bor — shundan foydalanib
// bir nechta bandga tegishli bo'lsa ham to'g'ri matn olinadi).
async function getYillikReja() {
  if (!yillikCache) yillikCache = readJson('yillik_reja.json');
  return yillikCache;
}

// "🚀 To'garak" paneli uchun: fan -> to'garak guruhi (masalan "5-7" ->
// {name, grades, hours, sections}) darslar ro'yxatini qaytaradi. Yillik
// rejadan farqi: har bir dars o'zining ANIQ kitob nomini (book_title) olib
// yuradi (guruh bir nechta sinf kitobidan mavzu tanlashi mumkin bo'lgani
// uchun), ba'zi guruhlarda (masalan "AI & Automation") kitob umuman yo'q —
// bunday darslar AI o'z bilimidan (mavzu rejimida) test tuzadi.
async function getTogarak() {
  if (!togarakCache) togarakCache = readJson('togarak.json');
  return togarakCache;
}

async function getBookPages(file) {
  const safe = String(file || '').replace(/[^a-zA-Z0-9_.-]/g, '');
  if (!safe || !safe.endsWith('.json')) throw new Error('bad_file');
  const cached = bookCache.get(safe);
  if (cached) return cached;
  const data = readJson(safe);
  bookCache.set(safe, data);
  return data;
}

function normWords(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-zа-яёʻʼ'\s]/gi, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4);
}

// So'zlarning kitob bo'ylab "hujjat chastotasi" (necha betda uchraydi) —
// TF-IDF uslubidagi qidiruv uchun kerak. Betlar orasida keng tarqalgan
// so'zlar (masalan "funksiya" elektron jadval bobida ham, dasturlash
// bobida ham uchraydi) past og'irlik oladi, kamdan-kam uchraydigan
// (mavzuga xosroq) so'zlar esa yuqori og'irlik oladi — aks holda oddiy
// so'z-sanash keng tarqalgan so'zlarga ko'p uchraydigan (lekin aslida
// aloqasiz) betni "eng mos" deb ko'rsatib yuborardi.
const dfCache = new Map(); // file -> { df: Map, n }
function docFreq(file, book) {
  const cached = dfCache.get(file);
  if (cached) return cached;
  const pages = Array.isArray(book.pages) ? book.pages : [];
  const df = new Map();
  pages.forEach((p) => {
    new Set(normWords(p.text || '')).forEach((w) => df.set(w, (df.get(w) || 0) + 1));
  });
  const out = { df: df, n: pages.length };
  dfCache.set(file, out);
  return out;
}
function idf(df, n, w) {
  return Math.log((n + 1) / ((df.get(w) || 0) + 1)) + 1;
}

// Yillik rejada bet ko'rsatilmagan dars uchun: kitobning HAQIQIY sahifa
// matnidan mavzu nomiga eng yaqin sahifani qidiradi (navoiy-ai.uz'ning
// o'zi ham betsiz mavzular uchun shunday matn-qidiruviga tayanadi — TOC
// sarlavhalari orqali moslashtirish yetarlicha aniq emas, chunki masalan
// "JavaScript" degan bitta band ostida "operator", "massiv", "sikl",
// "funksiya" kabi bir nechta dars mavzusi yashiringan bo'lishi mumkin).
// `minPage`/`maxPage` — qidiruv shu oraliqqa cheklanadi (odatda darsning
// oldingi/keyingi ma'lum bet qo'shnisiga yaqin) — aks holda uzoqdagi
// (lekin ko'p marta uchragan) so'zga tushib, aloqasiz betni topib qo'yishi
// mumkin edi.
async function searchInBook(file, query, minPage, maxPage) {
  const words = normWords(query);
  if (!words.length) return null;
  const book = await getBookPages(file);
  const { df, n } = docFreq(file, book);
  const lo = Number.isFinite(minPage) ? minPage : -Infinity;
  const hi = Number.isFinite(maxPage) ? maxPage : Infinity;
  const pages = (Array.isArray(book.pages) ? book.pages : []).filter((p) => p.page >= lo && p.page <= hi);
  let best = null;
  let bestScore = 0;
  pages.forEach((p) => {
    const text = String(p.text || '').toLowerCase();
    let score = 0;
    words.forEach((w) => {
      let idx = 0;
      let count = 0;
      while ((idx = text.indexOf(w, idx)) >= 0) {
        count++;
        idx += w.length;
      }
      if (count) score += count * idf(df, n, w);
    });
    if (score > bestScore) {
      bestScore = score;
      best = p.page;
    }
  });
  if (!best || bestScore < 4) return null;
  return { page: best, score: Math.round(bestScore * 10) / 10 };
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

module.exports = { getToc, getTopicText, stripPractice, getYillikReja, searchInBook, getTogarak };
