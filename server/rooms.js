'use strict';
/* =========================================================================
   O'yin xonalari вЂ” jonli quiz dvigateli.
   Har savol: 1000 balldan 0 gacha tushadigan hisoblagich.
   Javob belgilangan lahzada ball muzlatiladi; to'g'riligi vaqt tugagach ochiladi.
   ========================================================================= */

const crypto = require('crypto');
const QT = require('../js/qtypes');
const QB = require('../js/qbank');
const ai = require('./ai');
const quizzes = require('./quizzes');
const books = require('./books');
const avatarFiles = require('./avatars');

const MAX_PLAYERS = 100;
const ROOM_TTL = 6 * 3600e3;
const REVEAL_MIN_MS = 600; // hisoblagich 0 ga tushishi ko'rinsin

// O'yin tugab, 1-o'rin e'lon qilingandan keyin barcha ishtirokchiga (host +
// o'quvchilar) bir xil "sovg'a" videosi ko'rsatiladi — har safar tasodifiy
// tanlanadi. "idle"/"talking" (kutish/gapirish holati) bu yerga kirmaydi,
// faqat sovg'a/tabriklash animatsiyalari. navoiy-ai.uz'ning ochiq statik
// papkasidan (server manba kodi shart emas, brauzer to'g'ridan-to'g'ri oladi).
const GIFT_VIDEOS = [
  'https://navoiy-ai.uz/static/videos/boy_gift.webm',
  'https://navoiy-ai.uz/static/videos/girl_gift.webm',
  'https://navoiy-ai.uz/static/videos/book.webm',
  'https://navoiy-ai.uz/static/videos/Poet_gifting_PlayStation_5_console_202609070644.webm',
  'https://navoiy-ai.uz/static/videos/Poet_gifting_house_202609070128.webm',
  'https://navoiy-ai.uz/static/videos/Poet_gifting_new_smartphone_202609070128.webm'
];
function pickGiftVideo() {
  return GIFT_VIDEOS[(Math.random() * GIFT_VIDEOS.length) | 0];
}

/* ============================================================ Guruhli jang
   "Fixed" testning ustiga qo'shiladigan ixtiyoriy rejim: savollar hammaga
   bir xil keladi (Fixed'dagidek), lekin ball GURUH bo'yicha yig'iladi.
   O'quvchi lobbi bosqichida (profil/nik yuborishda) guruhini tanlaydi. */
const TEAM_COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b'];
// Nomlar raqamli (1-guruh, 2-guruh...) — rang esa faqat vizual ajratish
// uchun (chegara/fon), nomga aralashtirilmaydi.
const TEAM_NAMES = ['1-guruh', '2-guruh', '3-guruh', '4-guruh'];

function enableTeams(room, count) {
  const n = Math.max(2, Math.min(4, parseInt(count, 10) || 0));
  if (!n) return;
  room.teamCount = n;
  room.teams = Array.from({ length: n }, (_, i) => ({ id: i + 1, name: TEAM_NAMES[i], color: TEAM_COLORS[i] }));
}

// Har guruhning joriy balli (a'zolarining ball yig'indisi) va shu SAVOLDAGI
// har a'zoning natijasi (kim qo'shdi, kim 0 oldi) вЂ” to'g'ri javobning O'ZI
// bermasdan, faqat kimning necha ball olganini ko'rsatadi (ko'chirishga
// qarshi: hostda javob matni chiqmaydi, faqat natija).
function teamBoard(room) {
  if (!room.teamCount) return null;
  const list = room.teams.map((t) => Object.assign({ score: 0, members: [] }, t));
  const byId = new Map(list.map((t) => [t.id, t]));
  room.players.forEach((p) => {
    if (!isActive(p) || !p.team) return;
    const t = byId.get(p.team);
    if (!t) return;
    t.score += p.score;
    t.members.push({
      pid: p.pid,
      nick: p.nick,
      avatar: p.avatar,
      // `score` — o'yinchining JAMI (to'plangan) balli — yakuniy natijada
      // guruh ustuni yonida "kim qancha ball yeganini" ko'rsatish uchun.
      // `gain` esa faqat SHU savolda qo'shgani — jonli savol ekranida
      // ishlatiladi (qarang js/play.js renderTeamCols).
      score: p.score,
      gain: p.last ? p.last.gain : 0,
      answered: p.last ? p.last.answered : false,
      correct: p.last ? p.last.correct : false
    });
  });
  // Guruhlar soni teng bo'lmasligi mumkin (masalan 1-guruhda 4, 2-guruhda
  // 5 kishi) — shu sabab yig'indi (score) EMAS, O'RTACHA ball (score /
  // a'zolar soni) bo'yicha reyting va ustun balandligi belgilanadi. Aks
  // holda ko'proq odam bo'lgan guruh, hammasi teng yaxshi ishlasa ham,
  // faqat sonining ko'pligi uchun g'olib chiqib qolardi.
  list.forEach((t) => (t.avg = t.members.length ? Math.round(t.score / t.members.length) : 0));
  list.sort((a, b) => b.avg - a.avg || b.score - a.score);
  list.forEach((t, i) => (t.rank = i + 1));
  return list;
}

// --- Avtomatik oqim (host hech narsa bosmaydi) ---
// Hamma javob bergach natijani ko'rsatishdan oldingi kichik pauza:
// o'yinchi o'z ballining muzlaganini ko'rib qolsin.
const ALL_ANSWERED_MS = 900;
// Yozma javob (type) ham hammada tugagan bo'lsa: xatoni tuzatib qayta
// yuborishga ulguradigan qisqa muhlat beriladi, lekin 20 sekund kutilmaydi.
const ALL_ANSWERED_TYPE_MS = 2600;
// Natija ekranida turish vaqti вЂ” keyin keyingi savol o'zi ochiladi.
const AUTO_NEXT_MS = 6000;
// Oxirgi savoldan keyin natija ekrani ochilmaydi: javob va reyting darhol
// YAKUNIY natijada ko'rsatiladi (`finish` ga `lastReveal` bilan o'tadi).
// Vaqt tugagunicha javobni qayta yozish mumkin bo'lgan turlar.
const RETRY_TYPES = { type: true };

const rooms = new Map(); // code -> room

function newCode() {
  let c;
  do {
    c = String(crypto.randomInt(100000, 1000000));
  } while (rooms.has(c));
  return c;
}

function nowMs() {
  return Date.now();
}

function send(sock, msg) {
  try {
    if (sock && sock.readyState === 1) sock.send(JSON.stringify(msg));
  } catch (e) {}
}

/* ------------------------------------------------------------- BSB/CHSB ballari */
const BSB_SCALES = {
  100: [86, 66, 30],
  50: [43, 33, 15],
  40: [35, 27, 13],
  25: [22, 17, 8],
  15: [13, 10, 5],
  10: [9, 7, 3]
};

function parseBsbMax(quizRaw, fallbackTitle) {
  const n = quizRaw && Number(quizRaw.bsbMax);
  if (BSB_SCALES[n]) return n;
  const txt = String((quizRaw && quizRaw.title) || fallbackTitle || '');
  const m = txt.match(/\[?\b(10|15|25|40|50|100)\s*ball\b\]?/i);
  if (m) {
    const val = parseInt(m[1], 10);
    if (BSB_SCALES[val]) return val;
  }
  return 0;
}

function bsbWeight(type) {
  if (type === 'type') return 2;
  if (type === 'match') return 2.5;
  return 1;
}

function calcBsbGrade(score, maxBall) {
  const t = BSB_SCALES[maxBall];
  if (!t) return null;
  if (score >= t[0]) return 5;
  if (score >= t[1]) return 4;
  if (score >= t[2]) return 3;
  return 2;
}

/* ------------------------------------------------------------------ xona */
async function createRoom(session, quizRaw) {
  const q = quizRaw || {};
  let room = null;
  if (q.savedSlug) room = await createRoomFromSaved(session, q);
  else if (q.topicId) room = createIndividualRoom(session, q);
  else if (q.bookTopic) room = await createIndividualRoomFromBook(session, q);
  else if (q.bank) {
    const deck = QB.createDeckFromBank(q.bank, q.slotTemplate);
    if (deck) {
      const aiSrc = q.aiSource || (q.title ? { mode: 'topic', topic: q.title } : null);
      room = registerIndividualRoom(session, deck, q.title, 'Oraliq test', q.savedSlug || null, q.slotTimes, aiSrc, q.lang || 'uz');
      if (q.bookFile) room.bookFile = q.bookFile;
      if (q.pageFrom != null) room.pageFrom = q.pageFrom;
      if (q.pageTo != null) room.pageTo = q.pageTo;
    }
  } else {
    room = createFixedRoom(session, q);
  }
  if (room) {
    const bm = parseBsbMax(q, room.title);
    if (bm) room.bsbMax = bm;
  }
  return room;
}

function baseRoom(session, title, fallbackTitle) {
  return {
    code: newCode(),
    hostSub: session.sub,
    hostName: session.name,
    hostSockets: new Set(),
    title: String(title || '').slice(0, 80) || fallbackTitle,
    players: new Map(),
    phase: 'lobby',
    index: -1,
    qStart: 0,
    qEnd: 0,
    timer: null,
    createdAt: nowMs()
  };
}

function createFixedRoom(session, quizRaw) {
  const questions = (Array.isArray(quizRaw.questions) ? quizRaw.questions : [])
    .map(QT.normalize)
    .filter(QT.isComplete)
    .slice(0, 60);
  if (!questions.length) return null;

  // final (moslashtirish) savoli bo'lsa вЂ” doim oxiriga
  const finals = questions.filter((q) => q.type === 'match');
  const rest = questions.filter((q) => q.type !== 'match');
  const ordered = finals.length ? rest.concat([finals[finals.length - 1]]) : rest;
  if (!ordered.length) return null;

  const room = baseRoom(session, quizRaw.title, 'Quiz');
  room.mode = 'fixed';
  room.questions = ordered;
  rooms.set(room.code, room);
  return room;
}

// Individual xona: bir xil slot tartibi, har o'quvchiga boshqa savol.
function registerIndividualRoom(session, deck, title, fallbackTitle, savedSlug, slotTimes, aiSource, aiLang) {
  const room = baseRoom(session, title, fallbackTitle || 'Individual test');
  room.mode = 'individual';
  room.deck = deck;
  room.slotTemplate = deck.template;
  room.slotTimes = normalizeSlotTimes(slotTimes, deck.template.length);
  room.hostSample = null;
  room.variantSeq = 0;
  room.savedSlug = savedSlug || null;
  // AI'dan generatsiya qilingan bo'lsa (mavzu-bank emas) — manba shu yerda
  // saqlanadi, lobbi bosqichida "Yana savol qo'shish" tugmasi shundan
  // foydalanadi (server/server.js -> host_more_bank_q).
  room.aiSource = aiSource || null;
  room.aiLang = aiLang || 'uz';
  rooms.set(room.code, room);
  return room;
}

function normalizeSlotTimes(raw, count) {
  const values = Array.isArray(raw) ? raw : [];
  return Array.from({ length: count }, (_, i) => {
    const n = parseInt(values[i], 10);
    return Number.isFinite(n) ? Math.max(5, Math.min(300, n)) : (i < 7 ? 25 : 40);
  });
}
function applySlotTimes(set, times) {
  (set || []).forEach((q, i) => { if (q) q.time = times[i] || (i < 7 ? 25 : 40); });
  return set;
}

// Har o'quvchiga bitta mavzudan, bir xil tartibda (QB.SLOT_TEMPLATE),
// lekin har xil mazmunli savol beriladigan xona вЂ” ko'chirib bo'lmaydi.
function createIndividualRoom(session, quizRaw) {
  const deck = QB.createDeck(quizRaw.topicId, quizRaw.slotTemplate);
  if (!deck) return null;
  const topic = QB.TOPICS[quizRaw.topicId];
  return registerIndividualRoom(session, deck, quizRaw.title || topic.title, topic.title, quizRaw.savedSlug, quizRaw.slotTimes);
}

// Individual xona, lekin mavzu bank o'rniga tanlangan kitob bo'limining
// haqiqiy matnidan AI orqali generatsiya qilinadi.
async function createIndividualRoomFromBook(session, quizRaw) {
  const bt = quizRaw.bookTopic || {};
  const isTopic = bt.mode === 'topic' && bt.topic;
  if (!bt.text && !isTopic) return null;
  // Matn qisqa bo'lsa ham testni to'xtatmaymiz: matn ASOS bo'lib qoladi,
  // undan maksimal savol olinadi, yetmagani shu mavzu doirasida to'ldiriladi
  // (server/ai.js -> allowBeyond). Faqat matn butunlay bo'sh bo'lsa xato.
  if (!isTopic && String(bt.text).trim().length < 40) {
    const short = new Error('ai_bank_empty');
    short.detail = 'matn bo\'sh (' + String(bt.text).trim().length + ' belgi)';
    throw short;
  }
  let bank;
  try {
    const source = isTopic ? { mode: 'topic', topic: bt.topic } : { mode: 'text', text: bt.text, title: bt.title };
    bank = await ai.generateIndividualBank(source, quizRaw.lang);
  } catch (e) {
    console.error('[createIndividualRoomFromBook]', e.message, e.detail || '');
    // Sababni yashirmaymiz — hostga aynan nima bo'lganini ko'rsatamiz
    // (masalan gemini_429 = tezlik chegarasi, bank_empty = savol chiqmadi).
    const err = new Error(e.message === 'bank_empty' ? 'ai_bank_empty' : 'ai_failed');
    err.detail = e.detail || e.message;
    throw err;
  }
  const deck = QB.createDeckFromBank(bank, quizRaw.slotTemplate);
  if (!deck) return null;
  const source = isTopic ? { mode: 'topic', topic: bt.topic } : { mode: 'text', text: bt.text, title: bt.title };
  const room = registerIndividualRoom(session, deck, quizRaw.title || bt.title, bt.title, null, quizRaw.slotTimes, source, quizRaw.lang);
  // "Oldingi mavzudan qo'shish" zaxira yo'li uchun (qarang createRoomFromSaved).
  room.bookFile = bt.file || null;
  room.pageFrom = bt.from != null ? bt.from : null;
  room.pageTo = bt.to != null ? bt.to : null;
  return room;
}

// Saqlangan testdan xona: individual bo'lsa saqlangan bank ishlatiladi,
// shu sababli o'sha savollar xohlagan vaqtda qayta o'ynaladi.
async function createRoomFromSaved(session, quizRaw) {
  let row;
  try {
    row = await quizzes.getBySlug(quizRaw.savedSlug);
  } catch (e) {
    return null;
  }
  if (!row) return null;

  if (row.mode === 'individual') {
    const bank = quizzes.bankOf(row);
    if (bank) {
      const deck = QB.createDeckFromBank(bank, quizRaw.slotTemplate || row.slot_template);
      if (!deck) return null;
      // Saqlangan testda ham "Yana savol qo'shish (AI'dan)" ishlashi uchun
      // manba (kitob bo'limi yoki mavzu) saqlangan meta'dan qayta tiklanadi
      // — aks holda bu tugma faqat YANGI generatsiya qilingan xonada
      // ko'rinardi, saqlangan testni qayta ochganda hech qachon emas.
      let aiSource = null;
      if (row.book_file && row.page_from != null) {
        try {
          const out = await books.getTopicText(row.book_file, row.page_from, row.page_to);
          if (out && out.text) aiSource = { mode: 'text', text: out.text, title: row.topic || row.title };
        } catch (e) {
          console.error('[createRoomFromSaved] manba matnini tiklab bo\'lmadi:', e.message);
        }
      } else if (row.topic) {
        aiSource = { mode: 'topic', topic: row.topic };
      }
      const room = registerIndividualRoom(session, deck, quizRaw.title || row.title, row.title, row.slug, quizRaw.slotTimes, aiSource, 'uz');
      // "Oldingi mavzudan qo'shish" (aniq TOC topilmasa) uchun zaxira: shu
      // kitobning JORIY bo'limdan OLDINGI bir necha beti — klient TOC
      // holatini bilmasa ham (masalan test ⚡ orqali qayta ochilgan bo'lsa)
      // ishlaydi, qarang server.js handleHostCreate va js/play.js.
      room.bookFile = row.book_file || null;
      room.pageFrom = row.page_from != null ? row.page_from : null;
      room.pageTo = row.page_to != null ? row.page_to : null;
      return room;
    }
    if (row.topic_id) {
      return createIndividualRoom(session, {
        topicId: row.topic_id,
        slotTemplate: quizRaw.slotTemplate || row.slot_template,
        title: quizRaw.title || row.title,
        savedSlug: row.slug
      });
    }
    return null;
  }
  return createFixedRoom(session, { title: quizRaw.title || row.title, questions: row.questions });
}

// Host boshqa test tanlasa yoki shu testni takrorlasa вЂ” o'yinchilarni
// chiqarib yubormaymiz. Xona kodi, ulangan o'yinchilar va socketlar
// SAQLANIB qoladi (obyekt bir xil turadi вЂ” ctx.room referensi buzilmasin),
// faqat mazmuni (savollar/bank) va holati (lobbi, 0 ball) yangilanadi.
// `newRoom` вЂ” createRoom() orqali yasalgan, hali hech kimga ulanmagan xona;
// undan faqat kontent olib, o'zi keyin bekor qilinadi (koddan chiqarib tashlanadi).
function restartRoom(oldRoom, newRoom) {
  clearTimeout(oldRoom.timer);
  oldRoom.mode = newRoom.mode;
  oldRoom.questions = newRoom.questions;
  oldRoom.deck = newRoom.deck;
  oldRoom.slotTemplate = newRoom.slotTemplate;
  oldRoom.slotTimes = newRoom.slotTimes;
  oldRoom.hostSample = newRoom.hostSample;
  oldRoom.variantSeq = 0;
  oldRoom.title = newRoom.title;
  oldRoom.savedSlug = newRoom.savedSlug;
  oldRoom.aiSource = newRoom.aiSource;
  oldRoom.aiLang = newRoom.aiLang;
  oldRoom.bookFile = newRoom.bookFile || null;
  oldRoom.pageFrom = newRoom.pageFrom != null ? newRoom.pageFrom : null;
  oldRoom.pageTo = newRoom.pageTo != null ? newRoom.pageTo : null;
  // Guruhli jang sozlamasi ham yangi test bilan almashadi (agar yangisida
  // bo'lmasa — o'chadi, o'quvchilar guruhni qaytadan tanlashi kerak bo'ladi).
  oldRoom.teamCount = newRoom.teamCount || 0;
  oldRoom.teams = newRoom.teams || null;
  oldRoom.phase = 'lobby';
  oldRoom.index = -1;
  oldRoom.qStart = 0;
  oldRoom.qEnd = 0;
  oldRoom.timer = null;
  oldRoom.paused = false;
  oldRoom.pausedAt = 0;
  oldRoom.players.forEach((p) => {
    p.score = 0;
    p.bsbEarned = 0;
    p.bsbTotal = 0;
    p.streak = 0;
    p.ans = null;
    p.last = null;
    p.questions = null;
    p.variant = null;
    // Yangi test ham guruhli bo'lsa va o'yinchining eski guruh raqami
    // yangi guruhlar sonига to'g'ri kelsa — SAQLAB QOLINADI (qaytadan
    // "1-guruh"/"2-guruh" tanlashning hojati yo'q, xuddi o'sha joyida
    // qoladi). Faqat mos kelmasa (yangi test guruhsiz, yoki guruh raqami
    // endi mavjud emas) — tozalanadi, shundagina qaytadan tanlaydi.
    if (!oldRoom.teamCount || !p.team || p.team > oldRoom.teamCount) {
      p.team = null;
    }
  });
  rooms.delete(newRoom.code);
  return oldRoom;
}

function totalQuestions(room) {
  return room.mode === 'individual' ? room.slotTemplate.length : room.questions.length;
}

function getRoom(code) {
  return rooms.get(String(code || '')) || null;
}

function closeRoom(room, reason) {
  if (!room) return;
  clearTimeout(room.timer);
  room.timer = null;
  // Xona yopildi: `closed` xabari hammaga ketadi va o'yinchilar ro'yxati
  // tozalanadi. Shundan keyin saqlangan pid bilan `rejoin` ham ishlamaydi
  // (xona koddan olib tashlanadi) — o'quvchi bosh sahifada qoladi.
  room.closed = true;
  room.phase = 'closed';
  room.players.forEach((p) => {
    p.connected = false;
    if (p.dropTimer) {
      clearTimeout(p.dropTimer);
      p.dropTimer = null;
    }
    send(p.sock, { t: 'closed', reason: reason || 'host' });
  });
  room.hostSockets.forEach((s) => send(s, { t: 'closed', reason: reason || 'host' }));
  room.players.clear();
  room.hostSockets.clear();
  rooms.delete(room.code);
}

setInterval(() => {
  const t = nowMs();
  rooms.forEach((r) => {
    if (t - r.createdAt > ROOM_TTL) closeRoom(r, 'expired');
  });
}, 10 * 60e3).unref();

/* ------------------------------------------------------------- broadcast */
function isHostPlayingSock(room, sock) {
  let found = false;
  room.players.forEach((p) => {
    if (p.isHostPlayer && p.sock === sock) found = true;
  });
  return found;
}
function toHost(room, msg) {
  const playerGetsOwn = msg && (msg.t === 'question' || msg.t === 'reveal' || msg.t === 'final');
  room.hostSockets.forEach((s) => {
    if (playerGetsOwn && isHostPlayingSock(room, s)) return;
    send(s, msg);
  });
}
function toPlayers(room, msg) {
  room.players.forEach((p) => send(p.sock, msg));
}

/* O'yinda haqiqatan qatnashayotgan o'yinchi: ulangan VA o'zini nomlagan.
   Nom kiritmagan o'yinchi hali "nik" ekranida turadi — u lobbi ro'yxatida
   ham, "javob berdi" hisobida ham ko'rinmaydi. */
function isActive(p) {
  return !!(p && p.connected && p.nick);
}

function lobbyMsg(room) {
  return {
    t: 'lobby',
    code: room.code,
    title: room.title,
    total: totalQuestions(room),
    // Xona holati: o'yinchi mijozi shu orqali "yangi lobbi ochildi" (phase
    // 'lobby') va "o'yin davom etyapti, shunchaki ro'yxat yangilandi"
    // (phase 'question'/'reveal'/'final') holatlarini ajratadi.
    phase: room.phase,
    // Guruhli jang: nechta guruh borligi va ularning nomi/rangi — o'quvchi
    // nik/avatar ekranida shundan birini tanlaydi (tanlamasa kirolmaydi).
    teamCount: room.teamCount || 0,
    teams: room.teams || null,
    players: Array.from(room.players.values())
      .filter(isActive)
      .map((p) => ({ pid: p.pid, nick: p.nick, avatar: p.avatar, team: p.team || null }))
  };
}
function pushLobby(room) {
  const m = lobbyMsg(room);
  toHost(room, m);
  toPlayers(room, m);
}

/* -------------------------------------------------------------- o'yinchi */
const AVATARS = [
  'rocket', 'robot', 'cat', 'alien', 'star', 'ghost', 'dino', 'fox',
  'planet', 'bolt', 'owl', 'pizza', 'wave', 'diamond', 'mushroom'
];

/* ---------------------------------------------- variantlar tartibi
   Har o'quvchida javob variantlari BOSHQA tartibda turadi: matn bir xil,
   faqat joyi almashadi (to'g'ri javob kimda A, kimda C bo'ladi) — yonma-yon
   o'tirgan o'quvchi qo'shnisidan "javob C" deb ko'chirib olmaydi.
   `perm[ko'rinadigan indeks] = asl (kanonik) indeks` — host ekranidagi
   umumiy statistikani asl tartibga qaytarish uchun saqlanadi.
   Bu maydon QT.publicView/answerView orqali chiqmaydi (ular yangi obyekt
   yasaydi), shuning uchun o'quvchiga sirni ochib qo'ymaydi. */
function shuffledIdx(n) {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

function permuteQuestion(q) {
  if (!q) return q;
  // "match" (moslashtirish): grading matn bo'yicha (chap->o'ng nomi) ishlaydi,
  // joylashuv tartibiga bog'liq emas — shuning uchun bu yerda pairs'ni
  // o'zgartirish shart emas. Lekin nextQuestion() bazaviy `q` bilan REFERENCE
  // tengligini tekshirib, teng bo'lsa BARCHA o'yinchiga (va hostga) bitta
  // umumiy publicView() natijasini (demak bitta umumiy aralashtirilgan
  // o'ng ustun tartibini) yuborardi — shu sabab moslashtirish savolida
  // hamma bir xil tartibni ko'rib, qo'shni ekrandan ko'chirish mumkin edi.
  // Shunchaki YANGI (boshqa reference) nusxa qaytarish shu yo'lni yopadi:
  // har o'yinchi uchun publicView() alohida chaqiriladi va o'ng ustun
  // MUSTAQIL ravishda qayta aralashtiriladi.
  if (q.type === 'match') return Object.assign({}, q);
  if (q.type !== 'buttons' && q.type !== 'checkboxes') return q;
  const opts = Array.isArray(q.options) ? q.options : null;
  if (!opts || opts.length < 2) return q;
  const idx = shuffledIdx(opts.length);
  const copy = Object.assign({}, q);
  copy.options = idx.map((i) => opts[i]);
  copy.perm = idx;
  if (q.type === 'buttons') copy.correct = idx.indexOf(q.correct);
  else if (Array.isArray(q.correctSet))
    copy.correctSet = q.correctSet
      .map((c) => idx.indexOf(c))
      .filter((i) => i >= 0)
      .sort((a, b) => a - b);
  return copy;
}

function permuteSet(list) {
  return (list || []).map(permuteQuestion);
}

// O'quvchining shu xonadagi shaxsiy savollar to'plamini yasaydi:
// individual rejimda — o'z varianti, oddiy (fixed) rejimda — bir xil
// savollar, lekin variantlari aralashtirilgan nusxa.
function buildPlayerQuestions(room, p) {
  if (room.mode === 'individual') {
    if (!room.deck) return null;
    if (p.variant == null) p.variant = room.variantSeq++;
    return applySlotTimes(permuteSet(QB.buildPlayerSet(room.deck, p.variant)), room.slotTimes);
  }
  return Array.isArray(room.questions) ? permuteSet(room.questions) : null;
}

/* ------------------------------------- uzilgan o'yinchini kutish (lobbida)
   Brauzerni yangilagan o'quvchi bir necha soniyada `rejoin` bilan qaytadi.
   Shu sababli lobbida uzilgan yozuv darhol o'chirilmaydi — GRACE_MS muhlat
   beriladi. Muhlat ichida qaytsa (`cancelDrop`) hamma narsa joyida qoladi. */
const DROP_GRACE_MS = 90 * 1000;

function cancelDrop(p) {
  if (p && p.dropTimer) {
    clearTimeout(p.dropTimer);
    p.dropTimer = null;
  }
}

function scheduleDrop(room, p) {
  if (!room || !p) return;
  cancelDrop(p);
  p.dropTimer = setTimeout(() => {
    p.dropTimer = null;
    if (p.connected) return;
    if (room.players.get(p.pid) !== p) return;
    room.players.delete(p.pid);
    pushLobby(room);
  }, DROP_GRACE_MS);
  if (p.dropTimer.unref) p.dropTimer.unref();
}

function addPlayer(room, sock) {
  if (room.players.size >= MAX_PLAYERS) return null;
  const pid = crypto.randomBytes(9).toString('base64url');
  const p = {
    pid: pid,
    // Avtomatik nom QO'YILMAYDI: o'quvchi o'zi kiritadi. Nomsiz o'yinchi
    // lobbi ro'yxatida ko'rinmaydi (host ekranida "Yashil Shahzoda" kabi
    // tasodifiy nomlar osilib qolmasin).
    nick: '',
    // `avatar/` papkasida rasm bo'lsa — shu rasmlardan biri beriladi (host
    // ekranida ham rasm ko'rinadi). Papka bo'sh bo'lsa ichki SVG avatar.
    avatar: avatarFiles.random() || AVATARS[(Math.random() * AVATARS.length) | 0],
    score: 0,
    streak: 0,
    connected: true,
    sock: sock,
    // Uzilganda qo'yiladigan o'chirish taymeri (rejoin bo'lsa bekor qilinadi).
    dropTimer: null,
    ans: null,
    last: null,
    // Guruhli jang xonasida tanlangan guruh raqami (1-4). Boshqa rejimlarda
    // hech qachon o'rnatilmaydi.
    team: null
  };
  // O'yin allaqachon boshlangan bo'lsa (kechikib qo'shilgan o'yinchi) —
  // unga ham darhol o'z savollar to'plami tayinlanadi.
  if (room.phase !== 'lobby') p.questions = buildPlayerQuestions(room, p);
  room.players.set(pid, p);
  return p;
}

function findHostPlayer(room) {
  let found = null;
  room.players.forEach((p) => {
    if (p.isHostPlayer) found = p;
  });
  return found;
}

function addHostPlayer(room, sock, opts) {
  const o = opts || {};
  let p = findHostPlayer(room);
  if (!p) {
    p = addPlayer(room, sock);
    if (!p) return null;
    p.isHostPlayer = true;
  } else {
    cancelDrop(p);
    p.sock = sock;
    p.connected = true;
  }
  const nick = String(o.nick || '').trim().slice(0, 28);
  if (nick) p.nick = nick;
  else if (!p.nick) p.nick = 'Host';
  if (typeof o.avatar === 'string' && o.avatar.length < 24) p.avatar = o.avatar;
  if (room.teamCount) {
    const team = parseInt(o.team, 10);
    if (Number.isInteger(team) && team >= 1 && team <= room.teamCount) p.team = team;
    else if (!p.team) p.team = 1;
  }
  return p;
}

function removeHostPlayer(room) {
  const p = findHostPlayer(room);
  if (p) room.players.delete(p.pid);
  return p;
}

/* ------------------------------------------------------------ savol oqimi */
function startGame(room) {
  if (room.phase !== 'lobby' && room.phase !== 'final') return;
  if (room.mode === 'individual') room.variantSeq = 0;
  room.players.forEach((p) => {
    p.score = 0;
    p.bsbEarned = 0;
    p.bsbTotal = 0;
    p.streak = 0;
    p.ans = null;
    p.last = null;
    // Individual rejimda navbat bilan A, B, A, B… variant; oddiy rejimda
    // hamma bir xil savollarni oladi, lekin variantlar tartibi har kimda
    // boshqacha aralashtiriladi.
    if (room.mode === 'individual') p.variant = room.variantSeq++;
    p.questions = buildPlayerQuestions(room, p);
  });
  // Host ekranidagi namuna — A varianti (o'quvchilar ko'rgani bilan bir xil).
  if (room.mode === 'individual') room.hostSample = applySlotTimes(QB.buildPlayerSet(room.deck, 0), room.slotTimes);
  room.index = -1;
  nextQuestion(room);
}

// Kutilmagan xato (masalan noaniq/singan savol ma'lumoti) butun xonani
// abadiy "qotib qolgan" holatda qoldirib yubormasin deb, nextQuestion/reveal
// har doim shu himoya qatlami orqali chaqiriladi — ichkarida xato chiqsa,
// server yiqilib boshqa xonalarni ham to'xtatib qo'ymaydi, shu xona esa
// darhol yakuniy natijaga o'tkaziladi (davom eta olmasa ham, hech bo'lmasa
// abadiy osilib qolmaydi).
function nextQuestion(room) {
  try {
    nextQuestionInner(room);
  } catch (e) {
    // Testni majburan yakunlab qo'ymaymiz — o'quvchilar hali javob
    // bermagan savollar bo'lishi mumkin. Xona holati (phase/index)
    // qanday bo'lsa shundayligicha qoladi: host "Vaqtni tugatish"/
    // "Keyingi savol" tugmasini qayta bossa yoki o'quvchi sahifani
    // yangilasa (F5/rejoin), joriy holatga qaytib, o'yin davom etadi.
    console.error('[nextQuestion] kutilmagan xato (xona davom etishi mumkin, F5/qayta urinish bilan):', e.message, e.stack);
  }
}

function nextQuestionInner(room) {
  clearTimeout(room.timer);
  room.index++;
  const total = totalQuestions(room);
  if (room.index >= total) return finish(room);

  room.phase = 'question';
  room.paused = false;
  room.pausedAt = 0;
  room.players.forEach((p) => (p.ans = null));

  if (room.mode === 'individual') return nextQuestionIndividual(room, total);

  const q = room.questions[room.index];
  const isLast = room.index === total - 1;
  room.qStart = nowMs();
  room.qEnd = room.qStart + q.time * 1000;

  const base = {
    t: 'question',
    index: room.index,
    total: total,
    serverNow: room.qStart,
    endsAt: room.qEnd,
    isLast: isLast,
    isFinal: q.type === 'match',
    teams: room.teamCount ? teamBoard(room) : null,
    q: QT.publicView(q)
  };
  toHost(room, base);
  // Har o'quvchiga o'z tartibidagi nusxa: savol va variantlar matni bir xil,
  // faqat joylashuvi boshqacha. Host ekranida asl tartib qoladi.
  const board = ranking(room);
  room.players.forEach((p) => {
    const pq = (p.questions || [])[room.index] || q;
    const meRank = board.find((b) => b.pid === p.pid);
    send(
      p.sock,
      Object.assign({}, base, {
        q: QT.publicView(pq),
        rank: meRank ? meRank.rank : 1,
        players: board.length
      })
    );
  });
  toHost(room, { t: 'answered', n: 0, total: activeCount(room) });
  if (q.type === 'type') pushTyped(room);

  room.timer = setTimeout(() => reveal(room), q.time * 1000 + 120);
}

// Har o'quvchiga xuddi shu bosqichda (index) o'z savoli yuboriladi вЂ” hammada
// tuzilish (savol turi va tartib) bir xil, lekin mazmun har xil.
function nextQuestionIndividual(room, total) {
  const sample = room.hostSample[room.index];
  const isLast = room.index === total - 1;
  room.qStart = nowMs();
  room.qEnd = room.qStart + sample.time * 1000;
  const teams = room.teamCount ? teamBoard(room) : null;
  const board = ranking(room);

  room.players.forEach((p) => {
    const q = (p.questions || [])[room.index];
    if (!q) return;
    const meRank = board.find((b) => b.pid === p.pid);
    send(p.sock, {
      t: 'question',
      index: room.index,
      total: total,
      serverNow: room.qStart,
      endsAt: room.qEnd,
      isLast: isLast,
      isFinal: q.type === 'match',
      variant: QB.variantLabel(p.variant),
      teams: teams,
      rank: meRank ? meRank.rank : 1,
      players: board.length,
      q: QT.publicView(q)
    });
  });
  toHost(room, {
    t: 'question',
    index: room.index,
    total: total,
    serverNow: room.qStart,
    endsAt: room.qEnd,
    isLast: isLast,
    isFinal: sample.type === 'match',
    individual: true,
    teams: teams,
    q: QT.publicView(sample)
  });
  toHost(room, { t: 'answered', n: 0, total: activeCount(room) });
  if (sample.type === 'type') pushTyped(room);

  room.timer = setTimeout(() => reveal(room), sample.time * 1000 + 120);
}

function activeCount(room) {
  let n = 0;
  room.players.forEach((p) => {
    if (isActive(p)) n++;
  });
  return n;
}

// Yozma javob (type) вЂ” javob AYNAN bitta so'z bo'lishi kerak.
function cleanPayload(q, payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  if (q.type !== 'type') return p;
  const one = String(p.text == null ? '' : p.text).trim().split(/\s+/)[0] || '';
  return { text: one.slice(0, 60) };
}

// Yozma javobda host kim javob yozganini jonli ko'rib turadi (matn ko'rsatilmaydi — ko'chirishga qarshi).
function pushTyped(room) {
  if (room.phase !== 'question') return;
  const cur = room.mode === 'individual' ? room.hostSample && room.hostSample[room.index] : room.questions[room.index];
  if (!cur || cur.type !== 'type') return;
  const list = [];
  room.players.forEach((p) => {
    if (!isActive(p)) return;
    const hasTyped = !!(p.ans && p.ans.payload && String(p.ans.payload.text || '').trim());
    list.push({
      pid: p.pid,
      nick: p.nick,
      avatar: p.avatar,
      typed: hasTyped,
      ms: p.ans ? Math.max(0, p.ans.at - room.qStart) : -1
    });
  });
  // javob berganlar oldinda, yozish tartibida
  list.sort((a, b) => (a.ms < 0 ? 1 : 0) - (b.ms < 0 ? 1 : 0) || a.ms - b.ms);
  toHost(room, { t: 'typed', index: room.index, list: list });
}

function submitAnswer(room, player, payload) {
  if (room.phase !== 'question') return;
  // O'quvchining SHAXSIY nusxasi bo'yicha baholanadi (variantlar tartibi
  // har kimda boshqa) — questionFor shuni tanlaydi.
  const q = questionFor(room, player);
  if (!q || !QT.TYPES[q.type].scored) return;
  const retryable = !!RETRY_TYPES[q.type];
  // qayta yozishga ruxsat berilmagan turlarda javob bir marta belgilanadi
  if (player.ans && !retryable) return;

  const at = Math.min(nowMs(), room.qEnd);
  const clean = cleanPayload(q, payload);
  const frozen = QT.liveScore(q.points, at - room.qStart, q.time * 1000);
  player.ans = { at: at, frozen: frozen, payload: clean };
  send(player.sock, { t: 'ans_ok', frozen: frozen, retry: retryable, text: retryable ? clean.text : '' });

  let answered = 0;
  let active = 0;
  room.players.forEach((p) => {
    if (!isActive(p)) return;
    active++;
    if (p.ans) answered++;
  });
  toHost(room, { t: 'answered', n: answered, total: active });
  if (retryable) pushTyped(room);

  maybeRevealEarly(room);
}

/* Ulangan o'yinchining shu qadamdagi savoli. Har o'quvchining o'z nusxasi
   bor (individual rejimda boshqa savol, oddiy rejimda variantlari boshqa
   tartibda) — shuning uchun avval shaxsiy nusxa qaraladi. */
function questionFor(room, player) {
  const mine = player && player.questions ? player.questions[room.index] : null;
  if (mine) return mine;
  return room.mode === 'individual' ? null : room.questions[room.index];
}

/* Hamma javob bergan bo'lsa — 20 sekundni oxirigacha kutmaymiz.
   Avval bu tekshiruv faqat javob yuborgan o'yinchining savol turiga qarardi:
   individual rejimda savollar aralash bo'lgani uchun (kimda tugma, kimda
   yozma) tez o'tish ko'pincha ishlamay qolardi. Endi butun xona bo'yicha
   hisoblanadi: kimdir yozma savolda bo'lsa faqat muhlat uzunroq bo'ladi. */
function maybeRevealEarly(room) {
  if (room.phase !== 'question' || room.paused) return;
  let active = 0;
  let answered = 0;
  let anyRetry = false;
  room.players.forEach((p) => {
    if (!isActive(p)) return;
    const q = questionFor(room, p);
    // Ball berilmaydigan (info) savolda javob kutilmaydi — hisobga olinmaydi.
    if (!q || !QT.TYPES[q.type].scored) return;
    active++;
    if (p.ans) answered++;
    if (RETRY_TYPES[q.type]) anyRetry = true;
  });
  if (!active || answered < active) return;
  const wait = anyRetry ? ALL_ANSWERED_TYPE_MS : ALL_ANSWERED_MS;
  const idx = room.index;
  clearTimeout(room.timer);
  room.timer = setTimeout(() => {
    if (room.phase === 'question' && room.index === idx) reveal(room);
  }, wait);
}

function reveal(room) {
  try {
    revealInner(room);
  } catch (e) {
    // Testni majburan yakunlab qo'ymaymiz (bu qolgan savollarni tashlab
    // yuborardi) — xona 'question' bosqichida qoladi, host "Vaqtni
    // tugatish"ni qayta bossa yoki o'quvchi sahifani yangilasa (F5/
    // rejoin), joriy savolga qaytib, o'yin davom etadi.
    console.error('[reveal] kutilmagan xato (xona davom etishi mumkin, F5/qayta urinish bilan):', e.message, e.stack);
  }
}

function revealInner(room) {
  if (room.phase !== 'question') return;
  clearTimeout(room.timer);
  room.phase = 'reveal';
  const individual = room.mode === 'individual';
  const teamMode = !!room.teamCount;
  const total = totalQuestions(room);
  const sampleQ = individual ? room.hostSample[room.index] : room.questions[room.index];
  const isLast = room.index === total - 1;
  const scored = QT.TYPES[sampleQ.type].scored;

  // individual rejimda har o'quvchining savoli boshqa bo'lgani uchun, guruhli
  // jangda esa javob umuman ko'rsatilmagani uchun вЂ” variant bo'yicha umumiy
  // tally (kim nechta X tanladi) ma'nosiz/kerak emas, o'chiriladi.
  const tally =
    !individual && !teamMode && (sampleQ.type === 'buttons' || sampleQ.type === 'checkboxes')
      ? sampleQ.options.map(() => 0)
      : null;

  room.players.forEach((p) => {
    p.last = { answered: false, correct: false, gain: 0, ratio: 0, frozen: 0, detail: {} };
    if (!scored) return;
    const q = questionFor(room, p) || sampleQ;
    const w = bsbWeight(q.type);
    p.bsbTotal = (p.bsbTotal || 0) + w;
    if (!p.ans) {
      p.streak = 0;
      return;
    }
    const g = QT.grade(q, p.ans.payload);
    p.bsbEarned = (p.bsbEarned || 0) + w * g.ratio;
    const maxPts = Number.isFinite(q.points) ? q.points : QT.MAX_POINTS;
    const gain = Math.max(0, Math.min(maxPts, Math.round(p.ans.frozen * g.ratio)));
    p.score += gain;
    if (g.correct) p.streak++;
    else p.streak = 0;
    p.last = {
      answered: true,
      correct: g.correct,
      ratio: g.ratio,
      gain: gain,
      frozen: p.ans.frozen,
      detail: g.detail
    };
    if (tally) {
      // O'quvchi ko'rgan indeksni asl (host ekranidagi) tartibga qaytaramiz.
      const back = (i) => (Array.isArray(q.perm) ? q.perm[i] : i);
      if (q.type === 'buttons' && Number.isInteger(g.detail.idx)) {
        const ci = back(g.detail.idx);
        if (tally[ci] != null) tally[ci]++;
      }
      if (q.type === 'checkboxes' && Array.isArray(g.detail.set))
        g.detail.set.forEach((i) => {
          const ci = back(i);
          if (tally[ci] != null) tally[ci]++;
        });
    }
  });

  const board = ranking(room);
  const top = board;
  let answered = 0;
  let active = 0;
  room.players.forEach((p) => {
    if (!isActive(p)) return;
    active++;
    if (p.ans) answered++;
  });

  // Host har o'quvchining nima javob berganini ko'rishi uchun ro'yxat:
  // oddiy (fixed) rejimda вЂ” yozma javobda kim aynan qanday so'z yozgani
  // bilan. Individual rejimda esa FAQAT 9/10-slot (yozib javob/moslashtirish)
  // uchun вЂ” 1-8-slot (tugma) javoblari ko'chirishga qarshi hostda ATAYLAB
  // ko'rsatilmaydi (proyektorda hammaga ko'rinadi). O'quvchi ekraniga bu
  // ro'yxat umuman yuborilmaydi вЂ” shaxsiy natija alohida kanal bilan boradi.
  const wantDetails = individual ? sampleQ.type === 'type' || sampleQ.type === 'match' : sampleQ.type === 'type';
  const playerDetails = wantDetails
    ? board.map((b) => {
        const p = room.players.get(b.pid);
        const q = p && (questionFor(room, p) || sampleQ);
        const written = p && p.ans && p.ans.payload && typeof p.ans.payload.text === 'string' ? p.ans.payload.text : '';
        return {
          pid: b.pid,
          nick: b.nick,
          avatar: b.avatar,
          rank: b.rank,
          score: b.score,
          questionType: q ? q.type : null,
          questionText: individual && q ? q.text : '',
          answerText: written,
          answered: p ? p.last.answered : false,
          correct: p ? p.last.correct : false,
          gain: p ? p.last.gain : 0
        };
      })
    : null;

  // Individual va Guruhli jang rejimida tugma/checkbox javobi hostda
  // (proyektorda) ATAYLAB ko'rsatilmaydi вЂ” faqat "yozib javob"/"moslashtirish"
  // turlarida ko'rsatiladi. O'quvchining o'z ekraniga bu cheklov taalluqli
  // emas (pastda, har kimga alohida yuboriladigan xabarda hamon bor).
  const hideFromHost = (individual || teamMode) && sampleQ.type !== 'type' && sampleQ.type !== 'match';
  const teams = teamMode ? teamBoard(room) : null;

  // Oxirgi savol uchun alohida "javob" ekrani KO'RSATILMAYDI: javob, izoh va
  // o'quvchining shu savoldagi natijasi to'g'ridan-to'g'ri YAKUNIY natija
  // ekranida chiqadi (host ekranida ham, o'quvchida ham).
  if (isLast) {
    finish(room, {
      host: {
        index: room.index,
        scored: scored,
        individual: individual,
        answer: hideFromHost ? null : QT.answerView(sampleQ),
        tally: tally,
        answered: answered,
        players: active,
        playerDetails: playerDetails
      },
      player: function (p) {
        const q = questionFor(room, p) || sampleQ;
        const mine = board.find((b) => b.pid === p.pid) || { rank: 0, score: p.score };
        return {
          index: room.index,
          scored: scored,
          answer: QT.answerView(q),
          me: {
            answered: p.last.answered,
            correct: p.last.correct,
            ratio: p.last.ratio,
            gain: p.last.gain,
            frozen: p.last.frozen,
            detail: p.last.detail,
            score: p.score,
            streak: p.streak,
            rank: mine.rank,
            players: board.length
          }
        };
      }
    });
    return;
  }

  // Host hech narsa bosmasligi uchun вЂ” keyingi savol o'zi ochiladi
  const autoMs = AUTO_NEXT_MS;

  toHost(room, {
    t: 'reveal',
    index: room.index,
    isLast: isLast,
    scored: scored,
    individual: individual,
    answer: hideFromHost ? null : QT.answerView(sampleQ),
    tally: tally,
    answered: answered,
    players: active,
    top: top,
    teams: teams,
    autoNextMs: autoMs,
    playerDetails: playerDetails
  });

  room.players.forEach((p) => {
    const q = questionFor(room, p) || sampleQ;
    const me = board.find((b) => b.pid === p.pid) || { rank: 0, score: p.score };
    send(p.sock, {
      t: 'reveal',
      index: room.index,
      isLast: isLast,
      scored: scored,
      answer: QT.answerView(q),
      top: top,
      teams: teams,
      autoNextMs: autoMs,
      me: {
        answered: p.last.answered,
        correct: p.last.correct,
        ratio: p.last.ratio,
        gain: p.last.gain,
        frozen: p.last.frozen,
        detail: p.last.detail,
        score: p.score,
        streak: p.streak,
        rank: me.rank,
        players: board.length
      }
    });
  });

  const idx = room.index;
  room.timer = setTimeout(() => {
    if (room.phase !== 'reveal' || room.index !== idx) return;
    nextQuestion(room);
  }, autoMs);
}

function ranking(room) {
  const list = Array.from(room.players.values())
    // Nom kiritmagan (hali o'yinga kirmagan) o'yinchi jadvalda ko'rinmaydi.
    .filter((p) => !!p.nick)
    .map((p) => {
      const row = {
        pid: p.pid,
        nick: p.nick,
        avatar: p.avatar,
        score: p.score,
        streak: p.streak,
        gain: p.last ? p.last.gain : 0
      };
      if (room.bsbMax) {
        const totalW = p.bsbTotal || totalQuestions(room) || 1;
        const raw = ((p.bsbEarned || 0) / totalW) * room.bsbMax;
        row.bsbScore = Math.round(raw * 10) / 10;
        row.bsbMax = room.bsbMax;
        row.bsbGrade = calcBsbGrade(Math.round(row.bsbScore), room.bsbMax);
      }
      return row;
    })
    .sort((a, b) => b.score - a.score || a.nick.localeCompare(b.nick));
  list.forEach((p, i) => (p.rank = i + 1));
  return list;
}

/* O'yin tugadi.
   `lastReveal` — oxirgi savolning javobi (`{ host, player(p) }`). Oxirgi
   savoldan keyin reveal ekrani ko'rsatilmaydi, shuning uchun javob shu
   xabar bilan ketadi va yakuniy natija ekranida chiqadi. Qayta ulanish
   (`rejoin`, `resyncHost`) da bu ma'lumot yuborilmaydi — o'sha payt faqat
   reyting kerak. */
function finish(room, lastReveal) {
  clearTimeout(room.timer);
  room.phase = 'final';
  const board = ranking(room);
  const teams = room.teamCount ? teamBoard(room) : null;
  const msg = { t: 'final', ranking: board, teams: teams, title: room.title, total: totalQuestions(room), bsbMax: room.bsbMax || 0, giftVideo: pickGiftVideo() };
  toHost(room, lastReveal && lastReveal.host ? Object.assign({ last: lastReveal.host }, msg) : msg);
  if (!lastReveal || typeof lastReveal.player !== 'function') {
    toPlayers(room, msg);
    return;
  }
  room.players.forEach((p) => {
    send(p.sock, Object.assign({ last: lastReveal.player(p) }, msg));
  });
}

function hostNext(room) {
  if (room.phase !== 'reveal') return;
  if (room.index >= totalQuestions(room) - 1) finish(room);
  else nextQuestion(room);
}

function hostSkip(room) {
  if (room.phase === 'question') reveal(room);
}

function hostPause(room) {
  if (room.phase !== 'question' || room.paused) return;
  clearTimeout(room.timer);
  room.paused = true;
  room.pausedAt = nowMs();
  const msg = { t: 'paused' };
  toHost(room, msg);
  toPlayers(room, msg);
}

function hostResume(room) {
  if (room.phase !== 'question' || !room.paused) return;
  const pausedMs = nowMs() - room.pausedAt;
  room.qEnd += pausedMs;
  room.paused = false;
  room.pausedAt = 0;
  const remaining = Math.max(0, room.qEnd - nowMs());
  room.timer = setTimeout(() => reveal(room), remaining + 120);
  const msg = { t: 'resumed', endsAt: room.qEnd };
  toHost(room, msg);
  toPlayers(room, msg);
}

// Host qayta ulanganda (masalan qisqa tarmoq uzilishi) вЂ” agar savol jarayonida
// bo'lsa, joriy savol/vaqt/javob berganlar sonini qayta yuboradi. Aks holda
// host ekrani "muzlab" qoladi: taymer 0'da, "javob berdi" soni eski qiymatda.
function resyncHost(room, sock) {
  if (room.phase !== 'question') return;
  const individual = room.mode === 'individual';
  const sampleQ = individual ? room.hostSample && room.hostSample[room.index] : room.questions[room.index];
  if (!sampleQ) return;
  const total = totalQuestions(room);
  send(sock, {
    t: 'question',
    index: room.index,
    total: total,
    serverNow: nowMs(),
    endsAt: room.qEnd,
    isLast: room.index === total - 1,
    isFinal: sampleQ.type === 'match',
    individual: individual,
    teams: room.teamCount ? teamBoard(room) : null,
    q: QT.publicView(sampleQ)
  });
  let answered = 0;
  let active = 0;
  room.players.forEach((p) => {
    if (!isActive(p)) return;
    active++;
    if (p.ans) answered++;
  });
  send(sock, { t: 'answered', n: answered, total: active });
  if (sampleQ.type === 'type') pushTyped(room);
  if (room.paused) send(sock, { t: 'paused' });
}

// Individual xonaning bankini o'zgartirgandan (o'chirish/qo'shish) keyin
// DECKNI QAYTA QURISH shart — `deck.variants` (o'quvchilarga aynan
// beriladigan savollar) bank o'zgarishi bilan avtomatik yangilanmaydi,
// u faqat xona yaratilganda BIR MARTA hisoblanadi (qarang js/qbank.js
// -> createDeckFromBank/buildVariants). Shu funksiya orqali bank
// o'zgargandan keyin ham haqiqiy o'yin savollari mos keladi.
function rebuildIndividualDeck(room) {
  const deck = QB.createDeckFromBank(room.deck.bank, room.slotTemplate);
  if (!deck) return false;
  room.deck = deck;
  room.slotTemplate = deck.template;
  return true;
}

module.exports = {
  rooms,
  createRoom,
  rebuildIndividualDeck,
  getRoom,
  closeRoom,
  addPlayer,
  addHostPlayer,
  removeHostPlayer,
  findHostPlayer,
  scheduleDrop,
  cancelDrop,
  pushLobby,
  lobbyMsg,
  startGame,
  nextQuestion,
  submitAnswer,
  questionFor,
  maybeRevealEarly,
  pushTyped,
  reveal,
  hostNext,
  hostSkip,
  hostPause,
  hostResume,
  resyncHost,
  restartRoom,
  finish,
  ranking,
  send,
  activeCount,
  totalQuestions,
  enableTeams,
  teamBoard,
  MAX_PLAYERS
};

