'use strict';
/* =========================================================================
   Host autentifikatsiyasi вЂ” Google yoki Telegram orqali.
   Google Identity Services brauzerda ID token (JWT) beradi, server esa uni
   Google'ning ochiq kalitlari bilan tekshiradi. Telegram Login Widget esa
   HMAC-SHA256 bilan imzolangan foydalanuvchi ma'lumotini beradi.
   ========================================================================= */

const crypto = require('crypto');
const config = require('./config');

const CERT_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];

let jwksCache = { keys: null, until: 0 };

async function getKeys() {
  if (jwksCache.keys && Date.now() < jwksCache.until) return jwksCache.keys;
  const res = await fetch(CERT_URL);
  if (!res.ok) throw new Error('jwks_fetch_failed');
  const data = await res.json();
  const ttl = (() => {
    const cc = res.headers.get('cache-control') || '';
    const m = cc.match(/max-age=(\d+)/);
    return m ? parseInt(m[1], 10) * 1000 : 3600e3;
  })();
  jwksCache = { keys: data.keys || [], until: Date.now() + Math.min(ttl, 6 * 3600e3) };
  return jwksCache.keys;
}

function b64urlToBuf(s) {
  return Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}
function b64urlJson(s) {
  return JSON.parse(b64urlToBuf(s).toString('utf8'));
}

/** Google ID tokenni tekshiradi va profilni qaytaradi. */
async function verifyGoogleIdToken(idToken) {
  if (!config.google.clientId) throw new Error('google_not_configured');
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) throw new Error('bad_token');

  const header = b64urlJson(parts[0]);
  const payload = b64urlJson(parts[1]);
  if (header.alg !== 'RS256') throw new Error('bad_alg');

  const keys = await getKeys();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('unknown_key');

  const pub = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const ok = crypto.verify(
    'RSA-SHA256',
    Buffer.from(parts[0] + '.' + parts[1]),
    pub,
    b64urlToBuf(parts[2])
  );
  if (!ok) throw new Error('bad_signature');

  const now = Math.floor(Date.now() / 1000);
  if (payload.exp && payload.exp < now - 60) throw new Error('expired');
  if (payload.iat && payload.iat > now + 300) throw new Error('bad_iat');
  if (ISSUERS.indexOf(payload.iss) < 0) throw new Error('bad_issuer');
  if (payload.aud !== config.google.clientId) throw new Error('bad_audience');
  if (payload.email_verified === false) throw new Error('email_unverified');

  return {
    sub: payload.sub,
    email: (payload.email || '').toLowerCase(),
    name: payload.name || (payload.email || '').split('@')[0] || 'Host',
    picture: payload.picture || ''
  };
}

// Telegram email bermaydi — tizim (admin ro'yxati, kvota, Supabase) email
// bo'yicha ishlagani uchun username/ID asosida BARQAROR soxta email
// yasaladi (masalan "asdaqobilov@telegram.quizai.uz"). MUHIM: shu bitta
// funksiya HAM Login Widget (server/auth.js), HAM Telegram bot
// (server/telegramBot.js) tomonidan ishlatiladi — aks holda bitta odam
// saytga va botga KIRGANDA turli email (demak turli hisob/kvota) hosil
// bo'lib qolardi.
function telegramEmail(id, username) {
  const u = String(username || '').trim().toLowerCase();
  return (u || 'id' + String(id)) + '@telegram.quizai.uz';
}

/**
 * Telegram Login Widget yuborgan ma'lumotni tekshiradi (rasmiy algoritm:
 * https://core.telegram.org/widgets/login#checking-authorization).
 */
function verifyTelegramAuth(data) {
  if (!config.telegram.botToken) throw new Error('telegram_not_configured');
  const raw = data || {};
  const hash = String(raw.hash || '');
  if (!hash) throw new Error('bad_token');

  const checkString = Object.keys(raw)
    .filter((k) => k !== 'hash' && raw[k] !== undefined && raw[k] !== null && raw[k] !== '')
    .sort()
    .map((k) => k + '=' + raw[k])
    .join('\n');
  const secretKey = crypto.createHash('sha256').update(config.telegram.botToken).digest();
  const expected = crypto.createHmac('sha256', secretKey).update(checkString).digest('hex');
  const a = Buffer.from(hash);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new Error('bad_signature');

  const now = Math.floor(Date.now() / 1000);
  const authDate = parseInt(raw.auth_date, 10) || 0;
  if (!authDate || now - authDate > 86400) throw new Error('expired');

  const id = String(raw.id || '').trim();
  if (!id) throw new Error('bad_token');
  const username = String(raw.username || '').trim().toLowerCase();
  const name = [raw.first_name, raw.last_name].filter(Boolean).join(' ').trim() || (username ? '@' + username : 'Telegram foydalanuvchi');
  const email = telegramEmail(id, username);

  return {
    sub: 'tg:' + id,
    email: email,
    name: name,
    picture: raw.photo_url || ''
  };
}

function isAllowed(email) {
  const list = config.google.allowlist;
  if (!list.length) return true;
  return list.indexOf(String(email || '').toLowerCase()) >= 0;
}

function isAdmin(email) {
  return config.admins.indexOf(String(email || '').toLowerCase()) >= 0;
}

/* -----------------------------------------------------------------------
   Sessiyalar вЂ” o'zini o'zi tasdiqlaydigan (imzolangan) token.
   Xotirada saqlanmaydi, shuning uchun server qayta ishga tushsa
   (masalan Render bepul tarifi uxlab-uyg'onganda) ham login o'chib
   ketmaydi вЂ” faqat token muddati tugaganda yoki foydalanuvchi
   "Chiqish"ni bosganda (brauzerdan token o'chirilganda) chiqadi.
   ----------------------------------------------------------------------- */
const TTL = 30 * 24 * 3600e3; // 30 kun

function b64uJson(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

function sign(payload) {
  const body = b64uJson(payload);
  const sig = crypto.createHmac('sha256', config.session.secret).update(body).digest('base64url');
  return body + '.' + sig;
}

function verify(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac('sha256', config.session.secret).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch (e) {
    return null;
  }
}

function createSession(profile) {
  const payload = {
    sub: profile.sub,
    name: profile.name,
    email: profile.email,
    picture: profile.picture || '',
    exp: Date.now() + TTL
  };
  return Object.assign({ token: sign(payload) }, payload);
}

function getSession(token) {
  const payload = verify(token);
  if (!payload) return null;
  if (payload.exp && Date.now() > payload.exp) return null;
  return Object.assign({ token: token }, payload);
}

// Stateless token вЂ” serverda o'chiriladigan narsa yo'q, brauzer tokenni
// o'zi tashlab yuboradi ("Chiqish" bosilganda).
function dropSession() {}

module.exports = { verifyGoogleIdToken, verifyTelegramAuth, telegramEmail, isAllowed, isAdmin, createSession, getSession, dropSession };

