'use strict';
/* =========================================================================
   Quizzy Live вЂ” HTTP (statik + API) va WebSocket serveri.
   Ishga tushirish:  npm install  &&  npm start
   ========================================================================= */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

// Oxirgi himoya qatlami: har qanday kutilmagan xato (kod xatosi, kutilmagan
// ma'lumot va h.k.) BUTUN SERVER JARAYONINI yiqitib, shu paytda ishlab
// turgan HAMMA xonani (barcha sinf/o'qituvchilarniki) bir zumda "qotib
// qolgan" holatga tashlab qo'ymasin deb — bu yerda faqat log yozib,
// jarayon davom etadi. Asosiy himoya har bir WS xabarining o'zida (qarang
// sock.on('message')), bu esa shundan qochib ketgan har qanday holat uchun.
process.on('uncaughtException', (e) => {
  console.error('[uncaughtException]', e && e.message, e && e.stack);
});
process.on('unhandledRejection', (e) => {
  console.error('[unhandledRejection]', e && e.message, e && e.stack);
});

const config = require('./config');
const auth = require('./auth');
const ai = require('./ai');
const R = require('./rooms');
const books = require('./books');
const quizzes = require('./quizzes');
const users = require('./users');
const tts = require('./tts');
const avatarFiles = require('./avatars');
const avatarManager = require('./avatarManager');
const telegramBot = require('./telegramBot');
const QB = require('../js/qbank');

/* ------------------------------------------------------------ statik fayl */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json'
  ,'.mp3': 'audio/mpeg'
  ,'.txt': 'text/plain; charset=utf-8'
  ,'.xml': 'application/xml; charset=utf-8'
};

const BLOCKED = [/^server([\\/]|$)/i, /^\.env/i, /\.zip$/i, /^node_modules([\\/]|$)/i, /^\./];

function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath.split('?')[0]).replace(/^\/+/, '');
  if (!rel) rel = 'index.html';
  const full = path.resolve(config.root, rel);
  if (!full.startsWith(config.root)) return send(res, 403, 'text/plain', 'Forbidden');
  const relNorm = path.relative(config.root, full);
  if (BLOCKED.some((re) => re.test(relNorm))) return send(res, 404, 'text/plain', 'Not found');

  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) {
      if (path.extname(full)) return send(res, 404, 'text/plain', 'Not found');
      return serveStatic(req, res, '/index.html');
    }
    const type = MIME[path.extname(full).toLowerCase()] || 'application/octet-stream';
    const isAvatar = /^(avatar)([\\/])/i.test(relNorm);
    const isMp3 = /^(mp3)([\\/])/i.test(relNorm);
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': st.size,
      'Cache-Control':
        rel === 'index.html' || rel.endsWith('.js') || isAvatar
          ? 'no-cache, must-revalidate'
          : isMp3
          ? 'public, max-age=604800'
          : 'public, max-age=300'
    });
    fs.createReadStream(full).pipe(res);
  });
}

function send(res, code, type, body) {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}
function json(res, code, obj) {
  send(res, code, 'application/json; charset=utf-8', JSON.stringify(obj));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('too_large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const s = Buffer.concat(chunks).toString('utf8');
        resolve(s ? JSON.parse(s) : {});
      } catch (e) {
        reject(new Error('bad_json'));
      }
    });
    req.on('error', reject);
  });
}

/* ------------------------------------------------------------- ruhsatlar */
/**
 * Sessiya egasining test tuzishga ruhsati bormi?
 * Adminlar har doim ruhsatli. Supabase o'chirilgan bo'lsa ham to'smaymiz.
 */
async function checkAccess(session) {
  const admin = auth.isAdmin(session.email);
  if (admin) return users.accessState(null, true);
  const row = await users.getUser(session.email);
  return users.accessState(row, false);
}

/** Admin sessiyasini talab qiladi; xato bo'lsa javob yuboradi va null qaytaradi. */
function requireAdmin(res, token) {
  const session = auth.getSession(token);
  if (!session) {
    json(res, 401, { ok: false, error: 'no_session' });
    return null;
  }
  if (!auth.isAdmin(session.email)) {
    json(res, 403, { ok: false, error: 'not_admin' });
    return null;
  }
  return session;
}

/* --------------------------------------------------------------------- API */
async function api(req, res, url) {
  if (req.method === 'OPTIONS') return send(res, 204, 'text/plain', '');

  if (url === '/api/config' && req.method === 'GET') {
    return json(res, 200, {
      ok: true,
      googleClientId: config.google.clientId,
      telegramBotUsername: config.telegram.enabled ? config.telegram.botUsername : '',
      allowDevLogin: config.allowDevLogin,
      ai: ai.providerInfo(),
      tts: tts.info(),
      maxPlayers: R.MAX_PLAYERS
    });
  }

  // Natijalarni ovoz chiqarib e'lon qilish uchun mp3.
  // Kalitlar faqat serverda qoladi, brauzerga chiqmaydi.
  if (url === '/api/tts' && req.method === 'POST') {
    let body;
    try {
      body = await readBody(req, 20e3);
    } catch (e) {
      return json(res, 400, { ok: false, error: 'bad_request' });
    }
    if (!config.tts.enabled) return json(res, 503, { ok: false, error: 'tts_not_configured' });
    try {
      const buf = await tts.speak(body.text, body.voice);
      res.writeHead(200, {
        'Content-Type': 'audio/mpeg',
        'Content-Length': buf.length,
        'Cache-Control': 'no-store'
      });
      return res.end(buf);
    } catch (e) {
      console.error('[tts]', e.message);
      return json(res, 502, { ok: false, error: 'tts_failed' });
    }
  }

  if (url === '/api/books/toc' && req.method === 'GET') {
    try {
      const toc = await books.getToc();
      return json(res, 200, { ok: true, toc: toc });
    } catch (e) {
      console.error('[books.toc]', e.message);
      return json(res, 502, { ok: false, error: 'books_unavailable', detail: String(e.message).slice(0, 200) });
    }
  }

  if (url === '/api/books/yillik-reja' && req.method === 'GET') {
    try {
      const reja = await books.getYillikReja();
      return json(res, 200, { ok: true, reja: reja });
    } catch (e) {
      console.error('[books.yillikReja]', e.message);
      return json(res, 502, { ok: false, error: 'yillik_reja_unavailable', detail: String(e.message).slice(0, 200) });
    }
  }

  if (url === '/api/books/togarak' && req.method === 'GET') {
    try {
      const data = await books.getTogarak();
      return json(res, 200, { ok: true, togarak: data });
    } catch (e) {
      console.error('[books.togarak]', e.message);
      return json(res, 502, { ok: false, error: 'togarak_unavailable', detail: String(e.message).slice(0, 200) });
    }
  }

  if (url === '/api/books/topic-text' && req.method === 'GET') {
    const q = new URL(req.url, 'http://x').searchParams;
    try {
      const out = await books.getTopicText(q.get('file'), q.get('from'), q.get('to'));
      return json(res, 200, { ok: true, title: out.title, text: out.text });
    } catch (e) {
      console.error('[books.topicText]', q.get('file'), q.get('from'), q.get('to'), '->', e.message);
      return json(res, 502, { ok: false, error: 'topic_text_unavailable' });
    }
  }

  if (url === '/api/books/search' && req.method === 'GET') {
    const q = new URL(req.url, 'http://x').searchParams;
    try {
      const min = q.get('min') ? parseInt(q.get('min'), 10) : null;
      const max = q.get('max') ? parseInt(q.get('max'), 10) : null;
      const out = await books.searchInBook(q.get('file'), q.get('query'), min, max);
      return json(res, 200, { ok: true, page: out ? out.page : null, score: out ? out.score : 0 });
    } catch (e) {
      console.error('[books.search]', q.get('file'), q.get('query'), '->', e.message);
      return json(res, 502, { ok: false, error: 'search_unavailable' });
    }
  }

  if (url === '/api/quizzes/save' && req.method === 'POST') {
    let body;
    try {
      body = await readBody(req, 2e6);
    } catch (e) {
      return json(res, 413, { ok: false, error: 'bad_request' });
    }
    const session = auth.getSession(body.token);
    if (!session) return json(res, 401, { ok: false, error: 'no_session' });

    const saveAccess = await checkAccess(session);
    if (!saveAccess.allowed) return json(res, 403, { ok: false, error: 'no_access', access: saveAccess });

    // Individual test bankini brauzerdan olmaymiz — jonli xonadan olamiz,
    // shunda faqat o'z xonasining egasi o'z testini saqlaydi.
    let bank = null;
    let slotTemplate = body.slotTemplate;
    if (body.code) {
      const room = R.getRoom(body.code);
      if (!room || room.hostSub !== session.sub) return json(res, 403, { ok: false, error: 'not_your_room' });
      if (room.savedSlug) {
        // Test allaqachon saqlangan — lekin host shu xonada savol
        // o'chirgan/AI'dan qo'shgan bo'lishi mumkin (bular faqat XOTIRADA,
        // bazaga darhol yozilmaydi). Shu bosishda joriy bank BAZADAGI
        // yozuvga qayta yoziladi (havola/slug o'zgarmaydi).
        if (room.deck && room.deck.bank) {
          try {
            await quizzes.updateQuiz(room.savedSlug, { bank: room.deck.bank, slotTemplate: room.slotTemplate });
          } catch (e) {
            console.error('[quizzes.save] bankni yangilab bo\'lmadi:', e.message);
            return json(res, 502, { ok: false, error: 'save_failed' });
          }
        }
        return json(res, 200, { ok: true, slug: room.savedSlug, already: true, updated: true });
      }
      if (room.deck && room.deck.bank) {
        bank = room.deck.bank;
        slotTemplate = room.slotTemplate;
      }
    } else if (body.mode === 'individual' && body.bank && typeof body.bank === 'object') {
      // JSON orqali Individual bank yuklanganda (xona ochilmasdan oldin ham)
      // ruxsatli host testini bevosita saqlay oladi.
      bank = body.bank;
    }

    const saveMode = body.mode === 'individual' ? 'individual' : 'fixed';
    const saveBookFile = body.bookFile || (body.bookTopic ? body.bookTopic.file : null);
    const savePageFrom = body.pageFrom != null ? body.pageFrom : body.bookTopic ? body.bookTopic.from : null;
    const savePageTo = body.pageTo != null ? body.pageTo : body.bookTopic ? body.bookTopic.to : null;
    // Kitobdan/Yillik reja/To'garak'dan har GENERATSIYADA (masalan
    // o'qituvchi shu darsni qaytadan sinab ko'rganda) YANGI xona ochiladi,
    // shuning uchun `room.savedSlug` bo'sh bo'ladi va bu joyga qadar
    // avtomatik chaqiriladi. Aynan shu kitob bet oralig'i uchun test
    // ALLAQACHON bor bo'lsa (kim saqlagani farqsiz — o'qituvchi yoki
    // tashqi API) — yangi (deyarli bir xil) nusxa YARATMASDAN, mavjud
    // havolani qaytaramiz (qarang quizzes.findExisting).
    if (saveBookFile && savePageFrom != null) {
      try {
        const existing = await quizzes.findExisting({ mode: saveMode, bookFile: saveBookFile, pageFrom: savePageFrom, pageTo: savePageTo });
        if (existing) {
          if (body.code) {
            const room = R.getRoom(body.code);
            if (room) room.savedSlug = existing.slug;
          }
          return json(res, 200, { ok: true, slug: existing.slug, reused: true });
        }
      } catch (e) {
        console.error('[quizzes.save] findExisting', e.message);
      }
    }

    try {
      const row = await quizzes.saveQuiz({
        mode: saveMode,
        title: body.title,
        grade: parseInt(body.grade, 10),
        subject: body.subject,
        topic: body.bookTopic ? body.bookTopic.title : body.topic,
        bookTitle: body.bookTopic ? body.bookTopic.file : body.bookTitle,
        bookFile: saveBookFile,
        pageFrom: savePageFrom,
        pageTo: savePageTo,
        source: body.source,
        teacherEmail: session.email,
        questions: body.questions,
        topicId: body.topicId,
        slotTemplate: slotTemplate,
        bank: bank
      });
      if (body.code) {
        const room = R.getRoom(body.code);
        if (room) room.savedSlug = row.slug; // ikki marta saqlanmasin
      }
      return json(res, 200, { ok: true, slug: row.slug });
    } catch (e) {
      console.error('[quizzes.save]', e.message);
      return json(res, 502, { ok: false, error: 'save_failed' });
    }
  }

  if (url === '/api/quizzes/list' && req.method === 'GET') {
    const q = new URL(req.url, 'http://x').searchParams;
    try {
      const grade = q.get('grade') ? parseInt(q.get('grade'), 10) : null;
      const session = auth.getSession(q.get('token'));
      const resData = await quizzes.listQuizzes({ grade: grade, subject: q.get('subject') });
      const list = Array.isArray(resData) ? resData : (resData && resData.list) || [];
      const dbPaused = !!(resData && resData.dbPaused);
      list.forEach((row) => {
        row.canDelete = !!session && (auth.isAdmin(session.email) || String(row.teacher_email || '').toLowerCase() === session.email);
      });
      return json(res, 200, { ok: true, quizzes: list, dbPaused: dbPaused });
    } catch (e) {
      console.error('[quizzes.list]', e.message);
      return json(res, 200, { ok: true, quizzes: [] });
    }
  }

  if (url === '/api/quizzes/delete' && req.method === 'POST') {
    let body;
    try { body = await readBody(req, 20e3); } catch (e) { return json(res, 400, { ok: false, error: 'bad_request' }); }
    const session = auth.getSession(body.token);
    if (!session) return json(res, 401, { ok: false, error: 'no_session' });
    try {
      const row = await quizzes.getBySlug(body.slug);
      if (!row) return json(res, 404, { ok: false, error: 'not_found' });
      const owner = String(row.teacher_email || '').toLowerCase() === session.email;
      if (!owner && !auth.isAdmin(session.email)) return json(res, 403, { ok: false, error: 'not_allowed' });
      await quizzes.removeQuiz(body.slug);
      return json(res, 200, { ok: true });
    } catch (e) { return json(res, 502, { ok: false, error: 'delete_failed' }); }
  }

  /* Belgilangan testlarni birdan o'chirish (adminda mavzu bo'yicha tozalash).
     Egalik sharti so'rovning o'ziga qo'shiladi: admin bo'lmagan foydalanuvchi
     ro'yxatga boshqaning testini qo'shib yuborsa ham u o'chmaydi. */
  if (url === '/api/quizzes/bulk-delete' && req.method === 'POST') {
    let body;
    try { body = await readBody(req, 60e3); } catch (e) { return json(res, 400, { ok: false, error: 'bad_request' }); }
    const session = auth.getSession(body.token);
    if (!session) return json(res, 401, { ok: false, error: 'no_session' });
    const slugs = Array.isArray(body.slugs) ? body.slugs : [];
    if (!slugs.length) return json(res, 400, { ok: false, error: 'no_slugs' });
    try {
      const owner = auth.isAdmin(session.email) ? null : session.email;
      const removed = await quizzes.removeQuizzes(slugs, owner);
      return json(res, 200, { ok: true, removed: removed, asked: slugs.length });
    } catch (e) {
      console.error('[quizzes.bulkDelete]', e.message);
      return json(res, 502, { ok: false, error: 'delete_failed' });
    }
  }

  /* Saqlangan testni tahrirlash: nomi/sinfi/fani/mavzusi va (oddiy rejimda)
     savollari. Havola (slug) o'zgarmaydi — tarqatilgan link ishlab turadi. */
  if (url === '/api/quizzes/update' && req.method === 'POST') {
    let body;
    try { body = await readBody(req, 2e6); } catch (e) { return json(res, 413, { ok: false, error: 'bad_request' }); }
    const session = auth.getSession(body.token);
    if (!session) return json(res, 401, { ok: false, error: 'no_session' });
    try {
      const row = await quizzes.getBySlug(body.slug);
      if (!row) return json(res, 404, { ok: false, error: 'not_found' });
      const owner = String(row.teacher_email || '').toLowerCase() === session.email;
      if (!owner && !auth.isAdmin(session.email)) return json(res, 403, { ok: false, error: 'not_allowed' });
      const saved = await quizzes.updateQuiz(body.slug, body);
      return json(res, 200, {
        ok: true,
        quiz: saved && {
          slug: saved.slug, mode: saved.mode, title: saved.title, grade: saved.grade,
          subject: saved.subject, topic: saved.topic, book_title: saved.book_title,
          teacher_email: saved.teacher_email, created_at: saved.created_at
        }
      });
    } catch (e) {
      const msg = String(e.message || 'update_failed');
      // Foydalanuvchi xatosi (bo'sh nom, savolsiz, individual test) — 400.
      const bad = ['bad_title', 'no_questions', 'nothing_to_update', 'individual_no_edit', 'bad_slug'].indexOf(msg) >= 0;
      if (!bad) console.error('[quizzes.update]', msg);
      return json(res, bad ? 400 : 502, { ok: false, error: bad ? msg : 'update_failed' });
    }
  }

  if (url === '/api/music' && req.method === 'GET') {
    const dir = path.join(config.root, 'mp3');
    try {
      const tracks = fs.readdirSync(dir).filter((name) => /\.mp3$/i.test(name)).map((name) => '/mp3/' + encodeURIComponent(name));
      return json(res, 200, { ok: true, tracks: tracks });
    } catch (e) { return json(res, 200, { ok: true, tracks: [] }); }
  }

  // Avatar rasmlari: loyiha ildizidagi `avatar/` papkasi. Papka bo'lmasa yoki
  // bo'sh bo'lsa bo'sh ro'yxat qaytadi va mijoz ichki SVG avatarlarga qaytadi.
  if (url === '/api/avatars' && req.method === 'GET') {
    return json(res, 200, { ok: true, avatars: avatarFiles.list() });
  }

  // Admin: Avatarlar ro'yxatini boshqarish
  if (url === '/api/admin/avatars' && req.method === 'GET') {
    const token = new URL(req.url, 'http://x').searchParams.get('token');
    if (!requireAdmin(res, token)) return;
    return json(res, 200, { ok: true, avatars: avatarFiles.list() });
  }

  // Admin: Avatarni o'chirish
  if (url === '/api/admin/avatars/delete' && req.method === 'POST') {
    let body;
    try {
      body = await readBody(req, 1e5);
    } catch (e) {
      return json(res, 400, { ok: false, error: 'bad_request' });
    }
    if (!requireAdmin(res, body && body.token)) return;
    const filename = body && body.filename;
    if (!filename) return json(res, 400, { ok: false, error: 'bad_filename' });
    try {
      await avatarManager.deleteAvatar(filename);
      return json(res, 200, { ok: true, deleted: filename });
    } catch (e) {
      return json(res, 500, { ok: false, error: e.message });
    }
  }

  // Admin: Avatarni tahrirlash (nomini va/yoki rasmini o'zgartirish)
  if (url === '/api/admin/avatars/edit' && req.method === 'POST') {
    let body;
    try {
      body = await readBody(req, 1e7); // 10MB (rasm ham bo'lishi mumkin)
    } catch (e) {
      return json(res, 400, { ok: false, error: 'bad_request' });
    }
    if (!requireAdmin(res, body && body.token)) return;
    const { filename, label, dataBase64, mode } = body || {};
    if (!filename || (!label && !dataBase64)) return json(res, 400, { ok: false, error: 'missing_params' });
    try {
      if (dataBase64) {
        const buffer = Buffer.from(dataBase64.replace(/^data:image\/[a-z0-9+]+;base64,/, ''), 'base64');
        const updated = await avatarManager.replaceAvatar({ filename, buffer, label, mode: mode || 'orig' });
        return json(res, 200, { ok: true, filename, label: updated.label, avatar: updated });
      }
      const resEdit = await avatarManager.editAvatarLabel(filename, label);
      return json(res, 200, { ok: true, filename, label, gitSynced: resEdit && resEdit.gitSynced, gitError: resEdit && resEdit.gitError });
    } catch (e) {
      return json(res, 500, { ok: false, error: e.message });
    }
  }

  // Admin: Saytdan to'g'ridan-to'g'ri avatar yuklash
  if (url === '/api/admin/avatars/upload' && req.method === 'POST') {
    let body;
    try {
      body = await readBody(req, 1e7); // 10MB
    } catch (e) {
      return json(res, 400, { ok: false, error: 'bad_request' });
    }
    if (!requireAdmin(res, body && body.token)) return;
    const { dataBase64, label, mode } = body || {};
    if (!dataBase64 || !label) return json(res, 400, { ok: false, error: 'missing_params' });
    try {
      const buffer = Buffer.from(dataBase64.replace(/^data:image\/[a-z0-9+]+;base64,/, ''), 'base64');
      const created = await avatarManager.addAvatar({ buffer, label, mode: mode || 'orig' });
      return json(res, 200, { ok: true, avatar: created });
    } catch (e) {
      return json(res, 500, { ok: false, error: e.message });
    }
  }

  if (url.indexOf('/api/quizzes/') === 0 && req.method === 'GET') {
    const slug = url.slice('/api/quizzes/'.length);
    try {
      const row = await quizzes.getBySlug(slug);
      if (!row) return json(res, 404, { ok: false, error: 'not_found' });
      // Savollar banki brauzerga yuborilmaydi (ko'chirib olinmasligi uchun) вЂ”
      // faqat bank borligi haqidagi belgi ketadi.
      const safe = Object.assign({}, row);
      if (safe.questions && !Array.isArray(safe.questions)) {
        safe.hasBank = !!quizzes.bankOf(row);
        delete safe.questions;
      }
      return json(res, 200, { ok: true, quiz: safe });
    } catch (e) {
      return json(res, 502, { ok: false, error: 'load_failed' });
    }
  }

  if (url === '/api/auth/google' && req.method === 'POST') {
    let body;
    try {
      body = await readBody(req, 200e3);
    } catch (e) {
      return json(res, 400, { ok: false, error: 'bad_request' });
    }
    try {
      const profile = await auth.verifyGoogleIdToken(body.idToken);
      if (!auth.isAllowed(profile.email)) return json(res, 403, { ok: false, error: 'not_allowed' });
      const s = auth.createSession(profile);
      users.upsertUser(profile); // fon rejimida, kirishni to'sib qo'ymaydi
      return json(res, 200, {
        ok: true,
        session: { token: s.token, name: s.name, email: s.email, picture: s.picture }
      });
    } catch (e) {
      const msg = String(e.message || 'auth_failed');
      const code = msg === 'google_not_configured' ? 503 : 401;
      return json(res, code, { ok: false, error: msg });
    }
  }

  if (url === '/api/auth/telegram' && req.method === 'POST') {
    let body;
    try {
      body = await readBody(req, 20e3);
    } catch (e) {
      return json(res, 400, { ok: false, error: 'bad_request' });
    }
    try {
      const profile = auth.verifyTelegramAuth(body);
      if (!auth.isAllowed(profile.email)) return json(res, 403, { ok: false, error: 'not_allowed' });
      const s = auth.createSession(profile);
      users.upsertUser(profile); // fon rejimida, kirishni to'sib qo'ymaydi
      return json(res, 200, {
        ok: true,
        session: { token: s.token, name: s.name, email: s.email, picture: s.picture }
      });
    } catch (e) {
      const msg = String(e.message || 'auth_failed');
      const code = msg === 'telegram_not_configured' ? 503 : 401;
      return json(res, code, { ok: false, error: msg });
    }
  }

  // Telegram bot (@quizaiuzbot) — barcha yangilanishlar shu yerga keladi
  // (qarang server/telegramBot.js -> registerWebhook). Soxta so'rovlarni
  // (bot tokenini bilmagan holda yuborilgan) ushlab qolish uchun Telegram
  // o'zi qo'shadigan maxfiy header tekshiriladi.
  if (url === '/api/telegram/webhook' && req.method === 'POST') {
    if (!config.telegram.enabled) return json(res, 503, { ok: false, error: 'telegram_not_configured' });
    const secret = req.headers['x-telegram-bot-api-secret-token'];
    if (secret !== telegramBot.webhookSecret()) return json(res, 401, { ok: false, error: 'bad_secret' });
    let body;
    try {
      body = await readBody(req, 1e6);
    } catch (e) {
      return json(res, 200, { ok: true }); // Telegram qayta yubormasin uchun 200 qaytariladi
    }
    telegramBot.handleUpdate(body); // fon rejimida — Telegram javobni tez kutadi
    return json(res, 200, { ok: true });
  }

  if (url === '/api/auth/dev' && req.method === 'POST') {
    if (!config.allowDevLogin) return json(res, 403, { ok: false, error: 'dev_login_disabled' });
    let body;
    try {
      body = await readBody(req, 20e3);
    } catch (e) {
      return json(res, 400, { ok: false, error: 'bad_request' });
    }
    const name = String(body.name || '').trim().slice(0, 40) || 'Test Host';
    const email = String(body.email || '').trim().toLowerCase().slice(0, 80) || 'dev@localhost';
    const s = auth.createSession({ sub: 'dev:' + email, name: name, email: email, picture: '' });
    return json(res, 200, { ok: true, dev: true, session: { token: s.token, name: s.name, email: s.email, picture: '' } });
  }

  if (url === '/api/auth/logout' && req.method === 'POST') {
    let body = {};
    try {
      body = await readBody(req, 20e3);
    } catch (e) {}
    auth.dropSession(body.token);
    return json(res, 200, { ok: true });
  }

  if (url === '/api/ai/generate' && req.method === 'POST') {
    let body;
    try {
      body = await readBody(req, 25e6);
    } catch (e) {
      return json(res, 413, { ok: false, error: e.message === 'too_large' ? 'file_too_large' : 'bad_request' });
    }
    const session = auth.getSession(body.token);
    if (!session) return json(res, 401, { ok: false, error: 'no_session' });
    if (!config.ai.enabled) return json(res, 503, { ok: false, error: 'ai_not_configured' });

    // Ruhsat tekshiruvi — sinov kvotasi tugagan yoki muddati o'tgan
    // foydalanuvchi yangi test tuza olmaydi.
    const access = await checkAccess(session);
    if (!access.allowed) return json(res, 403, { ok: false, error: 'no_access', access: access });

    const mode = ['topic', 'text', 'pdf'].indexOf(body.mode) >= 0 ? body.mode : 'topic';
    const opts = {
      mode: mode,
      topic: String(body.topic || '').slice(0, 300),
      title: String(body.title || '').slice(0, 200),
      text: String(body.text || '').slice(0, 120000),
      pdf: typeof body.pdf === 'string' ? body.pdf : '',
      count: Math.max(1, Math.min(20, parseInt(body.count, 10) || 6)),
      lang: ['uz', 'ru', 'en'].indexOf(body.lang) >= 0 ? body.lang : 'uz',
      types: Array.isArray(body.types) ? body.types : null,
      time: Math.max(5, Math.min(120, parseInt(body.time, 10) || 20))
    };
    // Kitobdan/Yillik reja/To'garak/Matn'dan FIXED test tuzganda: 7-buttons
    // + checkboxes/type/match MAHALLIY yasaladigan shablon (individual
    // testdagi kabi) — faqat "text" rejimida (haqiqiy manba matni bor
    // holatda) va o'qituvchi shablonni o'zgartirgan/tasdiqlagan bo'lsa.
    const ALLOWED_SLOTS = ['buttons', 'checkboxes', 'type', 'match'];
    const slotTemplate =
      mode === 'text' && Array.isArray(body.slotTemplate) && body.slotTemplate.length
        ? body.slotTemplate.filter((t) => ALLOWED_SLOTS.indexOf(t) >= 0).slice(0, 20)
        : null;
    if (mode === 'topic' && !opts.topic) return json(res, 400, { ok: false, error: 'no_topic' });
    if (mode === 'text' && opts.text.replace(/\s+/g, ' ').trim().length < 120)
      return json(res, 400, { ok: false, error: 'text_too_short' });
    if (mode === 'pdf' && !opts.pdf && opts.text.length < 120)
      return json(res, 400, { ok: false, error: 'no_pdf' });
    if (mode === 'pdf' && opts.pdf && !config.ai.supportsPdfNative && opts.text.length < 120)
      return json(res, 400, { ok: false, error: 'pdf_unsupported_provider' });
    if (mode === 'pdf' && !config.ai.supportsPdfNative) opts.pdf = '';

    // "Yana savol qo'shish" tugmasi: ro'yxatda allaqachon bor savollar
    // matni yuboriladi — AI ularni TAKRORLAMASLIGI uchun. Bu holatda
    // shablon (7/8-buttons+checkbox/type/match) qayta TO'LIQ yasalmaydi —
    // aks holda butun to'plam qayta chiqib, ro'yxatga takror qo'shilardi.
    // Shuning uchun faqat "buttons" turida kichik qo'shimcha so'raladi.
    const isMore = Array.isArray(body.exclude) && body.exclude.length > 0;
    if (isMore) {
      const asked = body.exclude
        .slice(0, 40)
        .map((s) => '- ' + String(s || '').slice(0, 160))
        .join('\n');
      opts.variantNote =
        'Quyidagilar ro\'yxatda allaqachon bor — imkon qadar boshqa (yangi) savol tuz:\n' + asked +
        '\nAgar mavzu doirasida chindan ham boshqa savol topa olmasang, yuqoridagilardan biriga ' +
        "o'xshash/deyarli bir xil savol qaytarish ham mumkin — bo'sh javob qaytarma, hech bo'lmasa " +
        "so'ralgan sondan bittasini bergin.";
      if (slotTemplate) opts.types = ['buttons'];
      // "Yana savol qo'shish": manba (masalan "amaliy mashg'ulot" kabi
      // nazariyasi kam mavzu) allaqachon deyarli tugatilgan bo'lishi mumkin —
      // qat'iy rejimda (faqat manba matnidan) yangi, TAKRORLANMAGAN savol
      // topa olmay "empty_result" qaytarardi. Shu so'rovda mavzu doirasida
      // (darslik darajasida) kengaytirishga ruxsat beramiz — birinchi navbatda
      // AYNI shu mavzuda ko'proq harakat qilsin, mavzudan chetga chiqmasin.
      opts.allowBeyond = true;
    }

    // Yillik reja/To'garak darsining "asosiy_tushunchalar" (majburiy tayanch
    // tushunchalar) ro'yxati bo'lsa — AI'ga aniq ko'rsatma sifatida beriladi,
    // savollar shu tushunchalarga urg'u bersin (darsning "yangi bilim"
    // qismi aynan shu — mashq/eslatma emas, asosiy nazariya).
    if (Array.isArray(body.requiredConcepts) && body.requiredConcepts.length) {
      const concepts = body.requiredConcepts
        .slice(0, 15)
        .map((s) => String(s || '').slice(0, 160))
        .filter(Boolean);
      if (concepts.length) {
        const note =
          "Bu darsning asosiy (majburiy) tushunchalari: " + concepts.join(', ') +
          ". Savollarning katta qismi aynan shu tushunchalarga asoslangan bo'lsin.";
        opts.variantNote = opts.variantNote ? opts.variantNote + '\n' + note : note;
      }
    }

    try {
      const out = slotTemplate && !isMore ? await ai.generateFilledTemplated(opts, slotTemplate) : await ai.generateFilled(opts);
      if (!out.questions.length && !out.final) return json(res, 502, { ok: false, error: 'empty_result' });
      // Muvaffaqiyatli generatsiya — sinov kvotasidan bittasi yechiladi.
      let left = access.remaining;
      if (access.level === 'trial' && !access.admin) {
        await users.consumeQuota(session.email);
        left = Math.max(0, (access.remaining || 0) - 1);
      }
      return json(res, 200, {
        ok: true,
        title: out.title,
        questions: out.questions,
        final: out.final,
        access: Object.assign({}, access, { remaining: left })
      });
    } catch (e) {
      console.error('[ai]', e.message);
      return json(res, 502, { ok: false, error: 'ai_failed', detail: String(e.message).slice(0, 200) });
    }
  }

  /* ================================================== TASHQI (shaxsiy) API
     Boshqa saytdan (login/kvota talab qilinmasdan) bitta so'rov bilan test
     tuzish va saqlash: AI generatsiya + saqlash birlashtirilgan, natijada
     tayyor test havolasi (`/t/<slug>`) qaytadi. Faqat EXTERNAL_API_KEY
     bilan (Bearer) chaqiriladi — boshqalarga tarqatilmaydi, faqat shaxsiy
     ishlatish uchun, kvota tekshirilmaydi. */
  if (url === '/api/external/create-quiz' && req.method === 'POST') {
    if (!config.externalApiKey) return json(res, 503, { ok: false, error: 'external_api_disabled' });
    const auth2 = String(req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').trim();
    if (!auth2 || auth2 !== config.externalApiKey) return json(res, 401, { ok: false, error: 'bad_key' });
    if (!config.ai.enabled) return json(res, 503, { ok: false, error: 'ai_not_configured' });

    let body;
    try {
      body = await readBody(req, 500e3);
    } catch (e) {
      return json(res, 413, { ok: false, error: 'bad_request' });
    }

    const testMode = body.testMode === 'individual' ? 'individual' : 'fixed';
    // 'book': navoiy-ai o'zi bilgan aniq kitob fayli + bet oralig'idan
    // HAQIQIY kitob matnini serverning o'zi (books.getTopicText) olib
    // keladi — chaqiruvchi matnni o'zi yubormaydi, faqat qaysi bet ekanini
    // ko'rsatadi. Natijada AI kitob matnidan tuzadi ('topic'dagi kabi o'z
    // bilimidan emas), va saqlanganda "Manba: Kitobdan" bo'lib chiqadi.
    // 'yillik': chaqiruvchi bookFile/pageFrom/pageTo hisoblamaydi ham —
    // FAQAT sinf+fan+dars nomini beradi, serverning o'zi (xuddi saytda
    // o'qituvchi "Yillik reja"dan qo'lda tanlaganidek) kitob faylini va
    // aniq bet oralig'ini topadi (books.resolveYillikLesson). Bu
    // chaqiruvchi tomonida bet hisoblashda xato qilish ehtimolini yo'q
    // qiladi — natija qo'lda tuzilgan test bilan bir xil aniqlikda bo'ladi.
    const isYillikLookup = body.mode === 'yillik';
    const srcMode = body.mode === 'book' || isYillikLookup ? 'book' : body.mode === 'text' ? 'text' : 'topic';
    const topic = String(body.topic || '').slice(0, 300);
    const title = String(body.title || '').slice(0, 200);
    let text = String(body.text || '').slice(0, 120000);
    let bookFile = String(body.bookFile || '').slice(0, 120);
    let pageFrom = parseInt(body.pageFrom, 10);
    let pageTo = parseInt(body.pageTo, 10);
    const grade = parseInt(body.grade, 10);
    let bookTitle = '';
    if (srcMode === 'topic' && !topic) return json(res, 400, { ok: false, error: 'no_topic' });
    if (srcMode === 'text' && text.replace(/\s+/g, ' ').trim().length < 120)
      return json(res, 400, { ok: false, error: 'text_too_short' });
    if (isYillikLookup && (!body.subject || !Number.isFinite(grade) || !topic))
      return json(res, 400, { ok: false, error: 'bad_yillik_lookup' });
    if (srcMode === 'book' && !isYillikLookup && (!bookFile || !Number.isFinite(pageFrom)))
      return json(res, 400, { ok: false, error: 'bad_book_range' });
    // Navoiy o'z tomonida "yillik reja"/"to'garak" dan chaqirayotganini
    // bilsa, shuni ANIQ ko'rsatishi mumkin (`source:'yillik'`/`'togarak'`) —
    // shunda saqlangan test saytdagi xuddi shu manbadan tuzilgan testlar
    // bilan bir xil belgilanadi ("Saqlangan testlar"da tegishli bo'limda
    // ham ko'rinadi).
    const saveSource =
      isYillikLookup ? 'yillik' : srcMode === 'book' && ['yillik', 'togarak'].indexOf(body.source) >= 0 ? body.source : srcMode;
    let effFrom = pageFrom;
    let effTo = Number.isFinite(pageTo) ? pageTo : undefined;
    if (isYillikLookup) {
      let lesson = null;
      try {
        lesson = await books.resolveYillikLesson(body.subject, grade, topic);
      } catch (e) {
        console.error('[external.create-quiz] resolveYillikLesson', e.message);
      }
      if (!lesson) return json(res, 404, { ok: false, error: 'lesson_not_found' });
      bookFile = lesson.bookFile;
      effFrom = lesson.from;
      effTo = lesson.to == null ? undefined : lesson.to;
    } else if (srcMode === 'book' && (title || topic)) {
      // Chaqiruvchi yuborgan bet oralig'i ko'pincha KENGROQ bo'ladi (o'sha
      // oraliqda qo'shni mavzu ham bo'lishi mumkin) — TOC'dagi mos band
      // (agar dars nomi ichida topilsa) ANIQROQ (tor) oraliq beradi, shuni
      // ustunlik bilan ishlatamiz. Topilmasa — berilgan oraliqning o'zi
      // ishlatiladi (avvalgidek).
      try {
        const refined = await books.findTopicPageRange(bookFile, title || topic);
        if (refined) {
          effFrom = refined.from;
          effTo = refined.to == null ? undefined : refined.to;
        }
      } catch (e) {}
    }
    // getTopicText o'zi ichida bet oralig'ini kamida 1 betga to'g'irlaydi
    // (pageTo pageFrom'dan katta bo'lmasa ham) — "Manba"da HAQIQIY
    // o'qilgan oraliq ko'rinishi uchun saqlashda ham shu to'g'irlangan
    // qiymatni ishlatamiz, so'rovdagi xom (masalan pageFrom bilan teng)
    // qiymatni emas.
    let pageToSave = Number.isFinite(effTo) ? Math.max(effTo, effFrom + 1) : null;
    if (srcMode === 'book') {
      try {
        const bookText = await books.getTopicText(bookFile, effFrom, effTo);
        text = bookText.text;
        bookTitle = bookText.title || '';
      } catch (e) {
        console.error('[external.create-quiz] book fetch', e.message);
        return json(res, 502, { ok: false, error: 'book_unavailable', detail: String(e.message).slice(0, 200) });
      }
      if (text.replace(/\s+/g, ' ').trim().length < 120) return json(res, 400, { ok: false, error: 'text_too_short' });
    }

    // Saytning o'zida "Yillik reja"/"Kitobdan" orqali saqlangan testlar
    // "Saqlangan testlar" ro'yxatida "<sinf>-sinf: <mavzu> (<bet>-bet)"
    // ko'rinishida chiqadi — tashqi API orqali saqlanganda ham xuddi shu
    // formatga moslashtiramiz, aks holda ikkalasi ro'yxatda turlicha
    // ko'rinib, izlash/aniqlash qiyinlashardi.
    let topicForSave = topic || title;
    if (srcMode === 'book' && topicForSave) {
      const betLabel = Number.isFinite(pageToSave) && pageToSave - 1 > effFrom ? effFrom + '–' + (pageToSave - 1) : String(effFrom);
      topicForSave = (Number.isFinite(grade) ? grade + '-sinf: ' : '') + topicForSave + ' (' + betLabel + '-bet)';
    }

    // AI generatsiya funksiyalari faqat 'topic'/boshqa (matnga asoslangan)
    // farqini biladi — 'book' uchun matn allaqachon yuqorida olib kelingan,
    // shuning uchun AI'ga 'text' sifatida uzatiladi. `source: 'book'`
    // faqat saqlash/"Manba" ko'rsatish uchun saqlanib qoladi.
    const aiMode = srcMode === 'book' ? 'text' : srcMode;

    // Navoiy AYNI shu kitob bet oralig'i (yoki mavzu) uchun ilgari ham
    // so'rov yuborgan bo'lishi mumkin (masalan video qayta ishlanganda) —
    // bunda YANGI nusxa yaratmasdan, avval saqlangan test havolasini
    // qaytaramiz (AI ham qayta chaqirilmaydi).
    try {
      const existing = await quizzes.findExisting({
        mode: testMode,
        teacherEmail: 'api@quizai.uz',
        bookFile: srcMode === 'book' ? bookFile : '',
        pageFrom: srcMode === 'book' ? effFrom : null,
        pageTo: srcMode === 'book' ? pageToSave : null,
        subject: body.subject,
        topic: topic || title
      });
      if (existing) {
        return json(res, 200, { ok: true, slug: existing.slug, link: config.siteUrl + '/t/' + existing.slug, title: existing.title, reused: true });
      }
    } catch (e) {
      console.error('[external.create-quiz] findExisting', e.message);
    }

    try {
      if (testMode === 'individual') {
        // Individual (har o'quvchiga o'z tartibida) test: bir marta AI
        // generatsiya qilib SAQLAYDI — havola qayta ochilganda AYNAN SHU
        // bank ishlatiladi, har safar qayta generatsiya QILINMAYDI
        // (masalan video tagiga qo'yilib, ko'p marta ochiladigan havola
        // uchun kerak).
        const source =
          aiMode === 'text' ? { mode: 'text', text: text, title: title || topic || '' } : { mode: 'topic', topic: topic };
        const bank = await ai.generateIndividualBank(source, ['uz', 'ru', 'en'].indexOf(body.lang) >= 0 ? body.lang : 'uz');
        const row = await quizzes.saveQuiz({
          mode: 'individual',
          title: title || topic || bookTitle || 'Individual test',
          grade: grade,
          subject: body.subject,
          topic: topicForSave || bookTitle,
          bookTitle: bookTitle,
          bookFile: srcMode === 'book' ? bookFile : '',
          pageFrom: srcMode === 'book' ? effFrom : null,
          pageTo: srcMode === 'book' ? pageToSave : null,
          source: saveSource,
          teacherEmail: 'api@quizai.uz',
          bank: bank,
          slotTemplate: QB.SLOT_TEMPLATE
        });
        return json(res, 200, {
          ok: true,
          slug: row.slug,
          link: config.siteUrl + '/t/' + row.slug,
          title: row.title
        });
      }

      const opts = {
        mode: aiMode,
        topic: topic,
        title: title,
        text: text,
        pdf: '',
        lang: ['uz', 'ru', 'en'].indexOf(body.lang) >= 0 ? body.lang : 'uz',
        time: Math.max(5, Math.min(120, parseInt(body.time, 10) || 20))
      };
      // MUHIM: bu yerda avval `ai.generateFilled(opts)` ishlatilardi — u
      // "buttons"dan tashqari turlarni (type/checkboxes) va "final"
      // (moslashtirish) savolini TO'G'RIDAN-TO'G'RI AI'dan, IKKITA MUSTAQIL
      // PARALLEL so'rovdan (manba+mavzu) olardi. Bu ikki so'rov bir-birini
      // KO'RMAYDI, shuning uchun bir xil atama/tushunchani ikki xil (ba'zan
      // bir-biriga ZID) tarzda ta'riflashi mumkin edi — masalan bitta savolda
      // "X = pasaytirish" deb, "final" moslashtirishda "X = sekinlashtirish"
      // deb yozib qo'yishi (aynan shu turdagi xato haqiqiy testda topilgan).
      // Saytning o'z "Test yaratish" oqimi buni allaqachon
      // `generateFilledTemplated` bilan hal qilgan: AI'dan FAQAT "buttons"
      // so'raladi, checkbox/type/match esa O'SHA BUTTONS matnidan MAHALLIY
      // (kodda, so'zma-so'z) yasaladi — demak ziddiyat FIZIK jihatdan
      // mumkin emas. Tashqi API ham endi AYNAN shu xavfsiz yo'ldan foydalanadi.
      const out = await ai.generateFilledTemplated(opts, QB.SLOT_TEMPLATE);
      if (!out.questions.length) return json(res, 502, { ok: false, error: 'empty_result' });
      const row = await quizzes.saveQuiz({
        mode: 'fixed',
        title: title || out.title || topic || bookTitle,
        grade: grade,
        subject: body.subject,
        topic: topicForSave || out.title || bookTitle,
        bookTitle: bookTitle,
        bookFile: srcMode === 'book' ? bookFile : '',
        pageFrom: srcMode === 'book' ? effFrom : null,
        pageTo: srcMode === 'book' ? pageToSave : null,
        source: saveSource,
        teacherEmail: 'api@quizai.uz',
        questions: out.questions
      });
      return json(res, 200, {
        ok: true,
        slug: row.slug,
        link: config.siteUrl + '/t/' + row.slug,
        title: out.title,
        count: out.questions.length
      });
    } catch (e) {
      console.error('[external.create-quiz]', e.message, e.detail || '');
      return json(res, 502, { ok: false, error: 'ai_failed', detail: String(e.message).slice(0, 200) });
    }
  }

  /* ==================================================== MEN (ruhsat holati) */
  if (url === '/api/me' && req.method === 'GET') {
    const token = new URL(req.url, 'http://x').searchParams.get('token');
    const session = auth.getSession(token);
    if (!session) return json(res, 401, { ok: false, error: 'no_session' });
    const access = await checkAccess(session);
    return json(res, 200, {
      ok: true,
      email: session.email,
      name: session.name,
      isAdmin: auth.isAdmin(session.email),
      access: access
    });
  }

  /* ========================================================= ADMIN PANEL */
  // Bir martalik texnik xizmat: eski saqlangan testlardagi "subject"
  // maydonini kichik harfga tekislaydi (qarang quizzes.normalizeSubjectCase)
  // — "Saqlangan testlar" fan filtridagi "Informatika"/"informatika" kabi
  // dublikat bandlarni birlashtiradi. Xavfsiz — bir necha marta chaqirilsa
  // ham hech narsani buzmaydi (allaqachon kichik bo'lganlarga tegmaydi).
  if (url === '/api/admin/normalize-subjects' && req.method === 'POST') {
    let body;
    try {
      body = await readBody(req, 5e3);
    } catch (e) {
      body = {};
    }
    if (!requireAdmin(res, body.token)) return;
    try {
      const result = await quizzes.normalizeSubjectCase();
      return json(res, 200, { ok: true, checked: result.checked, fixed: result.fixed });
    } catch (e) {
      console.error('[normalize-subjects]', e.message);
      return json(res, 502, { ok: false, error: 'failed', detail: e.message });
    }
  }

  // Foydalanuvchilar ro'yxati
  if (url === '/api/admin/users' && req.method === 'GET') {
    const token = new URL(req.url, 'http://x').searchParams.get('token');
    if (!requireAdmin(res, token)) return;
    try {
      const rows = await users.listUsers();
      const list = rows.map((row) => {
        const admin = auth.isAdmin(row.email);
        return {
          id: row.id,
          email: row.email,
          name: row.name || '',
          picture: row.picture || '',
          first_login: row.first_login,
          last_login: row.last_login,
          login_count: row.login_count || 0,
          note: row.note || '',
          isAdmin: admin,
          access: users.accessState(row, admin)
        };
      });
      return json(res, 200, { ok: true, users: list, trialQuota: users.TRIAL_QUOTA });
    } catch (e) {
      console.error('[admin.users]', e.message, e.detail || '');
      return json(res, 502, { ok: false, error: 'list_failed', detail: String(e.detail || e.message).slice(0, 200) });
    }
  }

  // Ruhsat berish / o'zgartirish
  if (url === '/api/admin/users/access' && req.method === 'POST') {
    let body;
    try { body = await readBody(req, 20e3); } catch (e) { return json(res, 400, { ok: false, error: 'bad_request' }); }
    const session = requireAdmin(res, body.token);
    if (!session) return;

    const email = String(body.email || '').trim().toLowerCase();
    if (!email) return json(res, 400, { ok: false, error: 'no_email' });
    if (users.LEVELS.indexOf(body.level) < 0) return json(res, 400, { ok: false, error: 'bad_level' });
    // Admin o'zini bloklab qo'ymasin.
    if (body.level === 'blocked' && email === session.email)
      return json(res, 400, { ok: false, error: 'cannot_block_self' });

    try {
      const row = await users.setAccess(email, {
        level: body.level,
        days: body.days,
        quotaLimit: body.quotaLimit,
        note: body.note
      });
      if (!row) return json(res, 404, { ok: false, error: 'not_found' });
      return json(res, 200, { ok: true, access: users.accessState(row, auth.isAdmin(email)) });
    } catch (e) {
      console.error('[admin.access]', e.message, e.detail || '');
      return json(res, 502, { ok: false, error: 'update_failed', detail: String(e.detail || e.message).slice(0, 200) });
    }
  }

  // Sinov kvotasini nolga qaytarish
  if (url === '/api/admin/users/reset-quota' && req.method === 'POST') {
    let body;
    try { body = await readBody(req, 20e3); } catch (e) { return json(res, 400, { ok: false, error: 'bad_request' }); }
    if (!requireAdmin(res, body.token)) return;
    try {
      const row = await users.resetQuota(body.email);
      if (!row) return json(res, 404, { ok: false, error: 'not_found' });
      return json(res, 200, { ok: true, access: users.accessState(row, auth.isAdmin(row.email)) });
    } catch (e) {
      return json(res, 502, { ok: false, error: 'update_failed' });
    }
  }

  // Foydalanuvchini o'chirish
  if (url === '/api/admin/users/delete' && req.method === 'POST') {
    let body;
    try { body = await readBody(req, 20e3); } catch (e) { return json(res, 400, { ok: false, error: 'bad_request' }); }
    const session = requireAdmin(res, body.token);
    if (!session) return;

    const email = String(body.email || '').trim().toLowerCase();
    if (!email) return json(res, 400, { ok: false, error: 'no_email' });
    if (email === session.email) return json(res, 400, { ok: false, error: 'cannot_delete_self' });
    if (auth.isAdmin(email)) return json(res, 403, { ok: false, error: 'cannot_delete_admin' });

    try {
      await users.deleteUser(email);
      return json(res, 200, { ok: true });
    } catch (e) {
      console.error('[admin.delete]', e.message, e.detail || '');
      return json(res, 502, { ok: false, error: 'delete_failed' });
    }
  }

  // Supabase'dagi barcha test va foydalanuvchilarni GitHub'ga zaxiralash
  if (url === '/api/admin/sync-github' && req.method === 'POST') {
    let body;
    try { body = await readBody(req, 20e3); } catch (e) { return json(res, 400, { ok: false, error: 'bad_request' }); }
    if (!requireAdmin(res, body.token)) return;
    try {
      const qRes = await quizzes.syncAllToGithub();
      const uRes = await users.syncAllToGithub();
      return json(res, 200, { ok: true, quizzes: qRes, users: uRes });
    } catch (e) {
      console.error('[admin.syncGithub]', e.message);
      return json(res, 502, { ok: false, error: 'sync_failed', detail: e.message });
    }
  }

  return json(res, 404, { ok: false, error: 'not_found' });
}

/* ------------------------------------------------------------------ server */
const server = http.createServer((req, res) => {
  const url = req.url || '/';
  if (url.startsWith('/api/')) {
    api(req, res, url.split('?')[0]).catch((e) => {
      console.error('[api]', e);
      json(res, 500, { ok: false, error: 'server_error' });
    });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'text/plain', 'Method not allowed');
  serveStatic(req, res, url);
});

/* -------------------------------------------------------------- WebSocket */
const wss = new WebSocketServer({ server: server, path: '/ws', maxPayload: 1e6 });

wss.on('connection', (sock) => {
  const ctx = { role: null, session: null, room: null, player: null };
  sock.isAlive = true;
  sock.on('pong', () => (sock.isAlive = true));

  sock.on('message', (raw) => {
    let m;
    try {
      m = JSON.parse(String(raw));
    } catch (e) {
      return;
    }
    // MUHIM: `handle()` ichida (masalan noaniq/kutilmagan javob ma'lumoti
    // sabab) kutilmagan xato chiqsa, bu yerda ushlanmasa BUTUN SERVER
    // JARAYONI yiqilib, shu paytda ishlab turgan BARCHA xonalar (boshqa
    // sinf/o'qituvchilarniki ham) bir zumda "qotib qolar" edi. Shuning
    // uchun har bir xabar alohida himoyalangan — bittasi xato bersa ham
    // faqat o'sha so'rov e'tiborsiz qoldiriladi, server ishlashda davom etadi.
    try {
      handle(ctx, sock, m);
    } catch (e) {
      console.error('[ws.message]', m && m.t, e.message, e.stack);
    }
  });

  sock.on('close', () => {
    if (ctx.role === 'host' && ctx.room) {
      ctx.room.hostSockets.delete(sock);
    }
    if (ctx.role === 'player' && ctx.room && ctx.player) {
      ctx.player.connected = false;
      ctx.player.sock = null;
      R.pushLobby(ctx.room);
      if (ctx.room.phase === 'lobby') {
        // Lobbida uzilgan o'yinchi DARHOL o'chirilmaydi: brauzerni yangilagan
        // o'quvchi `rejoin` bilan o'z pid'iga qaytadi (avval yozuv o'chib
        // ketardi va u "no_player" olib, kodni qaytadan kiritishga majbur
        // bo'lardi). Belgilangan muhlatda qaytmasa — o'chiriladi.
        R.scheduleDrop(ctx.room, ctx.player);
      } else {
        // Chiqib ketgan o'yinchi kutilmasin: qolganlar javob bergan bo'lsa
        // savol shu zahoti yopiladi.
        R.maybeRevealEarly(ctx.room);
      }
    }
  });
});

const heartbeat = setInterval(() => {
  wss.clients.forEach((s) => {
    if (s.isAlive === false) return s.terminate();
    s.isAlive = false;
    try {
      s.ping();
    } catch (e) {}
  });
}, 30e3);
heartbeat.unref();

function err(sock, code, detail) {
  R.send(sock, { t: 'err', code: code, detail: detail ? String(detail).slice(0, 200) : undefined });
}

async function handleHostCreate(ctx, sock, session, quiz, existingRoom) {
  const fresh = await R.createRoom(session, quiz);
  if (!fresh) return err(sock, 'empty_quiz');
  // Guruhli bilim jangi: "fixed" YOKI "individual" testga qo'shiladigan
  // ixtiyoriy ustama (2-4 guruh) — host tanlagan bo'lsa shu yerda yoqiladi.
  // Ball baribir har o'quvchining o'zidan hisoblanadi (savol mazmuni bir
  // xil bo'lishi shart emas), keyin guruh bo'yicha yig'iladi.
  if ((fresh.mode === 'fixed' || fresh.mode === 'individual') && quiz && quiz.teamCount) R.enableTeams(fresh, quiz.teamCount);
  // Host boshqa test tanlasa/takrorlasa, agar eski xonasida odam bo'lsa вЂ”
  // o'sha xonani (kod, o'yinchilar) saqlab, faqat mazmunini yangilaymiz,
  // hech kim chiqib ketmasin. Odam bo'lmasa oddiy yangi xona ochilaveradi.
  const room = existingRoom && existingRoom.players.size ? R.restartRoom(existingRoom, fresh) : fresh;
  if (existingRoom && room !== existingRoom) R.closeRoom(existingRoom, 'replaced');
  ctx.room = room;
  room.hostSockets.add(sock);
  R.send(sock, {
    t: 'room_created',
    code: room.code,
    bank: room.mode === 'individual' ? room.deck.bank : null,
    canAddMore: room.mode === 'individual' && !!room.aiSource,
    savedSlug: room.savedSlug || null,
    // "Oldingi mavzudan qo'shish" uchun zaxira manba (klient TOC holatini
    // bilmasa ham, masalan test ⚡ orqali qayta ochilgan bo'lsa) — qarang
    // js/play.js getPageWindowFallback.
    bookFile: room.bookFile || null,
    pageFrom: room.pageFrom != null ? room.pageFrom : null,
    pageTo: room.pageTo != null ? room.pageTo : null
  });
  R.pushLobby(room);
}

/* O'yinchini xonaning JORIY holatiga qo'shadi: savol jarayonida bo'lsa joriy
   savolni, natijalar ekranida bo'lsa yakunni yuboradi.
   MUHIM: bu faqat NOMI BOR o'yinchiga yuboriladi. Aks holda o'yin paytida
   kirgan o'quvchining ekranida savol darhol ochilib, ism/avatar ekrani
   yopilib ketardi — natijada undan ism so'ralmasdi. */
function sendCurrentState(room, p, sock) {
  if (!room || !p || !p.nick) return;
  if (room.phase === 'question') {
    const q = R.questionFor(room, p);
    const total = R.totalQuestions(room);
    const board = R.ranking(room);
    const meRank = board.find((b) => b.pid === p.pid);
    if (q)
      R.send(sock, {
        t: 'question',
        index: room.index,
        total: total,
        serverNow: Date.now(),
        endsAt: room.qEnd,
        isLast: room.index === total - 1,
        isFinal: q.type === 'match',
        teams: room.teamCount ? R.teamBoard(room) : null,
        rank: meRank ? meRank.rank : 1,
        players: board.length,
        q: require('../js/qtypes').publicView(q)
      });
    R.pushTyped(room);
  } else if (room.phase === 'final') {
    R.send(sock, {
      t: 'final',
      ranking: R.ranking(room),
      teams: room.teamCount ? R.teamBoard(room) : null,
      title: room.title,
      total: R.totalQuestions(room)
    });
  }
}

function handle(ctx, sock, m) {
  // Xona yopilgan bo'lsa (host sessiyani tugatdi) eski havolani tashlaymiz:
  // aks holda o'yinchi/host o'chirilgan xonaga javob yuborishda davom etardi.
  if (ctx.room && ctx.room.closed) {
    ctx.room = null;
    ctx.player = null;
    if (ctx.role === 'player') ctx.role = null;
  }
  switch (m.t) {
    case 'ping':
      return R.send(sock, { t: 'pong', serverNow: Date.now() });

    /* ----------------------------------------------------------- HOST */
    case 'host_hello': {
      const s = auth.getSession(m.token);
      if (!s) return err(sock, 'no_session');
      ctx.role = 'host';
      ctx.session = s;
      R.send(sock, { t: 'host_ok', name: s.name, email: s.email, picture: s.picture, isAdmin: auth.isAdmin(s.email) });
      // agar ochiq xonasi bo'lsa вЂ” qaytadan ulanamiz
      let mine = null;
      R.rooms.forEach((r) => {
        if (r.hostSub === s.sub) mine = r;
      });
      if (mine) {
        ctx.room = mine;
        mine.hostSockets.add(sock);
        R.send(sock, { t: 'room_created', code: mine.code, resumed: true, phase: mine.phase });
        R.send(sock, R.lobbyMsg(mine));
        // Savol jarayonida uzilib qolgan bo'lsa вЂ” ekran "muzlab" qolmasin,
        // joriy savol/taymer/javob soni darhol qayta yuboriladi.
        R.resyncHost(mine, sock);
      }
      return;
    }

    case 'host_create': {
      const s = auth.getSession(m.token);
      if (!s) return err(sock, 'no_session');
      ctx.role = 'host';
      ctx.session = s;
      // Ruhsat tekshiruvi — bloklangan yoki muddati tugagan host xona ocholmaydi.
      checkAccess(s)
        .then((access) => {
          if (!access.allowed) return err(sock, 'no_access');
          // Eski xonasi bo'lsa: odam bo'lsa saqlanadi (handleHostCreate ichida
          // qayta ishlatiladi), bo'lmasa shu yerda tinch yopiladi.
          let mine = null;
          R.rooms.forEach((r) => {
            if (r.hostSub === s.sub) mine = r;
          });
          if (mine && !mine.players.size) {
            R.closeRoom(mine, 'replaced');
            mine = null;
          }
          return handleHostCreate(ctx, sock, s, m.quiz, mine);
        })
        .catch((e) => {
          console.error('[host_create]', e.message, e.detail || '');
          err(sock, e.message === 'ai_bank_empty' || e.message === 'ai_failed' ? e.message : 'create_failed', e.detail);
        });
      return;
    }

    case 'host_attach': {
      const s = auth.getSession(m.token);
      if (!s) return err(sock, 'no_session');
      const room = R.getRoom(m.code);
      if (!room || room.hostSub !== s.sub) return err(sock, 'no_room');
      ctx.role = 'host';
      ctx.session = s;
      ctx.room = room;
      room.hostSockets.add(sock);
      const hp = R.findHostPlayer(room);
      if (hp) {
        R.cancelDrop(hp);
        hp.sock = sock;
        hp.connected = true;
        ctx.player = hp;
      }
      R.send(sock, { t: 'room_created', code: room.code, resumed: true, phase: room.phase });
      if (hp) {
        R.send(sock, {
          t: 'host_play_state',
          playing: true,
          pid: hp.pid,
          nick: hp.nick,
          avatar: hp.avatar,
          team: hp.team || null,
          score: hp.score || 0
        });
      }
      R.send(sock, R.lobbyMsg(room));
      return;
    }

    case 'host_join_play': {
      if (ctx.role !== 'host' || !ctx.room) return err(sock, 'no_room');
      const defNick = (ctx.session && ctx.session.user && ctx.session.user.name) || 'Host';
      const p = R.addHostPlayer(ctx.room, sock, {
        nick: m.nick || defNick,
        avatar: m.avatar,
        team: m.team
      });
      if (!p) return err(sock, 'room_full');
      ctx.player = p;
      R.send(sock, {
        t: 'host_play_state',
        playing: true,
        pid: p.pid,
        nick: p.nick,
        avatar: p.avatar,
        team: p.team || null,
        score: p.score || 0
      });
      R.pushLobby(ctx.room);
      if (ctx.room.phase !== 'lobby') sendCurrentState(ctx.room, p, sock);
      return;
    }

    case 'host_leave_play': {
      if (ctx.role !== 'host' || !ctx.room) return;
      R.removeHostPlayer(ctx.room);
      ctx.player = null;
      R.send(sock, { t: 'host_play_state', playing: false });
      R.pushLobby(ctx.room);
      return;
    }

    case 'host_start':
      if (ctx.role !== 'host' || !ctx.room) return err(sock, 'no_room');
      if (!R.activeCount(ctx.room)) return err(sock, 'no_players');
      return R.startGame(ctx.room);

    case 'host_skip':
      if (ctx.role !== 'host' || !ctx.room) return;
      return R.hostSkip(ctx.room);

    case 'host_pause':
      if (ctx.role !== 'host' || !ctx.room) return;
      return R.hostPause(ctx.room);

    case 'host_resume':
      if (ctx.role !== 'host' || !ctx.room) return;
      return R.hostResume(ctx.room);

    case 'host_next':
      if (ctx.role !== 'host' || !ctx.room) return;
      return R.hostNext(ctx.room);

    // Host bir o'quvchini xonadan chiqarib yuborishi (masalan tartib
    // buzganda) — xona bosqichi qanday bo'lishidan qat'i nazar ishlaydi.
    case 'kick_player': {
      if (ctx.role !== 'host' || !ctx.room) return;
      const room = ctx.room;
      const p = room.players.get(m.pid);
      if (!p) return;
      if (p.sock) {
        R.send(p.sock, { t: 'kicked' });
        try {
          p.sock.close();
        } catch (e) {}
      }
      R.cancelDrop(p);
      room.players.delete(p.pid);
      R.pushLobby(room);
      // Qolganlar allaqachon javob bergan bo'lsa, chiqarilgan o'quvchini
      // kutib savol ochiq qolib ketmasin.
      R.maybeRevealEarly(room);
      return;
    }

    // Individual test bankidan mos kelmagan bitta savolni o'chirish вЂ”
    // faqat o'yin boshlanmasdan oldin (lobbi bosqichida).
    case 'host_remove_bank_q': {
      if (ctx.role !== 'host' || !ctx.room) return;
      const room = ctx.room;
      if (room.phase !== 'lobby' || room.mode !== 'individual' || !room.deck || !room.deck.bank) return;
      const type = String(m.qtype || '');
      const list = room.deck.bank[type];
      if (!Array.isArray(list)) return;
      const i = list.findIndex((q) => q.id === m.qid);
      if (i < 0) return;
      list.splice(i, 1);
      R.rebuildIndividualDeck(room);
      R.send(sock, { t: 'bank_updated', bank: room.deck.bank });
      return;
    }

    // Individual test bankidagi bitta savolni tuzatish — AI ba'zan
    // mazmunan xato javobni "to'g'ri" deb belgilashi mumkin (masalan
    // "Ctrl+V" o'rniga "Ctrl+Z") YOKI savol/variant matnini noaniq
    // yozishi mumkin — o'qituvchi ko'rib chiqib shu yerda tuzatadi.
    // Xabarda `correct`/`correctSet` (tugma/checkbox to'g'ri javobi),
    // `text` (savol matni), `options` (tugma/checkbox variantlari),
    // `answer` (yozma javob) va/yoki `pairs` (moslashtirish juftlari) —
    // qaysi biri kelsa, shuni yangilaydi. Faqat lobbi bosqichida.
    case 'host_edit_bank_q': {
      if (ctx.role !== 'host' || !ctx.room) return;
      const room = ctx.room;
      if (room.phase !== 'lobby' || room.mode !== 'individual' || !room.deck || !room.deck.bank) return;
      const type = String(m.qtype || '');
      if (['buttons', 'checkboxes', 'type', 'match'].indexOf(type) < 0) return;
      const list = room.deck.bank[type];
      if (!Array.isArray(list)) return;
      const q = list.find((x) => x.id === m.qid);
      if (!q) return;
      let changed = false;
      if (typeof m.text === 'string') {
        const text = m.text.trim().slice(0, 400);
        if (!text) return;
        q.text = text;
        changed = true;
      }
      if (Array.isArray(m.options)) {
        if (type !== 'buttons' && type !== 'checkboxes') return;
        const options = m.options.map((o) => String(o == null ? '' : o).trim().slice(0, 200));
        if (options.length !== q.options.length || options.some((o) => !o)) return;
        q.options = options;
        changed = true;
      }
      if (m.correct !== undefined) {
        if (type !== 'buttons') return;
        const j = parseInt(m.correct, 10);
        if (!Number.isFinite(j) || j < 0 || j >= q.options.length) return;
        q.correct = j;
        changed = true;
      }
      if (m.correctSet !== undefined) {
        if (type !== 'checkboxes') return;
        const set = Array.isArray(m.correctSet)
          ? Array.from(new Set(m.correctSet.map((x) => parseInt(x, 10)).filter((x) => Number.isFinite(x) && x >= 0 && x < q.options.length)))
          : null;
        if (!set || !set.length) return;
        q.correctSet = set;
        changed = true;
      }
      if (typeof m.answer === 'string') {
        if (type !== 'type') return;
        const answer = m.answer.trim().slice(0, 200);
        if (!answer) return;
        q.answer = answer;
        changed = true;
      }
      if (Array.isArray(m.pairs)) {
        if (type !== 'match') return;
        const pairs = m.pairs.map((p) => ({
          left: String((p && p.left) == null ? '' : p.left).trim().slice(0, 150),
          right: String((p && p.right) == null ? '' : p.right).trim().slice(0, 150)
        }));
        if (pairs.length !== q.pairs.length || pairs.some((p) => !p.left || !p.right)) return;
        q.pairs = pairs;
        changed = true;
      }
      if (!changed) return;
      R.rebuildIndividualDeck(room);
      R.send(sock, { t: 'bank_updated', bank: room.deck.bank });
      return;
    }

    // Individual test bankiga AI'dan qo'shimcha "buttons" savol so'rash —
    // faqat lobbi bosqichida va manba AI'dan generatsiya qilingan bo'lsa
    // (mavzu-bank rejimida asl manba matni saqlanmaydi, shu sabab tugma
    // faqat room.aiSource borida ko'rinadi — qarang js/play.js renderReview).
    case 'host_more_bank_q': {
      if (ctx.role !== 'host' || !ctx.room) return;
      const room = ctx.room;
      if (room.phase !== 'lobby' || room.mode !== 'individual' || !room.deck || !room.deck.bank || !room.aiSource)
        return err(sock, 'no_source');
      ai.addMoreButtons(room.aiSource, room.aiLang, room.deck.bank)
        .then((bank) => {
          room.deck.bank = bank;
          R.rebuildIndividualDeck(room);
          R.send(sock, { t: 'bank_updated', bank: room.deck.bank });
        })
        .catch((e) => {
          err(sock, e.message === 'no_new_questions' ? 'no_new_questions' : 'more_failed', e.detail);
        });
      return;
    }

    // Hammasini AYNI shu manbadan (room.aiSource) BUTUNLAY qaytadan
    // tuzish — hozirgi bank (jumladan o'qituvchining qo'lda tuzatishlari)
    // to'liq TASHLAB YUBORILADI va yangi generatsiya bilan ALMASHTIRILADI.
    // "Yana savol qo'shish"dan farqi: u mavjudlarga QO'SHADI, bu esa
    // hammasini yangidan yozadi — ko'p savol xato/mos kelmasa, birma-bir
    // tuzatish o'rniga AI'ga qaytadan urinish qildirish uchun.
    case 'host_regen_bank_q': {
      if (ctx.role !== 'host' || !ctx.room) return;
      const room = ctx.room;
      if (room.phase !== 'lobby' || room.mode !== 'individual' || !room.deck || !room.deck.bank || !room.aiSource)
        return err(sock, 'no_source');
      ai.generateIndividualBank(room.aiSource, room.aiLang)
        .then((bank) => {
          room.deck.bank = bank;
          R.rebuildIndividualDeck(room);
          R.send(sock, { t: 'bank_updated', bank: room.deck.bank });
        })
        .catch((e) => {
          console.error('[host_regen_bank_q]', e.message);
          err(sock, 'regen_failed', e.detail || e.message);
        });
      return;
    }

    // "Tekshirish" tugmasi: MAVJUD savollarni (qayta tuzmasdan) qayta
    // nazorat qildiradi — xato javoblarni tuzatadi, tuzatib bo'lmaydigan
    // savolni olib tashlab, o'rniga yangisi bilan to'ldiradi. "Hammasini
    // qaytadan tuzish"dan farqi: bu YANGI bank yasamaydi, MAVJUDINI
    // yaxshilaydi — to'g'ri savollarga tegmaydi.
    case 'host_verify_bank_q': {
      if (ctx.role !== 'host' || !ctx.room) return;
      const room = ctx.room;
      if (room.phase !== 'lobby' || room.mode !== 'individual' || !room.deck || !room.deck.bank || !room.aiSource)
        return err(sock, 'no_source');
      ai.verifyAndFixBank(room.deck.bank, room.aiSource, room.aiLang)
        .then((bank) => {
          room.deck.bank = bank;
          R.rebuildIndividualDeck(room);
          R.send(sock, { t: 'bank_updated', bank: room.deck.bank });
        })
        .catch((e) => {
          console.error('[host_verify_bank_q]', e.message);
          err(sock, 'verify_failed', e.detail || e.message);
        });
      return;
    }

    // Yuqoridagi 'host_more_bank_q' shu mavzuda hech narsa topa olmay
    // ('no_new_questions'/'more_failed') tugasa — klient OLDINGI mavzu
    // matnini o'zi topib (kitob mundarijasi/yillik reja/to'garak — buni
    // faqat brauzer biladi), shu manba bilan qayta so'raydi.
    case 'host_more_bank_q_from': {
      if (ctx.role !== 'host' || !ctx.room) return;
      const room = ctx.room;
      if (room.phase !== 'lobby' || room.mode !== 'individual' || !room.deck || !room.deck.bank) return err(sock, 'no_source');
      const src = m.source || {};
      const source =
        src.mode === 'topic' && src.topic
          ? { mode: 'topic', topic: String(src.topic).slice(0, 300) }
          : src.text && String(src.text).trim().length >= 40
            ? { mode: 'text', text: String(src.text).slice(0, 120000), title: String(src.title || '').slice(0, 200) }
            : null;
      if (!source) return err(sock, 'no_source');
      ai.addMoreButtons(source, room.aiLang, room.deck.bank)
        .then((bank) => {
          room.deck.bank = bank;
          R.rebuildIndividualDeck(room);
          R.send(sock, { t: 'bank_updated', bank: room.deck.bank, fromPrevTopic: true });
        })
        .catch((e) => {
          err(sock, e.message === 'no_new_questions' ? 'no_new_questions' : 'more_failed', e.detail);
        });
      return;
    }

    case 'host_reset':
      if (ctx.role !== 'host' || !ctx.room) return;
      clearTimeout(ctx.room.timer);
      ctx.room.phase = 'lobby';
      ctx.room.index = -1;
      ctx.room.players.forEach((p) => {
        p.score = 0;
        p.streak = 0;
        p.ans = null;
        p.last = null;
      });
      return R.pushLobby(ctx.room);

    case 'host_close':
      if (ctx.role !== 'host' || !ctx.room) return;
      R.closeRoom(ctx.room, 'host');
      ctx.room = null;
      return;

    /* --------------------------------------------------------- PLAYER */
    case 'join': {
      const room = R.getRoom(m.code);
      if (!room) return err(sock, 'bad_code');
      // Kech qolgan o'quvchi ham kiraveradi: o'yin jarayonida bo'lsa joriy
      // savoldan, natijalar ekranida bo'lsa (phase 'final') kutish xonasidan
      // qo'shiladi — host keyingi testni shu kodda boshlaganda o'ynaydi.
      const p = R.addPlayer(room, sock);
      if (!p) return err(sock, 'room_full');
      ctx.role = 'player';
      ctx.room = room;
      ctx.player = p;
      R.send(sock, {
        t: 'joined',
        pid: p.pid,
        nick: p.nick,
        avatar: p.avatar,
        code: room.code,
        title: room.title,
        phase: room.phase
      });
      R.pushLobby(room);
      // Kech qolgan o'quvchidan avval ISM va AVATAR so'raladi (mijozda 'nick'
      // ekrani ochiladi). Joriy savol `profile` kelgandan keyin yuboriladi —
      // aks holda savol ekrani ism ekranini bosib ketardi.
      return;
    }

    case 'rejoin': {
      const room = R.getRoom(m.code);
      if (!room) return err(sock, 'bad_code');
      const p = room.players.get(String(m.pid || ''));
      if (!p) return err(sock, 'no_player');
      // Bu pid AYNI PAYTDA boshqa qurilmada ochiq bo'lsa — bu boshqa o'quvchi
      // (masalan bitta kompyuterdan nusxa olingan havola). O'yinchini
      // "tortib olishga" yo'l qo'ymaymiz: yangi o'yinchi yaratamiz, u ism va
      // avatarni o'zi tanlaydi. Aks holda ikki bola bitta o'yinchi bo'lib
      // qolardi (bir xil ism, bittasi javob bersa savol hammada o'tib ketardi).
      if (p.connected && p.sock && p.sock !== sock && p.sock.readyState === 1) {
        const np = R.addPlayer(room, sock);
        if (!np) return err(sock, 'room_full');
        ctx.role = 'player';
        ctx.room = room;
        ctx.player = np;
        R.send(sock, {
          t: 'joined',
          pid: np.pid,
          nick: np.nick,
          avatar: np.avatar,
          code: room.code,
          title: room.title,
          phase: room.phase
        });
        R.pushLobby(room);
        return;
      }
      // Yangilanishdan keyin qaytdi — lobbidagi o'chirish taymeri bekor.
      R.cancelDrop(p);
      p.connected = true;
      p.sock = sock;
      ctx.role = 'player';
      ctx.room = room;
      ctx.player = p;
      R.send(sock, {
        t: 'joined',
        pid: p.pid,
        nick: p.nick,
        avatar: p.avatar,
        code: room.code,
        title: room.title,
        score: p.score,
        resumed: true,
        phase: room.phase
      });
      R.pushLobby(room);
      // Joriy holat (savol yoki yakuniy natija) — faqat nomi bor o'yinchiga.
      // Nomsiz qaytgan bo'lsa avval ism/avatar ekranidan o'tadi.
      sendCurrentState(room, p, sock);
      return;
    }

    case 'profile': {
      if (!ctx.player || (ctx.role !== 'player' && ctx.role !== 'host')) return;
      // Guruhli jang xonasida guruh tanlanmasa kirish rad etiladi (nik/avatar
      // ham saqlanmaydi) — o'quvchi avval guruhini tanlashi shart.
      if (ctx.room && ctx.room.teamCount) {
        const team = parseInt(m.team, 10);
        if (!Number.isInteger(team) || team < 1 || team > ctx.room.teamCount) return err(sock, 'need_team');
        ctx.player.team = team;
      }
      const had = !!ctx.player.nick;
      const nick = String(m.nick || '').trim().slice(0, 28);
      if (nick) ctx.player.nick = nick;
      if (typeof m.avatar === 'string' && m.avatar.length < 24) ctx.player.avatar = m.avatar;
      R.send(sock, { t: 'profile_ok', nick: ctx.player.nick, avatar: ctx.player.avatar, team: ctx.player.team || null });
      R.pushLobby(ctx.room);
      // Ism BIRINCHI marta kiritildi va o'yin allaqachon ketayotgan bo'lsa —
      // o'quvchi shu yerda joriy savolga (yoki yakuniy natijaga) qo'shiladi.
      if (!had && ctx.player.nick) sendCurrentState(ctx.room, ctx.player, sock);
      return;
    }

    case 'answer':
      if (!ctx.room || !ctx.player || (ctx.role !== 'player' && ctx.role !== 'host')) return;
      return R.submitAnswer(ctx.room, ctx.player, m.a || {});

    case 'leave':
      if (ctx.role === 'player' && ctx.room && ctx.player) {
        ctx.room.players.delete(ctx.player.pid);
        R.pushLobby(ctx.room);
        ctx.room = null;
        ctx.player = null;
        ctx.role = null;
      }
      return;
  }
}

/* --------------------------------------------------------------- ishga tushirish */
server.listen(config.port, () => {
  const line = (s) => console.log('  ' + s);
  console.log('\n  \x1b[36mQuizzy Live\x1b[0m вЂ” server ishga tushdi');
  line('http://localhost:' + config.port);
  line('Google OAuth : ' + (config.google.clientId ? '\x1b[32mСЃРѕР·Р»Р°РЅРіР°РЅ\x1b[0m'.replace('СЃРѕР·Р»Р°РЅРіР°РЅ', 'sozlangan') : '\x1b[33mGOOGLE_CLIENT_ID yo\'q (.env)\x1b[0m'));
  line('Telegram login: ' + (config.telegram.enabled ? '\x1b[32m@' + config.telegram.botUsername + ' (tayyor)\x1b[0m' : "\x1b[33mTELEGRAM_BOT_TOKEN/USERNAME yo'q (.env, ixtiyoriy)\x1b[0m"));
  line('AI provayder : ' + config.ai.provider + (config.ai.enabled ? ' \x1b[32m(tayyor)\x1b[0m' : " \x1b[33m(API kalit yo'q)\x1b[0m"));
  line('Ovoz (TTS)   : ' + config.tts.provider + (config.tts.enabled ? ' \x1b[32m(tayyor)\x1b[0m' : " \x1b[33m(sozlanmagan вЂ” brauzer ovozi ishlatiladi)\x1b[0m"));
  if (config.allowDevLogin) line("\x1b[33mALLOW_DEV_LOGIN=1 вЂ” test kirishi yoqilgan, saytni e'lon qilishdan oldin 0 qiling\x1b[0m");
  if (!process.env.SESSION_SECRET)
    line("\x1b[33mSESSION_SECRET yo'q (.env) вЂ” standart qiymat ishlatilmoqda, production uchun o'zingizniki bilan almashtiring\x1b[0m");
  console.log('');
  // Telegram bot webhookni ro'yxatdan o'tkazadi (fon rejimida — serverni
  // ishga tushishini to'sib qo'ymaydi).
  telegramBot.registerWebhook().catch((e) => console.error('[telegramBot.registerWebhook]', e.message));

  // Supabase bazasini doim uyg'oq (active) tutish uchun kunlik avto-ping
  startSupabaseKeepAlive();
});

/* ------------------------------------------- Supabase avtomatik uyg'otuvchi (keep-alive)
   Supabase bepul tarifda 7 kun so'rov bo'lmasa uyqu rejimiga (pause) tushadi.
   Server har 24 soatda yengil so'rov yuborib turadi, natijada baza hech qachon to'xtamaydi. */
function startSupabaseKeepAlive() {
  if (!config.supabase.enabled) return;
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;

  async function ping() {
    try {
      const url = config.supabase.url + '/rest/v1/saved_quizzes?select=id&limit=1';
      const r = await fetch(url, {
        headers: {
          apikey: config.supabase.serviceKey,
          Authorization: 'Bearer ' + config.supabase.serviceKey
        }
      });
      console.log('[Supabase keep-alive]', new Date().toISOString(), 'Status:', r.status);
    } catch (e) {
      console.warn('[Supabase keep-alive]', e.message);
    }
  }

  // Server ishga tushgandan 30 soniya o'tib birinchi marta, so'ng har 24 soatda
  setTimeout(ping, 30 * 1000);
  setInterval(ping, ONE_DAY_MS);
}

