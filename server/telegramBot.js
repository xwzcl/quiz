'use strict';
/* =========================================================================
   Quizai.uz Telegram bot (@quizaiuzbot) — Google/Telegram login orqali
   kirishga QO'SHIMCHA, mustaqil ravishda ishlaydi: foydalanuvchi to'g'ridan-
   to'g'ri botga mavzu/matn yuboradi, bot AI orqali test tuzadi va tayyor
   havola qaytaradi. Kvota (nechta test yaratsa bo'ladi) sayt bilan BIR XIL
   tizimdan (server/users.js — trial + quota_limit) foydalanadi, chunki
   Telegram akkaunt sayt bilan bir xil "soxta email"ga bog'lanadi (qarang
   server/auth.js -> telegramEmail).

   Ishlash tartibi: Telegram serverlariga WEBHOOK orqali ulanadi (polling
   emas) — server ishga tushganda setWebhook() bir marta chaqiriladi,
   keyin har bir yangilanish POST /api/telegram/webhook orqali keladi
   (qarang server/server.js).

   To'lov: HOZIRCHA avtomatik emas — foydalanuvchi "To'lov qildim" bosgach
   chek(screenshot) yuboradi, bot uni to'g'ridan-to'g'ri adminga (Obidbek
   Qobilov, config.telegram.adminChatId) forward qiladi, tasdiqlash tugmasi
   bilan admin bosgan zahoti kvota beriladi.
   ========================================================================= */

const crypto = require('crypto');
const config = require('./config');
const auth = require('./auth');
const users = require('./users');
const ai = require('./ai');
const quizzes = require('./quizzes');
const QB = require('../js/qbank');

const API_BASE = 'https://api.telegram.org/bot';

async function call(method, payload) {
  if (!config.telegram.botToken) return null;
  try {
    const res = await fetch(API_BASE + config.telegram.botToken + '/' + method, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {})
    });
    return await res.json().catch(() => null);
  } catch (e) {
    console.error('[telegramBot.call]', method, e.message);
    return null;
  }
}

function sendMessage(chatId, text, extra) {
  return call('sendMessage', Object.assign({ chat_id: chatId, text: text, parse_mode: 'HTML' }, extra || {}));
}
function sendPhotoById(chatId, fileId, caption, extra) {
  return call('sendPhoto', Object.assign({ chat_id: chatId, photo: fileId, caption: caption || '', parse_mode: 'HTML' }, extra || {}));
}
function answerCallbackQuery(id, text) {
  return call('answerCallbackQuery', { callback_query_id: id, text: text || '' });
}

// Webhookni Telegram'ga bir marta ro'yxatdan o'tkazadi (server ishga
// tushganda chaqiriladi). Har safar chaqirilsa ham xavfsiz — Telegram
// URL o'zgarmagan bo'lsa hech narsa qilmaydi.
async function registerWebhook() {
  if (!config.telegram.enabled) return;
  const url = config.siteUrl + '/api/telegram/webhook';
  const r = await call('setWebhook', {
    url: url,
    secret_token: webhookSecret(),
    allowed_updates: ['message', 'callback_query'],
    drop_pending_updates: false
  });
  if (r && r.ok) console.log('[telegramBot] webhook o\'rnatildi: ' + url);
  else console.error('[telegramBot] webhook o\'rnatilmadi:', r && (r.description || JSON.stringify(r)));
}

// Telegram har bir webhook so'roviga shu qiymatni header sifatida
// qo'shadi (X-Telegram-Bot-Api-Secret-Token) — soxta so'rovlarni
// (bot tokenini bilmagan holda) ushlab qolish uchun tekshiriladi.
let cachedSecret = '';
function webhookSecret() {
  if (!cachedSecret) {
    cachedSecret = crypto.createHash('sha256').update(config.telegram.botToken + '|webhook').digest('hex').slice(0, 32);
  }
  return cachedSecret;
}

/* --------------------------------------------------------- foydalanuvchi */
function profileFromTelegramUser(from) {
  const id = String(from.id);
  const username = String(from.username || '').trim().toLowerCase();
  const name = [from.first_name, from.last_name].filter(Boolean).join(' ').trim() || (username ? '@' + username : 'Telegram foydalanuvchi');
  return {
    tgId: id,
    username: username,
    sub: 'tg:' + id,
    email: auth.telegramEmail(id, username),
    name: name,
    picture: ''
  };
}

async function accessFor(email) {
  const admin = auth.isAdmin(email);
  if (admin || !config.supabase.enabled) return users.accessState(null, admin);
  const row = await users.getUser(email);
  return users.accessState(row, false);
}

/* ------------------------------------------------------- suhbat holati */
// chatId -> { step, createMode } — juda qisqa umrli (bir necha xabar
// ichida tugaydi), shuning uchun xotirada saqlash yetarli; server qayta
// ishga tushsa foydalanuvchi shunchaki qaytadan tugmani bosadi.
const chatState = new Map();

function menuKeyboard() {
  return {
    inline_keyboard: [
      [{ text: '📝 Test yaratish', callback_data: 'menu_create' }],
      [{ text: "🔔 Obuna bo'lish", callback_data: 'menu_tariff' }],
      [{ text: '📊 Mening kvotam', callback_data: 'menu_quota' }]
    ]
  };
}

// Har qanday oraliq bosqichda (matn/summani kutayotganda) foydalanuvchi
// istalgan payt bosh menyuga qaytishi uchun.
function backKeyboard() {
  return { inline_keyboard: [[{ text: '⬅️ Bosh menyu', callback_data: 'menu_back' }]] };
}

function createModeKeyboard() {
  return {
    inline_keyboard: [
      [{ text: '📋 Oddiy test', callback_data: 'create_fixed' }, { text: '👤 Individual test', callback_data: 'create_individual' }],
      [{ text: '⬅️ Orqaga', callback_data: 'menu_back' }]
    ]
  };
}

async function handleStart(chatId, profile) {
  chatState.delete(chatId);
  users.upsertUser(profile);
  await sendMessage(
    chatId,
    'Salom! 👋 Bu <b>Quizai.uz</b> boti — mavzu yoki matn asosida jonli test (quiz) tuzib beraman, ' +
      "o'quvchilaringizga havola tashlaysiz.\n\nQuyidagilardan birini tanlang:",
    { reply_markup: menuKeyboard() }
  );
}

async function handleMenu(chatId, key) {
  if (key === 'menu_back') {
    chatState.delete(chatId);
    return sendMessage(chatId, 'Bosh menyu:', { reply_markup: menuKeyboard() });
  }
  if (key === 'menu_create') {
    return sendMessage(chatId, 'Qaysi turdagi test kerak?', { reply_markup: createModeKeyboard() });
  }
  if (key === 'create_fixed' || key === 'create_individual') {
    chatState.set(chatId, { step: 'await_topic', createMode: key === 'create_fixed' ? 'fixed' : 'individual' });
    return sendMessage(chatId, "✏️ Mavzu nomini (masalan \"Fotosintez\") yoki tayyor matningizni shu yerga yozib yuboring:", {
      reply_markup: backKeyboard()
    });
  }
  if (key === 'menu_tariff') {
    chatState.set(chatId, { step: 'await_amount' });
    return sendMessage(
      chatId,
      "🔔 <b>Obuna bo'lish</b>\n\n<b>3000 so'm — 30 ta test</b> yaratish huquqi (oddiy yoki individual, farqi yo'q)\n\n" +
        "Xohlagan summani to'lab, shunga mos kvota olishingiz ham mumkin. Nechchi so'mlik xarid qilmoqchisiz? Summani raqam bilan yozing (masalan: 3000)",
      { reply_markup: backKeyboard() }
    );
  }
  return null;
}

// Narx: 3000 so'm = 30 ta test degan tarifdan kelib chiqqan kurs.
const SOM_PER_QUOTA = 100;
const MIN_AMOUNT = 100;
const MAX_AMOUNT = 5000000;

async function handleAmountText(chatId, text) {
  chatState.delete(chatId);
  const amount = parseInt(String(text || '').replace(/[^\d]/g, ''), 10);
  if (!Number.isFinite(amount) || amount < MIN_AMOUNT || amount > MAX_AMOUNT) {
    chatState.set(chatId, { step: 'await_amount' });
    return sendMessage(chatId, 'Iltimos, ' + MIN_AMOUNT + " so'mdan katta, to'g'ri summa yozing (masalan: 3000).", {
      reply_markup: backKeyboard()
    });
  }
  const quota = Math.floor(amount / SOM_PER_QUOTA);
  chatState.set(chatId, { step: 'await_receipt', amount: amount, quota: quota });
  await sendMessage(
    chatId,
    amount + " so'm to'lasangiz, <b>" + quota + " ta</b> test yaratish huquqi olasiz.\n\n" +
      config.telegram.paymentInfo +
      "\n\nTo'lov qilib, chek(screenshot)ni shu yerga yuboring.",
    { reply_markup: backKeyboard() }
  );
}

// Telegram callback_data 64 baytdan oshmasligi kerak — uzun username'li
// email + chatId shu chegaradan osongina chiqib ketardi, shuning uchun
// tugmaga faqat QISQA token qo'yiladi, haqiqiy ma'lumot shu xotirada
// (server qayta ishga tushsa eskirgan tugma ishlamay qoladi — kamdan-kam
// va zararsiz holat, admin chekni qayta so'rasa bo'ladi).
const pendingApprovals = new Map(); // token -> { email, buyerChatId, amount, quota }
function newApprovalToken(email, buyerChatId, amount, quota) {
  const token = crypto.randomBytes(6).toString('hex');
  pendingApprovals.set(token, { email: email, buyerChatId: buyerChatId, amount: amount, quota: quota });
  return token;
}

async function handleReceiptPhoto(chatId, profile, fileId) {
  const st = chatState.get(chatId);
  chatState.delete(chatId);
  if (!st || st.step !== 'await_receipt') return;
  const token = newApprovalToken(profile.email, chatId, st.amount, st.quota);
  const caption =
    '🧾 Yangi to\'lov cheki\n' +
    'Ism: ' + esc(profile.name) + '\n' +
    (profile.username ? 'Username: @' + esc(profile.username) + '\n' : '') +
    'Email (hisob): <code>' + esc(profile.email) + '</code>\n' +
    'Summa: <b>' + st.amount + " so'm</b> (" + st.quota + ' ta test)';
  await sendPhotoById(config.telegram.adminChatId, fileId, caption, {
    reply_markup: { inline_keyboard: [[{ text: '✅ ' + st.quota + ' ta berish', callback_data: 'approve_' + token }]] }
  });
  await sendMessage(chatId, "✅ Chek qabul qilindi, admin tez orada tasdiqlaydi. Tasdiqlangach xabar beramiz.", {
    reply_markup: menuKeyboard()
  });
}

async function handleApprove(callbackFrom, callbackId, data) {
  // Faqat admin (config.telegram.adminChatId yoki config.admins) tasdiqlay oladi.
  const approverEmail = auth.telegramEmail(String(callbackFrom.id), String(callbackFrom.username || ''));
  const isAdminChat = String(callbackFrom.id) === String(config.telegram.adminChatId);
  if (!isAdminChat && !auth.isAdmin(approverEmail)) {
    return answerCallbackQuery(callbackId, "Sizda ruxsat yo'q.");
  }
  const token = data.slice('approve_'.length);
  const pending = pendingApprovals.get(token);
  if (!pending) return answerCallbackQuery(callbackId, 'Bu tugma eskirgan.');
  pendingApprovals.delete(token);
  try {
    // Foydalanuvchida allaqachon (oldingi xariddan) "trial" kvotasi bo'lsa
    // ustiga QO'SHILADI (limitga qo'shiladi, used o'zgarmaydi) — aks holda
    // oldingi to'lovdan qolgan kvota nolga tushib qolardi. Aks holda
    // (yangi xaridor yoki boshqa daraja edi) nol'dan boshlab beriladi.
    const row = await users.getUser(pending.email);
    const isTrial = !!(row && row.access_level === 'trial');
    const oldLimit = isTrial && Number.isFinite(row.quota_limit) ? row.quota_limit : 0;
    const newLimit = oldLimit + pending.quota;
    await users.setAccess(pending.email, { level: 'trial', quotaLimit: newLimit, resetQuota: !isTrial });
    await answerCallbackQuery(callbackId, "Tasdiqlandi ✅");
    await sendMessage(pending.buyerChatId, "🎉 To'lov tasdiqlandi! Sizga " + pending.quota + " ta test yaratish huquqi qo'shildi.", {
      reply_markup: menuKeyboard()
    });
  } catch (e) {
    await answerCallbackQuery(callbackId, 'Xato: ' + String(e.message || '').slice(0, 100));
  }
}

async function handleQuota(chatId, profile) {
  const access = await accessFor(profile.email);
  if (access.admin) return sendMessage(chatId, 'Siz admin — cheklovsiz.', { reply_markup: menuKeyboard() });
  if (access.level === 'trial') {
    const left = Math.max(0, access.remaining || 0);
    return sendMessage(
      chatId,
      left > 0 ? '📊 Sizda ' + left + " ta test yaratish huquqi qoldi." : "📊 Kvotangiz tugagan. \"🔔 Obuna bo'lish\" orqali sotib oling.",
      { reply_markup: menuKeyboard() }
    );
  }
  return sendMessage(chatId, '📊 Sizning huquqingiz: ' + access.level + (access.until ? ' (' + new Date(access.until).toLocaleDateString('uz-UZ') + ' gacha)' : ''), {
    reply_markup: menuKeyboard()
  });
}

async function handleTopicText(chatId, profile, text) {
  const st = chatState.get(chatId);
  chatState.delete(chatId);
  if (!st || st.step !== 'await_topic') return;

  const clean = String(text || '').trim();
  if (clean.length < 3) return sendMessage(chatId, 'Juda qisqa. Mavzu yoki matn yuboring.', { reply_markup: menuKeyboard() });

  const access = await accessFor(profile.email);
  if (!access.allowed) {
    return sendMessage(chatId, "❌ Sinov limiti tugagan yoki ruhsat yo'q. \"🔔 Obuna bo'lish\" orqali kvota sotib oling.", { reply_markup: menuKeyboard() });
  }

  await sendMessage(chatId, '⏳ Test tuzilyapti, biroz kuting (30-60 soniya)...');
  const isLong = clean.length >= 120;

  try {
    let slug;
    if (st.createMode === 'individual') {
      const source = isLong ? { mode: 'text', text: clean } : { mode: 'topic', topic: clean };
      const bank = await ai.generateIndividualBank(source, 'uz');
      const row = await quizzes.saveQuiz({
        mode: 'individual',
        title: clean.slice(0, 60),
        bank: bank,
        slotTemplate: QB.SLOT_TEMPLATE,
        source: 'topic',
        teacherEmail: profile.email
      });
      slug = row.slug;
    } else {
      const opts = { mode: isLong ? 'text' : 'topic', lang: 'uz', time: 20, count: 10 };
      if (isLong) opts.text = clean;
      else opts.topic = clean;
      const out = await ai.generateFilled(opts);
      const questions = (out.questions || []).slice();
      if (out.final) questions.push(out.final);
      if (!questions.length) throw new Error('empty_result');
      const row = await quizzes.saveQuiz({
        mode: 'fixed',
        title: out.title || clean.slice(0, 60),
        questions: questions,
        source: 'topic',
        teacherEmail: profile.email
      });
      slug = row.slug;
    }
    if (access.level === 'trial' && !access.admin) await users.consumeQuota(profile.email);
    const link = config.siteUrl + '/t/' + slug;
    await sendMessage(chatId, '✅ Test tayyor!\n' + link, { reply_markup: menuKeyboard() });
  } catch (e) {
    console.error('[telegramBot.handleTopicText]', e.message, e.detail || '');
    await sendMessage(chatId, "❌ Test tuzib bo'lmadi (" + String(e.message || 'xato').slice(0, 100) + "). Birozdan keyin qayta urinib ko'ring.", {
      reply_markup: menuKeyboard()
    });
  }
}

function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/* -------------------------------------------------------------- webhook */
async function handleUpdate(update) {
  try {
    if (update.message) {
      const m = update.message;
      const chatId = m.chat.id;
      const profile = profileFromTelegramUser(m.from || {});
      if (m.text && m.text.trim() === '/start') return handleStart(chatId, profile);
      if (m.photo && m.photo.length) {
        const st = chatState.get(chatId);
        if (st && st.step === 'await_receipt') {
          const best = m.photo[m.photo.length - 1];
          return handleReceiptPhoto(chatId, profile, best.file_id);
        }
        return;
      }
      if (m.text) {
        const st = chatState.get(chatId);
        if (st && st.step === 'await_topic') return handleTopicText(chatId, profile, m.text);
        if (st && st.step === 'await_amount') return handleAmountText(chatId, m.text);
        return handleStart(chatId, profile);
      }
      return;
    }
    if (update.callback_query) {
      const cq = update.callback_query;
      const chatId = cq.message && cq.message.chat && cq.message.chat.id;
      const profile = profileFromTelegramUser(cq.from || {});
      const data = String(cq.data || '');
      if (data.indexOf('approve_') === 0) {
        await handleApprove(cq.from || {}, cq.id, data);
        return;
      }
      await answerCallbackQuery(cq.id, '');
      if (data === 'menu_quota') return handleQuota(chatId, profile);
      return handleMenu(chatId, data);
    }
  } catch (e) {
    console.error('[telegramBot.handleUpdate]', e.message);
  }
}

module.exports = { handleUpdate, registerWebhook, webhookSecret };
