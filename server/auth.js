'use strict';
/* =========================================================================
   Host autentifikatsiyasi — FAQAT Google orqali.
   Google Identity Services brauzerda ID token (JWT) beradi, server esa uni
   Google'ning ochiq kalitlari bilan tekshiradi.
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

function isAllowed(email) {
  const list = config.google.allowlist;
  if (!list.length) return true;
  return list.indexOf(String(email || '').toLowerCase()) >= 0;
}

/* --------------------------------------------------------------- sessiyalar */
const sessions = new Map(); // token -> {token,sub,name,email,picture,at}
const TTL = 12 * 3600e3;

function createSession(profile) {
  const token = crypto.randomBytes(24).toString('base64url');
  const s = {
    token: token,
    sub: profile.sub,
    name: profile.name,
    email: profile.email,
    picture: profile.picture || '',
    at: Date.now()
  };
  sessions.set(token, s);
  return s;
}

function getSession(token) {
  const s = sessions.get(String(token || ''));
  if (!s) return null;
  if (Date.now() - s.at > TTL) {
    sessions.delete(s.token);
    return null;
  }
  s.at = Date.now();
  return s;
}

function dropSession(token) {
  sessions.delete(String(token || ''));
}

setInterval(() => {
  const now = Date.now();
  sessions.forEach((s, k) => {
    if (now - s.at > TTL) sessions.delete(k);
  });
}, 30 * 60e3).unref();

module.exports = { verifyGoogleIdToken, isAllowed, createSession, getSession, dropSession };
