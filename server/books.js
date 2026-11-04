'use strict';
/* =========================================================================
   navoiy-ai kitoblar banki bilan integratsiya.
   Faqat o'qish: mundarijani (TOC) va tanlangan mavzu matnini olib keladi,
   xotirada keshlab turadi. navoiy-ai kodiga hech qanday yozuv qilinmaydi.
   ========================================================================= */

const config = require('./config');

// Ilgari TOC/yillik reja/to'garak navoiy-ai.uz API'sidan (tashqi sayt,
// biz boshqarmaymiz) olinardi. Kitob sahifalari matni (getBookPages) allaqachon
// to'g'ridan-to'g'ri shu GitHub repodagi JSON'lardan o'qilardi — endi TOC/
// yillik reja/to'garak ham xuddi shu manbadan, bevosita GitHub'dan o'qiladi,
// navoiy-ai.uz saytiga umuman bog'liqlik qolmaydi.
const RAW_BASE = 'https://raw.githubusercontent.com/xwzcl/Navoiy-ai/main/books/';
const TOC_URL = RAW_BASE + 'toc.json';
const YILLIK_URL = RAW_BASE + 'yillik_reja.json';
const TOGARAK_URL = RAW_BASE + 'togarak.json';
const NAVOIY_TOGARAK_URL = 'https://navoiy-ai.uz/api/togarak';

const TOC_TTL = 60 * 60e3; // 1 soat
const BOOK_TTL = 24 * 60 * 60e3; // 1 kun (kitob matni deyarli o'zgarmaydi)
const MAX_TOPIC_TEXT = 12000; // AI promptga uzatiladigan matn chegarasi

let tocRawCache = null; // { at, data } — repo'dagi xom (fayl nomi -> kitob) shakl
let yillikCache = null; // { at, data }
let togarakCache = null; // { at, data }
const bookCache = new Map(); // file -> { at, data }

function fetchJson(url, headers) {
  return fetch(url, { headers: Object.assign({ accept: 'application/json' }, headers || {}) }).then((r) => {
    if (!r.ok) throw new Error('http_' + r.status);
    return r.json();
  });
}

// navoiy-ai repo shaxsiy (private) bo'lishi mumkin — token bo'lmasa GitHub
// 404 qaytaradi (getBookPages'da ham xuddi shu holat).
function githubHeaders() {
  return config.github.token ? { Authorization: 'Bearer ' + config.github.token } : {};
}

// Repo'dagi toc.json FAYL NOMI bo'yicha kalitlangan ({"9-sinf...json": {grade,
// subject, title, chapters}}) — mijoz (js/editor.js) esa fan->sinf->kitoblar
// ro'yxati shaklini kutadi (ilgari navoiy-ai.uz API shu shaklda qaytargan).
// Shu yerda xuddi shu qayta guruhlashni qilamiz, "file" maydonini ham
// qo'shib (repo'dagi xom obyektda fayl nomi kalit sifatida turadi, ichida
// alohida maydon sifatida yo'q).
function groupToc(raw) {
  const bySubject = {};
  Object.keys(raw || {}).forEach((file) => {
    const book = raw[file];
    if (!book || !book.subject || book.grade == null) return;
    const subj = book.subject;
    const grade = String(book.grade);
    if (!bySubject[subj]) bySubject[subj] = {};
    if (!bySubject[subj][grade]) bySubject[subj][grade] = [];
    bySubject[subj][grade].push(Object.assign({}, book, { file: file }));
  });
  // Ba'zi kitoblar ikkita sinfni birga qamrab oladi (masalan "10-11-sinf
  // Informatika") — lekin faylning "grade" maydoni faqat bittasi (10) deb
  // yozilgan, shuning uchun 11-sinf tanlaganda bu kitob topilmay qolardi.
  // Fayl nomi/sarlavhasida "10-11" bo'lsa — shu kitobni ikkala sinf
  // ro'yxatiga ham (nusxa sifatida) qo'shamiz.
  Object.keys(bySubject).forEach((subj) => {
    const grades = bySubject[subj];
    Object.keys(grades).forEach((g) => {
      grades[g].forEach((book) => {
        const m = /(\d+)-(\d+)/.exec(book.file || book.title || '');
        if (!m) return;
        [m[1], m[2]].forEach((og) => {
          if (og === g) return;
          if (!grades[og]) grades[og] = [];
          if (!grades[og].some((b) => b.file === book.file)) grades[og].push(book);
        });
      });
    });
  });
  return bySubject;
}

// GitHub — biz boshqarmaydigan tashqi xizmat, vaqti-vaqti bilan
// o'zi ham uzilib qolishi mumkin. Kesh muddati o'tgan bo'lsa ham, yangi
// so'rov xato bersa ESKI (stale) ma'lumot bilan davom etamiz — mundarija
// deyarli o'zgarmaydi, shuning uchun bir soat eskirgan ro'yxat ko'rsatish
// "Yuklab bo'lmadi" xatosi bilan foydalanuvchini to'sib qo'yishdan yaxshiroq.
async function getRawToc() {
  if (tocRawCache && Date.now() - tocRawCache.at < TOC_TTL) return tocRawCache.data;
  try {
    const data = await fetchJson(TOC_URL, githubHeaders());
    tocRawCache = { at: Date.now(), data: data };
    return data;
  } catch (e) {
    if (tocRawCache) return tocRawCache.data;
    throw e;
  }
}

async function getToc() {
  return groupToc(await getRawToc());
}

// Repo'dagi yillik_reja.json faqat fan->sinf->bo'lim/dars ro'yxatini beradi,
// HAR BIR SINF qaysi kitobga tegishli ekanini (`book_title`) bermaydi —
// mijoz (findBookFileByTitle) esa shu maydonga tayanadi. Shuning uchun
// kitob nomini TOC'dan (yuqoridagi groupToc) shu fan+sinf uchun mos kitob
// sarlavhasidan olib to'ldiramiz.
function attachBookTitles(raw, toc) {
  const out = {};
  Object.keys(raw || {}).forEach((subj) => {
    out[subj] = {};
    Object.keys(raw[subj]).forEach((grade) => {
      const books = (toc[subj] && toc[subj][grade]) || [];
      out[subj][grade] = { book_title: books[0] ? books[0].title : '', sections: raw[subj][grade] };
    });
  });
  return out;
}

// "📅 Yillik reja" paneli uchun: fan -> sinf -> chorak/yarim yillik bo'lim ->
// darslar ro'yxati (har bir darsda betlar oralig'i bor — shundan foydalanib
// bir nechta bandga tegishli bo'lsa ham to'g'ri matn olinadi).
async function getYillikReja() {
  if (yillikCache && Date.now() - yillikCache.at < TOC_TTL) return yillikCache.data;
  try {
    const [raw, toc] = await Promise.all([fetchJson(YILLIK_URL, githubHeaders()), getToc()]);
    const data = attachBookTitles(raw, toc);
    yillikCache = { at: Date.now(), data: data };
    return data;
  } catch (e) {
    if (yillikCache) return yillikCache.data;
    throw e;
  }
}

// "🚀 To'garak" paneli uchun: fan -> to'garak guruhi (masalan "5-7" ->
// {name, grades, hours, sections}) darslar ro'yxatini qaytaradi. Yillik
// rejadan farqi: har bir dars o'zining ANIQ kitob nomini (book_title) olib
// yuradi (guruh bir nechta sinf kitobidan mavzu tanlashi mumkin bo'lgani
// uchun), ba'zi guruhlarda (masalan "AI & Automation") kitob umuman yo'q —
// bunday darslar AI o'z bilimidan (mavzu rejimida) test tuzadi.
async function getTogarak() {
  if (togarakCache && Date.now() - togarakCache.at < TOC_TTL) return togarakCache.data;
  try {
    const raw = await fetchJson(NAVOIY_TOGARAK_URL).catch(() => null);
    const data = (raw && raw.subjects) || raw || (await fetchJson(TOGARAK_URL, githubHeaders()));
    togarakCache = { at: Date.now(), data: data };
    return data;
  } catch (e) {
    if (togarakCache) return togarakCache.data;
    throw e;
  }
}

function normPhrase(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[ʻʼ‘’`´']/g, "'")
    .replace(/[^\p{L}\p{N}'\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function findBookInToc(toc, file) {
  for (const subj of Object.keys(toc)) {
    for (const grade of Object.keys(toc[subj])) {
      const found = (toc[subj][grade] || []).find((b) => b.file === file);
      if (found) return found;
    }
  }
  return null;
}

// Kitobning barcha bob/band (subtopic) sarlavhalarini bet raqami bo'yicha
// tekis (bitta) ro'yxatga tekislaydi — TOC eng MAYDA (aniq) bo'linish shu.
function flattenSubtopics(book) {
  const list = [];
  (book.chapters || []).forEach((ch) => {
    const subs = ch.subtopics && ch.subtopics.length ? ch.subtopics : [ch];
    subs.forEach((st) => {
      if (st && st.page != null) list.push({ title: st.title, page: st.page });
    });
  });
  list.sort((a, b) => a.page - b.page);
  return list;
}

// Yillik reja/to'garakdagi dars nomi (masalan "Shartli dasturlash.
// To'qnashuvlar asosidagi ssenariy") ko'pincha bir nechta TOC bandini
// (bitta betda bir nechtasi boshlanishi ham mumkin) qamrab oladigan
// KENGROQ bo'lakka ishora qiladi — shu bet oralig'ida boshqa (qo'shni)
// mavzu ham bo'lishi mumkin (masalan bitta sahifada "To'qnashuvlar"
// tugab, "Ma'lumot kiritish" boshlanadi). AI'ga esa faqat AYNAN shu dars
// tegishli qism kerak. TOC'dagi bandlar YILLIK REJADAGI darslardan ANIQROQ
// (kichikroq) bo'laklarga bo'lingani uchun — agar dars nomi ichida bironta
// TOC bandi (masalan "To'qnashuvlar") so'zma-so'z uchrasa, o'sha bandning
// O'ZINING (undan keyingi bandgacha bo'lgan) tor bet oralig'ini qaytaramiz —
// bu chaqiruvchi (masalan tashqi API) yuborgan kengroq oraliqdan ANIQROQ.
async function findTopicPageRange(file, titleHint) {
  const hint = normPhrase(titleHint);
  if (!hint) return null;
  const toc = await getToc();
  const book = findBookInToc(toc, file);
  if (!book) return null;
  const subs = flattenSubtopics(book);
  let best = null;
  subs.forEach((st, i) => {
    const t = normPhrase(st.title);
    if (!t || t.length < 3 || hint.indexOf(t) < 0) return;
    if (!best || t.length > best.t.length) best = { i: i, t: t, page: st.page };
  });
  if (!best) return null;
  const next = subs[best.i + 1];
  return { from: best.page, to: next ? next.page : null };
}

// Tashqi API uchun: chaqiruvchi (Navoiy) faqat SINF+FAN+MAVZU nomini
// yuborsa — xuddi saytda o'qituvchi "Yillik reja"dan qo'lda tanlaganidek,
// server o'zi kitob faylini, dars bet oralig'ini (va TOC orqali tor,
// aniqlashtirilgan oralig'ini) topadi. Bu chaqiruvchi tomonida bookFile/
// pageFrom/pageTo hisoblashda xato qilish ehtimolini butunlay yo'q qiladi —
// natija saytdan qo'lda tuzilgan test bilan bir xil aniqlikda bo'ladi.
// Obyektdan kalitni katta-kichik harfga qaramay topadi — chaqiruvchi
// (Navoiy) "Informatika" (bosh harf katta) yuborishi mumkin, repo'dagi
// JSON'larda esa fan nomlari doim kichik harf ("informatika"). Aynan shu
// farq "lesson_not_found" xatosining eng ehtimoliy sababi edi.
function getCI(obj, key) {
  if (!obj) return undefined;
  if (Object.prototype.hasOwnProperty.call(obj, key)) return obj[key];
  const target = String(key || '').toLowerCase();
  const realKey = Object.keys(obj).find((k) => k.toLowerCase() === target);
  return realKey != null ? obj[realKey] : undefined;
}

async function resolveYillikLesson(subject, grade, topicHint) {
  const hint = normPhrase(topicHint);
  if (!hint) return null;
  const [reja, toc] = await Promise.all([getYillikReja(), getToc()]);
  const gradeKey = String(grade);
  const rejaSubj = getCI(reja, subject);
  const entry = rejaSubj && rejaSubj[gradeKey];
  if (!entry) return null;
  const bookTitle = entry.book_title || '';
  const gradesForSubject = getCI(toc, subject) || {};
  let file = null;
  for (const g of Object.keys(gradesForSubject)) {
    const found = (gradesForSubject[g] || []).find((b) => b.title === bookTitle);
    if (found) {
      file = found.file;
      break;
    }
  }
  if (!file && gradesForSubject[gradeKey] && gradesForSubject[gradeKey][0]) file = gradesForSubject[gradeKey][0].file;
  if (!file) return null;

  const list = [];
  (entry.sections || []).forEach((sec) => {
    (sec.lessons || []).forEach((lesson) => list.push(lesson));
  });
  let idx = list.findIndex((l) => normPhrase(l.topic) === hint);
  if (idx < 0) {
    idx = list.findIndex((l) => {
      if (l.assessment) return false;
      const t = normPhrase(l.topic);
      return t && (t.indexOf(hint) >= 0 || hint.indexOf(t) >= 0);
    });
  }
  if (idx < 0) return null;
  const lesson = list[idx];
  const pages = Array.isArray(lesson.pages) ? lesson.pages : [];
  if (!pages.length) return null;
  const from = pages[0];
  let to = pages.length > 1 ? pages[pages.length - 1] + 1 : null;
  if (to == null) {
    for (let k = idx + 1; k < list.length; k++) {
      const p = list[k].pages;
      if (Array.isArray(p) && p.length) {
        to = p[0];
        break;
      }
    }
  }

  // TOC'dagi mos (tor) bo'lim topilsa — shuni ishlatamiz, LEKIN yillik
  // rejaning o'zi ko'rsatgan bet oralig'idan TORROQ bo'lib qolmasligi kerak
  // (TOC ba'zan darsning bir qismini "yutib" yuborishi mumkin — natijada
  // matn kamayib, savollar sifati/soniga zarar keladi). Shuning uchun har
  // ikkala chegara ham KENGROGI bo'yicha birlashtiriladi (union).
  const refined = await findTopicPageRange(file, lesson.topic);
  if (refined) {
    const mergedFrom = Math.min(from, refined.from);
    const mergedTo = to == null ? refined.to : refined.to == null ? to : Math.max(to, refined.to);
    return { bookFile: file, bookTitle: bookTitle, from: mergedFrom, to: mergedTo, lessonTopic: lesson.topic };
  }
  return { bookFile: file, bookTitle: bookTitle, from: from, to: to, lessonTopic: lesson.topic };
}

async function getBookPages(file) {
  const safe = String(file || '').replace(/[^a-zA-Z0-9_.-]/g, '');
  if (!safe || !safe.endsWith('.json')) throw new Error('bad_file');
  const cached = bookCache.get(safe);
  if (cached && Date.now() - cached.at < BOOK_TTL) return cached.data;
  const data = await fetchJson(RAW_BASE + safe, githubHeaders());
  bookCache.set(safe, { at: Date.now(), data: data });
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

module.exports = {
  getToc,
  getTopicText,
  stripPractice,
  getYillikReja,
  searchInBook,
  getTogarak,
  findTopicPageRange,
  resolveYillikLesson
};
