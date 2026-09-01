'use strict';
/* =========================================================================
   O'qituvchilar (host) ro'yxatini Supabase'da yuritish + ruhsatlarni
   boshqarish.

   Ruhsat modeli (users.access_level):
     trial     — sinov: quota_limit ta test tuzishga ruhsat (standart 10)
     day       — access_until sanasigacha cheksiz
     unlimited — cheksiz, muddatsiz
     blocked   — bloklangan

   Migratsiya: server/migrations/001_users_access.sql
   Ustunlar hali qo'shilmagan bo'lsa ham kod xato bermaydi — eski
   sxemada hamma "unlimited" hisoblanadi (COLUMNS_READY = false).
   ========================================================================= */

const config = require('./config');

const TABLE = 'users';
const TRIAL_QUOTA = 10;
const LEVELS = ['trial', 'day', 'unlimited', 'blocked'];

// Ruhsat ustunlari mavjudligini birinchi so'rovdan keyin eslab qolamiz.
let columnsReady = null; // null = hali bilmaymiz

function headers(extra) {
  return Object.assign(
    {
      apikey: config.supabase.serviceKey,
      Authorization: 'Bearer ' + config.supabase.serviceKey,
      'Content-Type': 'application/json'
    },
    extra || {}
  );
}

function restUrl(path) {
  return config.supabase.url + '/rest/v1/' + path;
}

function eqEmail(email) {
  return '?email=eq.' + encodeURIComponent(String(email || '').toLowerCase());
}

/** Supabase'ga so'rov; xato bo'lsa matnli sababni tashlaydi.
    Kalit (apikey/Authorization) har bir so'rovga majburiy qo'shiladi —
    aks holda Supabase 401 qaytaradi. */
async function rq(path, opts) {
  const o = Object.assign({}, opts);
  o.headers = headers(o.headers);
  const res = await fetch(restUrl(path), o);
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const err = new Error('supabase_' + res.status);
    err.detail = text.slice(0, 400);
    throw err;
  }
  if (res.status === 204) return null;
  const raw = await res.text();
  return raw ? JSON.parse(raw) : null;
}

/* ------------------------------------------------------- ruhsat holati */

/** Qatordan foydalanuvchi ruhsat holatini hisoblaydi. */
function accessState(row, isAdmin) {
  if (isAdmin) {
    return { level: 'unlimited', allowed: true, admin: true, reason: '', until: null, remaining: null };
  }
  if (!row) {
    // Jadvalda yo'q (Supabase o'chirilgan yoki yozib ulgurmagan) — to'smaymiz.
    return { level: 'trial', allowed: true, admin: false, reason: '', until: null, remaining: TRIAL_QUOTA };
  }
  if (columnsReady === false) {
    return { level: 'unlimited', allowed: true, admin: false, reason: '', until: null, remaining: null };
  }

  const level = LEVELS.indexOf(row.access_level) >= 0 ? row.access_level : 'trial';
  const until = row.access_until || null;

  if (level === 'blocked') {
    return { level: level, allowed: false, admin: false, reason: 'blocked', until: null, remaining: 0 };
  }
  if (level === 'unlimited') {
    return { level: level, allowed: true, admin: false, reason: '', until: null, remaining: null };
  }
  if (level === 'day') {
    const ok = !!until && new Date(until).getTime() > Date.now();
    return {
      level: level,
      allowed: ok,
      admin: false,
      reason: ok ? '' : 'expired',
      until: until,
      remaining: null
    };
  }
  // trial
  const limit = Number.isFinite(row.quota_limit) ? row.quota_limit : TRIAL_QUOTA;
  const used = Number.isFinite(row.quota_used) ? row.quota_used : 0;
  const left = Math.max(0, limit - used);
  return {
    level: 'trial',
    allowed: left > 0,
    admin: false,
    reason: left > 0 ? '' : 'quota_exhausted',
    until: null,
    remaining: left,
    limit: limit,
    used: used
  };
}

/* --------------------------------------------------------- login upsert */

async function upsertUser(profile) {
  if (!config.supabase.enabled) return null;
  const email = String(profile.email || '').toLowerCase();
  if (!email) return null;

  const select = columnsReady === false
    ? 'id,login_count'
    : 'id,login_count,access_level,access_until,quota_limit,quota_used';

  try {
    let rows;
    try {
      rows = await rq(TABLE + eqEmail(email) + '&select=' + select);
      if (columnsReady === null && select.indexOf('access_level') >= 0) columnsReady = true;
    } catch (e) {
      // Ustunlar hali qo'shilmagan bo'lsa — eski sxema bilan davom etamiz.
      if (columnsReady === null) {
        columnsReady = false;
        rows = await rq(TABLE + eqEmail(email) + '&select=id,login_count');
      } else {
        throw e;
      }
    }

    const now = new Date().toISOString();

    if (rows && rows[0]) {
      const patch = {
        name: profile.name || '',
        picture: profile.picture || '',
        last_login: now,
        login_count: (rows[0].login_count || 1) + 1
      };
      await rq(TABLE + eqEmail(email), {
        method: 'PATCH',
        headers: headers({ Prefer: 'return=minimal' }),
        body: JSON.stringify(patch)
      });
      return Object.assign({ email: email }, rows[0]);
    }

    const insert = {
      email: email,
      name: profile.name || '',
      picture: profile.picture || '',
      first_login: now,
      last_login: now,
      login_count: 1
    };
    if (columnsReady !== false) {
      // Yangi foydalanuvchi: 10 ta test tuzishga sinov ruhsati.
      insert.access_level = 'trial';
      insert.quota_limit = TRIAL_QUOTA;
      insert.quota_used = 0;
      insert.updated_at = now;
    }
    await rq(TABLE, {
      method: 'POST',
      headers: headers({ Prefer: 'return=minimal' }),
      body: JSON.stringify(insert)
    });
    return insert;
  } catch (e) {
    console.error('[users.upsertUser]', e.message, e.detail || '');
    return null;
  }
}

/* ------------------------------------------------------------ o'qish */

async function getUser(email) {
  if (!config.supabase.enabled) return null;
  const e = String(email || '').toLowerCase();
  if (!e) return null;
  try {
    const rows = await rq(TABLE + eqEmail(e) + '&select=*');
    return (rows && rows[0]) || null;
  } catch (err) {
    console.error('[users.getUser]', err.message);
    return null;
  }
}

async function listUsers() {
  if (!config.supabase.enabled) return [];
  const rows = await rq(TABLE + '?select=*&order=last_login.desc.nullslast&limit=1000');
  if (columnsReady === null && rows && rows[0]) {
    columnsReady = Object.prototype.hasOwnProperty.call(rows[0], 'access_level');
  }
  return rows || [];
}

/* ------------------------------------------------------------ yozish */

/**
 * Ruhsatni o'zgartirish.
 * @param {string} email
 * @param {{level:string, days?:number, quotaLimit?:number, note?:string}} opts
 */
async function setAccess(email, opts) {
  if (!config.supabase.enabled) throw new Error('supabase_disabled');
  const e = String(email || '').toLowerCase();
  if (!e) throw new Error('no_email');

  const level = LEVELS.indexOf(opts.level) >= 0 ? opts.level : null;
  if (!level) throw new Error('bad_level');

  const patch = { access_level: level, updated_at: new Date().toISOString() };

  if (level === 'day') {
    const days = Math.max(1, Math.min(3650, parseInt(opts.days, 10) || 1));
    patch.access_until = new Date(Date.now() + days * 24 * 3600e3).toISOString();
  } else {
    patch.access_until = null;
  }

  if (level === 'trial') {
    const limit = Math.max(0, Math.min(100000, parseInt(opts.quotaLimit, 10) || TRIAL_QUOTA));
    patch.quota_limit = limit;
    if (opts.resetQuota !== false) patch.quota_used = 0;
  }

  if (typeof opts.note === 'string') patch.note = opts.note.slice(0, 300);

  await rq(TABLE + eqEmail(e), {
    method: 'PATCH',
    headers: headers({ Prefer: 'return=minimal' }),
    body: JSON.stringify(patch)
  });
  return await getUser(e);
}

/** Sinov kvotasini nolga qaytaradi (darajani o'zgartirmaydi). */
async function resetQuota(email) {
  if (!config.supabase.enabled) throw new Error('supabase_disabled');
  await rq(TABLE + eqEmail(email), {
    method: 'PATCH',
    headers: headers({ Prefer: 'return=minimal' }),
    body: JSON.stringify({ quota_used: 0, updated_at: new Date().toISOString() })
  });
  return await getUser(email);
}

async function deleteUser(email) {
  if (!config.supabase.enabled) throw new Error('supabase_disabled');
  const e = String(email || '').toLowerCase();
  if (!e) throw new Error('no_email');
  await rq(TABLE + eqEmail(e), { method: 'DELETE', headers: headers({ Prefer: 'return=minimal' }) });
  return true;
}

/**
 * Sinov rejimidagi foydalanuvchining kvotasidan bittasini yechadi.
 * Faqat access_level='trial' bo'lganda ta'sir qiladi.
 */
async function consumeQuota(email) {
  if (!config.supabase.enabled || columnsReady === false) return;
  const row = await getUser(email);
  if (!row || row.access_level !== 'trial') return;
  const used = (Number.isFinite(row.quota_used) ? row.quota_used : 0) + 1;
  try {
    await rq(TABLE + eqEmail(email), {
      method: 'PATCH',
      headers: headers({ Prefer: 'return=minimal' }),
      body: JSON.stringify({ quota_used: used, updated_at: new Date().toISOString() })
    });
  } catch (e) {
    console.error('[users.consumeQuota]', e.message);
  }
}

module.exports = {
  upsertUser,
  getUser,
  listUsers,
  setAccess,
  resetQuota,
  deleteUser,
  consumeQuota,
  accessState,
  TRIAL_QUOTA,
  LEVELS
};
