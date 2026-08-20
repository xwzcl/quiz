'use strict';
/* =========================================================================
   O'yin xonalari — jonli quiz dvigateli.
   Har savol: 1000 balldan 0 gacha tushadigan hisoblagich.
   Javob belgilangan lahzada ball muzlatiladi; to'g'riligi vaqt tugagach ochiladi.
   ========================================================================= */

const crypto = require('crypto');
const QT = require('../js/qtypes');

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
function createRoom(session, quizRaw) {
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
    total: room.questions.length,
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
  });
  room.index = -1;
  nextQuestion(room);
}

function nextQuestion(room) {
  clearTimeout(room.timer);
  room.index++;
  if (room.index >= room.questions.length) return finish(room);

  const q = room.questions[room.index];
  const isLast = room.index === room.questions.length - 1;
  room.phase = 'question';
  room.qStart = nowMs();
  room.qEnd = room.qStart + q.time * 1000;
  room.players.forEach((p) => (p.ans = null));

  const base = {
    t: 'question',
    index: room.index,
    total: room.questions.length,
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

function activeCount(room) {
  let n = 0;
  room.players.forEach((p) => {
    if (p.connected) n++;
  });
  return n;
}

function submitAnswer(room, player, payload) {
  if (room.phase !== 'question' || player.ans) return;
  const q = room.questions[room.index];
  if (!QT.TYPES[q.type].scored) return;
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

  if (answered >= active && active > 0) {
    clearTimeout(room.timer);
    // hisoblagich 0 ga tushishi ko'rinishi uchun kichik pauza
    room.timer = setTimeout(() => reveal(room), REVEAL_MIN_MS);
  }
}

function reveal(room) {
  if (room.phase !== 'question') return;
  clearTimeout(room.timer);
  room.phase = 'reveal';
  const q = room.questions[room.index];
  const isLast = room.index === room.questions.length - 1;
  const scored = QT.TYPES[q.type].scored;

  const tally = q.type === 'buttons' || q.type === 'checkboxes' ? q.options.map(() => 0) : null;

  room.players.forEach((p) => {
    p.last = { answered: false, correct: false, gain: 0, ratio: 0, frozen: 0, detail: {} };
    if (!scored) return;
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
  const top = board.slice(0, 5);
  let answered = 0;
  let active = 0;
  room.players.forEach((p) => {
    if (!p.connected) return;
    active++;
    if (p.ans) answered++;
  });

  toHost(room, {
    t: 'reveal',
    index: room.index,
    isLast: isLast,
    scored: scored,
    answer: QT.answerView(q),
    tally: tally,
    answered: answered,
    players: active,
    top: top
  });

  room.players.forEach((p) => {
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
  const msg = { t: 'final', ranking: board, title: room.title, total: room.questions.length };
  toHost(room, msg);
  toPlayers(room, msg);
}

function hostNext(room) {
  if (room.phase !== 'reveal') return;
  if (room.index >= room.questions.length - 1) finish(room);
  else nextQuestion(room);
}

function hostSkip(room) {
  if (room.phase === 'question') reveal(room);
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
  finish,
  ranking,
  send,
  activeCount,
  MAX_PLAYERS
};
