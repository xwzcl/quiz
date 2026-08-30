'use strict';
/* =========================================================================
   O'yin xonalari — jonli quiz dvigateli.
   Har savol: 1000 balldan 0 gacha tushadigan hisoblagich.
   Javob belgilangan lahzada ball muzlatiladi; to'g'riligi vaqt tugagach ochiladi.
   ========================================================================= */

const crypto = require('crypto');
const QT = require('../js/qtypes');
const QB = require('../js/qbank');
const ai = require('./ai');

const MAX_PLAYERS = 100;
const ROOM_TTL = 6 * 3600e3;
const REVEAL_MIN_MS = 600; // hisoblagich 0 ga tushishi ko'rinsin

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
  const topicId = quizRaw && quizRaw.topicId;
  if (topicId) return createIndividualRoom(session, quizRaw);
  if (quizRaw && quizRaw.bookTopic) return createIndividualRoomFromBook(session, quizRaw);

  const questions = (Array.isArray(quizRaw && quizRaw.questions) ? quizRaw.questions : [])
    .map(QT.normalize)
    .filter(QT.isComplete)
    .slice(0, 60);
  if (!questions.length) return null;

  // final (moslashtirish) savoli bo'lsa — doim oxiriga
  const finals = questions.filter((q) => q.type === 'match');
  const rest = questions.filter((q) => q.type !== 'match');
  const ordered = finals.length ? rest.concat([finals[finals.length - 1]]) : rest;
  if (!ordered.length) return null;

  const room = {
    code: newCode(),
    hostSub: session.sub,
    hostName: session.name,
    hostSockets: new Set(),
    title: String((quizRaw && quizRaw.title) || '').slice(0, 80) || 'Quiz',
    mode: 'fixed',
    questions: ordered,
    players: new Map(),
    phase: 'lobby',
    index: -1,
    qStart: 0,
    qEnd: 0,
    timer: null,
    createdAt: nowMs()
  };
  rooms.set(room.code, room);
  return room;
}

// Har o'quvchiga bitta mavzudan, bir xil tartibda (QB.SLOT_TEMPLATE),
// lekin har xil mazmunli savol beriladigan xona — ko'chirib bo'lmaydi.
function createIndividualRoom(session, quizRaw) {
  const deck = QB.createDeck(quizRaw.topicId, quizRaw.slotTemplate);
  if (!deck) return null;
  const topic = QB.TOPICS[quizRaw.topicId];

  const room = {
    code: newCode(),
    hostSub: session.sub,
    hostName: session.name,
    hostSockets: new Set(),
    title: String((quizRaw && quizRaw.title) || topic.title || '').slice(0, 80) || topic.title,
    mode: 'individual',
    deck: deck,
    slotTemplate: deck.template,
    hostSample: null,
    players: new Map(),
    phase: 'lobby',
    index: -1,
    qStart: 0,
    qEnd: 0,
    timer: null,
    createdAt: nowMs()
  };
  rooms.set(room.code, room);
  return room;
}

// Individual xona, lekin mavzu bank o'rniga tanlangan kitob bo'limining
// haqiqiy matnidan AI orqali generatsiya qilinadi.
async function createIndividualRoomFromBook(session, quizRaw) {
  const bt = quizRaw.bookTopic || {};
  if (!bt.text) return null;
  let bank;
  try {
    bank = await ai.generateIndividualBank(bt.text, quizRaw.lang);
  } catch (e) {
    return null;
  }
  const deck = QB.createDeckFromBank(bank, quizRaw.slotTemplate);
  if (!deck) return null;

  const room = {
    code: newCode(),
    hostSub: session.sub,
    hostName: session.name,
    hostSockets: new Set(),
    title: String((quizRaw && quizRaw.title) || bt.title || '').slice(0, 80) || bt.title || 'Individual test',
    mode: 'individual',
    deck: deck,
    slotTemplate: deck.template,
    hostSample: null,
    players: new Map(),
    phase: 'lobby',
    index: -1,
    qStart: 0,
    qEnd: 0,
    timer: null,
    createdAt: nowMs()
  };
  rooms.set(room.code, room);
  return room;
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
  // O'yin allaqachon boshlangan bo'lsa (kechikib qo'shilgan o'yinchi) —
  // individual rejimda unga ham darhol o'z savollar to'plami tayinlanadi
  if (room.mode === 'individual' && room.deck && room.phase !== 'lobby') {
    p.questions = QB.buildPlayerSet(room.deck);
  }
  room.players.set(pid, p);
  return p;
}

/* ------------------------------------------------------------ savol oqimi */
function startGame(room) {
  if (room.phase !== 'lobby' && room.phase !== 'final') return;
  room.players.forEach((p) => {
    p.score = 0;
    p.streak = 0;
    p.ans = null;
    p.last = null;
    if (room.mode === 'individual') p.questions = QB.buildPlayerSet(room.deck);
  });
  if (room.mode === 'individual') room.hostSample = QB.previewSetFromBank(room.deck.bank, room.deck.template);
  room.index = -1;
  nextQuestion(room);
}

function nextQuestion(room) {
  clearTimeout(room.timer);
  room.index++;
  const total = totalQuestions(room);
  if (room.index >= total) return finish(room);

  room.phase = 'question';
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

  room.timer = setTimeout(() => reveal(room), q.time * 1000 + 120);
}

// Har o'quvchiga xuddi shu bosqichda (index) o'z savoli yuboriladi — hammada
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

  room.timer = setTimeout(() => reveal(room), sample.time * 1000 + 120);
}

function activeCount(room) {
  let n = 0;
  room.players.forEach((p) => {
    if (p.connected) n++;
  });
  return n;
}

function submitAnswer(room, player, payload) {
  if (room.phase !== 'question' || player.ans) return;
  const q = room.mode === 'individual' ? player.questions[room.index] : room.questions[room.index];
  if (!q || !QT.TYPES[q.type].scored) return;
  const at = Math.min(nowMs(), room.qEnd);
  const frozen = QT.liveScore(q.points, at - room.qStart, q.time * 1000);
  player.ans = { at: at, frozen: frozen, payload: payload };
  send(player.sock, { t: 'ans_ok', frozen: frozen });

  let answered = 0;
  let active = 0;
  room.players.forEach((p) => {
    if (!p.connected) return;
    active++;
    if (p.ans) answered++;
  });
  toHost(room, { t: 'answered', n: answered, total: active });
  // Hamma javob bergan bo'lsa ham vaqt tugagunicha kutamiz — kim tez
  // ishlagan bo'lsa ham, boshqalarga vaqt beriladi, natija birga chiqadi.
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
  // variant bo'yicha umumiy tally (kim nechta X tanladi) ma'nosiz — o'chiriladi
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

  // individual rejimda host har o'quvchining aynan qaysi savoli va natijasi
  // bo'lganini ko'rishi uchun — o'quvchi ekraniga yubormaymiz, faqat hostga
  const playerDetails = individual
    ? board.map((b) => {
        const p = room.players.get(b.pid);
        const q = p && p.questions[room.index];
        return {
          pid: b.pid,
          nick: b.nick,
          avatar: b.avatar,
          rank: b.rank,
          score: b.score,
          questionType: q ? q.type : null,
          questionText: q ? q.text : '',
          answered: p ? p.last.answered : false,
          correct: p ? p.last.correct : false,
          gain: p ? p.last.gain : 0
        };
      })
    : null;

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
  reveal,
  hostNext,
  hostSkip,
  hostPause,
  hostResume,
  finish,
  ranking,
  send,
  activeCount,
  totalQuestions,
  MAX_PLAYERS
};
