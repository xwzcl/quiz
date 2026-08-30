'use strict';
/* =========================================================================
   O'qituvchilar (host) ro'yxatini Supabase'da yuritish.
   Google orqali kirganda upsert qilinadi: mavjud bo'lsa last_login/login_count
   yangilanadi, bo'lmasa yangi qator qo'shiladi.
   ========================================================================= */

const config = require('./config');

const TABLE = 'users';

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

async function upsertUser(profile) {
  if (!config.supabase.enabled) return null;
  const email = String(profile.email || '').toLowerCase();
  if (!email) return null;

  try {
    const find = await fetch(restUrl(TABLE) + '?email=eq.' + encodeURIComponent(email) + '&select=id,login_count', {
      headers: headers()
    });
    if (!find.ok) throw new Error('find_failed_' + find.status);
    const rows = await find.json();
    const now = new Date().toISOString();

    if (rows[0]) {
      await fetch(restUrl(TABLE) + '?email=eq.' + encodeURIComponent(email), {
        method: 'PATCH',
        headers: headers(),
        body: JSON.stringify({
          name: profile.name || '',
          picture: profile.picture || '',
          last_login: now,
          login_count: (rows[0].login_count || 1) + 1
        })
      });
    } else {
      await fetch(restUrl(TABLE), {
        method: 'POST',
        headers: headers({ Prefer: 'return=minimal' }),
        body: JSON.stringify({
          email: email,
          name: profile.name || '',
          picture: profile.picture || '',
          first_login: now,
          last_login: now,
          login_count: 1
        })
      });
    }
  } catch (e) {
    console.error('[users.upsertUser]', e.message);
  }
}

module.exports = { upsertUser };
