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

const MAX_PLAYERS = 100;
const ROOM_TTL = 6 * 3600e3;
const REVEAL_MIN_MS = 600; // hisoblagich 0 ga tushishi ko'rinsin

// --- Avtomatik oqim (host hech narsa bosmaydi) ---
// Hamma javob bergach natijani ko'rsatishdan oldingi kichik pauza:
// o'yinchi o'z ballining muzlaganini ko'rib qolsin.
const ALL_ANSWERED_MS = 900;
// Yozma javob (type) ham hammada tugagan bo'lsa: xatoni tuzatib qayta
// yuborishga ulguradigan qisqa muhlat beriladi, lekin 20 sekund kutilmaydi.
const ALL_ANSWERED_TYPE_MS = 2600;
// Natija ekranida turish vaqti вЂ” keyin keyingi savol o'zi ochiladi.
const AUTO_NEXT_MS = 6000;
// Oxirgi savoldan keyin вЂ” natijalar deyarli darhol chiqadi.
const AUTO_FINAL_MS = 2500;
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

/* ------------------------------------------------------------------ xona */
async function createRoom(session, quizRaw) {
  const q = quizRaw || {};
  // Saqlangan test (ulashish havolasi) вЂ” AI qaytadan chaqirilmaydi.
  if (q.savedSlug) return createRoomFromSaved(session, q);
  if (q.topicId) return createIndividualRoom(session, q);
  if (q.bookTopic) return createIndividualRoomFromBook(session, q);
  return createFixedRoom(session, q);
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
function registerIndividualRoom(session, deck, title, fallbackTitle, savedSlug) {
  const room = baseRoom(session, title, fallbackTitle || 'Individual test');
  room.mode = 'individual';
  room.deck = deck;
  room.slotTemplate = deck.template;
  room.slotTimes = normalizeSlotTimes(arguments[5], deck.template.length);
  room.hostSample = null;
  room.variantSeq = 0;
  room.savedSlug = savedSlug || null;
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
  let bank;
  try {
    const source = isTopic ? { mode: 'topic', topic: bt.topic } : { mode: 'text', text: bt.text };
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
  return registerIndividualRoom(session, deck, quizRaw.title || bt.title, bt.title, null, quizRaw.slotTimes);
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
      return registerIndividualRoom(session, deck, quizRaw.title || row.title, row.title, row.slug, quizRaw.slotTimes);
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
  oldRoom.phase = 'lobby';
  oldRoom.index = -1;
  oldRoom.qStart = 0;
  oldRoom.qEnd = 0;
  oldRoom.timer = null;
  oldRoom.paused = false;
  oldRoom.pausedAt = 0;
  oldRoom.players.forEach((p) => {
    p.score = 0;
    p.streak = 0;
    p.ans = null;
    p.last = null;
    p.questions = null;
    p.variant = null;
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
  room.players.forEach((p) => send(p.sock, { t: 'closed', reason: reason || 'host' }));
  room.hostSockets.forEach((s) => send(s, { t: 'closed', reason: reason || 'host' }));
  rooms.delete(room.code);
}

setInterval(() => {
  const t = nowMs();
  rooms.forEach((r) => {
    if (t - r.createdAt > ROOM_TTL) closeRoom(r, 'expired');
  });
}, 10 * 60e3).unref();

/* ------------------------------------------------------------- broadcast */
function toHost(room, msg) {
  room.hostSockets.forEach((s) => send(s, msg));
}
function toPlayers(room, msg) {
  room.players.forEach((p) => send(p.sock, msg));
}

function lobbyMsg(room) {
  return {
    t: 'lobby',
    code: room.code,
    title: room.title,
    total: totalQuestions(room),
    players: Array.from(room.players.values())
      .filter((p) => p.connected)
      .map((p) => ({ pid: p.pid, nick: p.nick, avatar: p.avatar }))
  };
}
function pushLobby(room) {
  const m = lobbyMsg(room);
  toHost(room, m);
  toPlayers(room, m);
}

/* -------------------------------------------------------------- o'yinchi */
const ADJ = ['Tez', 'Aqlli', 'Yulduz', 'Olov', 'Sokin', 'Dadil', 'Yashil', 'Moviy'];
const NOUN = ['Burgut', 'Delfin', 'Yo\'lbars', 'Kometa', 'Lochin', 'Bo\'ri', 'Qunduz', 'Shahzoda'];
const AVATARS = ['rocket', 'star', 'bolt', 'planet', 'ghost', 'diamond', 'cat', 'mushroom', 'owl', 'fox', 'robot', 'panda'];

function randomNick() {
  return ADJ[(Math.random() * ADJ.length) | 0] + ' ' + NOUN[(Math.random() * NOUN.length) | 0];
}

function addPlayer(room, sock) {
  if (room.players.size >= MAX_PLAYERS) return null;
  const pid = crypto.randomBytes(9).toString('base64url');
  const p = {
    pid: pid,
    nick: randomNick(),
    avatar: AVATARS[(Math.random() * AVATARS.length) | 0],
    score: 0,
    streak: 0,
    connected: true,
    sock: sock,
    ans: null,
    last: null
  };
  // O'yin allaqachon boshlangan bo'lsa (kechikib qo'shilgan o'yinchi) вЂ”
  // individual rejimda unga ham darhol o'z savollar to'plami tayinlanadi
  if (room.mode === 'individual' && room.deck && room.phase !== 'lobby') {
    p.variant = room.variantSeq++;
    p.questions = applySlotTimes(QB.buildPlayerSet(room.deck, p.variant), room.slotTimes);
  }
  room.players.set(pid, p);
  return p;
}

/* ------------------------------------------------------------ savol oqimi */
function startGame(room) {
  if (room.phase !== 'lobby' && room.phase !== 'final') return;
  if (room.mode === 'individual') room.variantSeq = 0;
  room.players.forEach((p) => {
    p.score = 0;
    p.streak = 0;
    p.ans = null;
    p.last = null;
    if (room.mode === 'individual') {
      // Navbat bilan A, B, A, B… — qo'shni o'quvchilarda har xil variant.
      p.variant = room.variantSeq++;
      p.questions = applySlotTimes(QB.buildPlayerSet(room.deck, p.variant), room.slotTimes);
    }
  });
  // Host ekranidagi namuna — A varianti (o'quvchilar ko'rgani bilan bir xil).
  if (room.mode === 'individual') room.hostSample = applySlotTimes(QB.buildPlayerSet(room.deck, 0), room.slotTimes);
  room.index = -1;
  nextQuestion(room);
}

function nextQuestion(room) {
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
    q: QT.publicView(q)
  };
  toHost(room, base);
  toPlayers(room, base);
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

  room.players.forEach((p) => {
    const q = p.questions[room.index];
    send(p.sock, {
      t: 'question',
      index: room.index,
      total: total,
      serverNow: room.qStart,
      endsAt: room.qEnd,
      isLast: isLast,
      isFinal: q.type === 'match',
      variant: QB.variantLabel(p.variant),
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
    q: QT.publicView(sample)
  });
  toHost(room, { t: 'answered', n: 0, total: activeCount(room) });
  if (sample.type === 'type') pushTyped(room);

  room.timer = setTimeout(() => reveal(room), sample.time * 1000 + 120);
}

function activeCount(room) {
  let n = 0;
  room.players.forEach((p) => {
    if (p.connected) n++;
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

// Yozma javobda host kim nima yozganini jonli ko'rib turadi (faqat host ekrani).
function pushTyped(room) {
  if (room.phase !== 'question') return;
  const cur = room.mode === 'individual' ? room.hostSample && room.hostSample[room.index] : room.questions[room.index];
  if (!cur || cur.type !== 'type') return;
  const list = [];
  room.players.forEach((p) => {
    if (!p.connected) return;
    list.push({
      pid: p.pid,
      nick: p.nick,
      avatar: p.avatar,
      text: p.ans && p.ans.payload ? String(p.ans.payload.text || '') : '',
      ms: p.ans ? Math.max(0, p.ans.at - room.qStart) : -1
    });
  });
  // javob berganlar oldinda, yozish tartibida
  list.sort((a, b) => (a.ms < 0 ? 1 : 0) - (b.ms < 0 ? 1 : 0) || a.ms - b.ms);
  toHost(room, { t: 'typed', index: room.index, list: list });
}

function submitAnswer(room, player, payload) {
  if (room.phase !== 'question') return;
  const q = room.mode === 'individual' ? player.questions[room.index] : room.questions[room.index];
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
    if (!p.connected) return;
    active++;
    if (p.ans) answered++;
  });
  toHost(room, { t: 'answered', n: answered, total: active });
  if (retryable) pushTyped(room);

  maybeRevealEarly(room);
}

/* Ulangan o'yinchining shu qadamdagi savoli (individual rejimda har kimda
   boshqa savol turadi — shuning uchun alohida olinadi). */
function questionFor(room, player) {
  return room.mode === 'individual' ? (player.questions || [])[room.index] : room.questions[room.index];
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
    if (!p.connected) return;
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
  if (room.phase !== 'question') return;
  clearTimeout(room.timer);
  room.phase = 'reveal';
  const individual = room.mode === 'individual';
  const total = totalQuestions(room);
  const sampleQ = individual ? room.hostSample[room.index] : room.questions[room.index];
  const isLast = room.index === total - 1;
  const scored = QT.TYPES[sampleQ.type].scored;

  // individual rejimda har o'quvchining savoli boshqa bo'lgani uchun
  // variant bo'yicha umumiy tally (kim nechta X tanladi) ma'nosiz вЂ” o'chiriladi
  const tally = !individual && (sampleQ.type === 'buttons' || sampleQ.type === 'checkboxes') ? sampleQ.options.map(() => 0) : null;

  room.players.forEach((p) => {
    p.last = { answered: false, correct: false, gain: 0, ratio: 0, frozen: 0, detail: {} };
    if (!scored) return;
    const q = individual ? p.questions[room.index] : sampleQ;
    if (!p.ans) {
      p.streak = 0;
      return;
    }
    const g = QT.grade(q, p.ans.payload);
    const gain = Math.round(p.ans.frozen * g.ratio);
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
      if (q.type === 'buttons' && Number.isInteger(g.detail.idx) && tally[g.detail.idx] != null)
        tally[g.detail.idx]++;
      if (q.type === 'checkboxes' && Array.isArray(g.detail.set))
        g.detail.set.forEach((i) => {
          if (tally[i] != null) tally[i]++;
        });
    }
  });

  const board = ranking(room);
  const top = board.slice(0, 10);
  let answered = 0;
  let active = 0;
  room.players.forEach((p) => {
    if (!p.connected) return;
    active++;
    if (p.ans) answered++;
  });

  // Host har o'quvchining nima javob berganini ko'rishi uchun ro'yxat:
  // individual rejimda вЂ” har kimning o'z savoli bilan, yozma javobda вЂ”
  // kim aynan qanday so'z yozgani bilan. O'quvchi ekraniga yuborilmaydi.
  const wantDetails = individual || sampleQ.type === 'type';
  const playerDetails = wantDetails
    ? board.map((b) => {
        const p = room.players.get(b.pid);
        const q = p && (individual ? p.questions[room.index] : sampleQ);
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

  // Host hech narsa bosmasligi uchun вЂ” keyingi savol (yoki natijalar) o'zi ochiladi
  const autoMs = isLast ? AUTO_FINAL_MS : AUTO_NEXT_MS;

  toHost(room, {
    t: 'reveal',
    index: room.index,
    isLast: isLast,
    scored: scored,
    individual: individual,
    answer: QT.answerView(sampleQ),
    tally: tally,
    answered: answered,
    players: active,
    top: top,
    autoNextMs: autoMs,
    playerDetails: playerDetails
  });

  room.players.forEach((p) => {
    const q = individual ? p.questions[room.index] : sampleQ;
    const me = board.find((b) => b.pid === p.pid) || { rank: 0, score: p.score };
    send(p.sock, {
      t: 'reveal',
      index: room.index,
      isLast: isLast,
      scored: scored,
      answer: QT.answerView(q),
      top: top,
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
    if (isLast) finish(room);
    else nextQuestion(room);
  }, autoMs);
}

function ranking(room) {
  const list = Array.from(room.players.values())
    .map((p) => ({
      pid: p.pid,
      nick: p.nick,
      avatar: p.avatar,
      score: p.score,
      streak: p.streak,
      gain: p.last ? p.last.gain : 0
    }))
    .sort((a, b) => b.score - a.score || a.nick.localeCompare(b.nick));
  list.forEach((p, i) => (p.rank = i + 1));
  return list;
}

function finish(room) {
  clearTimeout(room.timer);
  room.phase = 'final';
  const board = ranking(room);
  const msg = { t: 'final', ranking: board, title: room.title, total: totalQuestions(room) };
  toHost(room, msg);
  toPlayers(room, msg);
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
    q: QT.publicView(sampleQ)
  });
  let answered = 0;
  let active = 0;
  room.players.forEach((p) => {
    if (!p.connected) return;
    active++;
    if (p.ans) answered++;
  });
  send(sock, { t: 'answered', n: answered, total: active });
  if (sampleQ.type === 'type') pushTyped(room);
  if (room.paused) send(sock, { t: 'paused' });
}

module.exports = {
  rooms,
  createRoom,
  getRoom,
  closeRoom,
  addPlayer,
  pushLobby,
  lobbyMsg,
  startGame,
  nextQuestion,
  submitAnswer,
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
  MAX_PLAYERS
};

