'use strict';
/* =========================================================================
   Admin panel — foydalanuvchilarni boshqarish.
   Faqat .env dagi ADMIN_EMAILS ro'yxatidagi hostlar uchun ko'rinadi;
   server tomonda ham har bir so'rov isAdmin bilan tekshiriladi.
   ========================================================================= */
(function () {
  const QZ = window.QZ;
  const $ = QZ.$;
  const esc = QZ.esc;

  let rows = [];
  let loaded = false;

  const LEVEL_UZ = {
    trial: 'Sinov',
    day: 'Kunlik',
    unlimited: 'Cheksiz',
    blocked: 'Bloklangan'
  };

  function token() {
    return (QZ.state.session && QZ.state.session.token) || '';
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d)) return '—';
    return d.toLocaleString('uz-UZ', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit'
    });
  }

  function daysLeft(iso) {
    if (!iso) return 0;
    return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400e3));
  }

  /** Ruhsat holatini rangli yorliq sifatida chizadi. */
  function badge(u) {
    const a = u.access || {};
    if (u.isAdmin) return '<span class="abadge is-admin">Admin</span>';
    if (a.level === 'blocked') return '<span class="abadge is-bad">Bloklangan</span>';
    if (a.level === 'unlimited') return '<span class="abadge is-ok">Cheksiz</span>';
    if (a.level === 'day') {
      if (!a.allowed) return '<span class="abadge is-bad">Muddati tugagan</span>';
      const d = daysLeft(a.until);
      return '<span class="abadge is-ok">Kunlik · ' + d + ' kun qoldi</span>';
    }
    const left = a.remaining == null ? 0 : a.remaining;
    const cls = left > 0 ? 'is-warn' : 'is-bad';
    return '<span class="abadge ' + cls + '">Sinov · ' + left + '/' + (a.limit || 0) + ' test</span>';
  }

  /* --------------------------------------------------------------- render */

  function visible() {
    const q = ($('#adminSearch').value || '').trim().toLowerCase();
    const f = $('#adminFilter').value || '';
    return rows.filter((u) => {
      if (q && (u.email + ' ' + u.name).toLowerCase().indexOf(q) < 0) return false;
      if (!f) return true;
      const a = u.access || {};
      if (f === 'expired') return a.level === 'day' && !a.allowed;
      return a.level === f;
    });
  }

  function render() {
    const list = visible();
    const tb = $('#adminRows');

    if (!list.length) {
      tb.innerHTML = '<tr><td colspan="5" class="admin-empty">Hech narsa topilmadi.</td></tr>';
    } else {
      tb.innerHTML = list.map(rowHtml).join('');
    }

    const total = rows.length;
    const unl = rows.filter((u) => (u.access || {}).level === 'unlimited' || u.isAdmin).length;
    const day = rows.filter((u) => (u.access || {}).level === 'day' && (u.access || {}).allowed).length;
    const tri = rows.filter((u) => (u.access || {}).level === 'trial').length;
    const blk = rows.filter((u) => (u.access || {}).level === 'blocked').length;
    $('#adminStats').innerHTML =
      '<span class="pill">Jami: ' + total + '</span>' +
      '<span class="pill">Cheksiz: ' + unl + '</span>' +
      '<span class="pill">Kunlik: ' + day + '</span>' +
      '<span class="pill">Sinov: ' + tri + '</span>' +
      '<span class="pill">Bloklangan: ' + blk + '</span>';
  }

  function rowHtml(u) {
    const av = u.picture
      ? '<span class="admin-av" style="background-image:url(' + esc(u.picture) + ')"></span>'
      : '<span class="admin-av">' + esc((u.name || u.email || '?').charAt(0).toUpperCase()) + '</span>';

    const acts = u.isAdmin
      ? '<span class="hint">— himoyalangan —</span>'
      : [
          '<button type="button" class="btn btn-quiet btn-sm" data-act="unlimited">Cheksiz</button>',
          '<span class="admin-days">',
          '<input type="number" min="1" max="365" value="1" data-days aria-label="Kun soni" />',
          '<button type="button" class="btn btn-quiet btn-sm" data-act="day">Kun berish</button>',
          '</span>',
          '<button type="button" class="btn btn-quiet btn-sm" data-act="trial">Sinov (10)</button>',
          (u.access || {}).level === 'blocked'
            ? '<button type="button" class="btn btn-quiet btn-sm" data-act="unblock">Blokni yechish</button>'
            : '<button type="button" class="btn btn-quiet btn-sm" data-act="blocked">Bloklash</button>',
          '<button type="button" class="btn btn-danger btn-sm" data-act="delete">O‘chirish</button>'
        ].join('');

    return (
      '<tr data-email="' + esc(u.email) + '">' +
      '<td><div class="admin-user">' + av +
      '<span><b>' + esc(u.name || '—') + '</b><small>' + esc(u.email) + '</small></span>' +
      '</div></td>' +
      '<td>' + badge(u) + (u.access && u.access.level === 'day' && u.access.until
        ? '<small class="admin-until">' + esc(fmtDate(u.access.until)) + '</small>' : '') + '</td>' +
      '<td>' + (u.login_count || 0) + '</td>' +
      '<td><small>' + esc(fmtDate(u.last_login)) + '</small></td>' +
      '<td><div class="admin-acts">' + acts + '</div></td>' +
      '</tr>'
    );
  }

  /* ----------------------------------------------------------------- API */

  async function load() {
    $('#adminErr').textContent = '';
    $('#adminStatus').textContent = 'Yuklanmoqda…';
    try {
      const r = await fetch('/api/admin/users?token=' + encodeURIComponent(token()));
      const d = await r.json();
      if (!d.ok) {
        const e = new Error(d.error || 'list_failed');
        e.detail = d.detail || '';
        throw e;
      }
      rows = d.users || [];
      loaded = true;
      $('#adminStatus').textContent = rows.length + ' foydalanuvchi';
      render();
    } catch (e) {
      $('#adminStatus').textContent = '';
      $('#adminErr').textContent = errText(e.message) + (e.detail ? ' (' + e.detail + ')' : '');
    }
  }

  function errText(code) {
    const map = {
      no_session: 'Sessiya tugagan — qaytadan kiring.',
      not_admin: 'Sizda admin huquqi yo‘q.',
      supabase_not_configured: 'Supabase sozlanmagan (SUPABASE_URL / SUPABASE_SERVICE_KEY).',
      list_failed: 'Ro‘yxatni olib bo‘lmadi. Migratsiya bajarilganini tekshiring.',
      update_failed: 'Saqlab bo‘lmadi.',
      delete_failed: 'O‘chirib bo‘lmadi.',
      cannot_delete_self: 'O‘zingizni o‘chira olmaysiz.',
      cannot_delete_admin: 'Adminni o‘chirib bo‘lmaydi.',
      cannot_block_self: 'O‘zingizni bloklay olmaysiz.',
      not_allowed: 'Bu amalga huquqingiz yo‘q.',
      not_found: 'Topilmadi.'
    };
    return map[code] || ('Xato: ' + code);
  }

  async function post(path, body) {
    const r = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ token: token() }, body))
    });
    const d = await r.json();
    if (!d.ok) throw new Error(d.error || 'failed');
    return d;
  }

  async function act(email, action, tr) {
    $('#adminErr').textContent = '';
    try {
      if (action === 'delete') {
        if (!confirm(email + ' — foydalanuvchi butunlay o‘chiriladi. Davom etamizmi?')) return;
        await post('/api/admin/users/delete', { email: email });
        rows = rows.filter((u) => u.email !== email);
        QZ.toast('O‘chirildi', 'ok');
        render();
        return;
      }

      const payload = { email: email };
      if (action === 'day') {
        const inp = tr.querySelector('[data-days]');
        payload.level = 'day';
        payload.days = Math.max(1, Math.min(365, parseInt(inp && inp.value, 10) || 1));
      } else if (action === 'unblock' || action === 'trial') {
        payload.level = 'trial';
        payload.quotaLimit = 10;
      } else {
        payload.level = action; // unlimited | blocked
      }

      const d = await post('/api/admin/users/access', payload);
      const u = rows.find((x) => x.email === email);
      if (u) u.access = d.access;
      QZ.toast('Ruhsat yangilandi', 'ok');
      render();
    } catch (e) {
      $('#adminErr').textContent = errText(e.message);
    }
  }

  /* ------------------------------------------------- saqlangan testlar
     Admin (yoki test egasi) saqlangan testni o'chira oladi. Server
     /api/quizzes/delete da huquqni yana tekshiradi. */
  let quizRows = [];
  let quizLoaded = false;

  function quizVisible() {
    const q = ($('#quizSearch').value || '').trim().toLowerCase();
    if (!q) return quizRows;
    return quizRows.filter((r) =>
      ((r.title || '') + ' ' + (r.topic || '') + ' ' + (r.book_title || '') + ' ' + (r.subject || '') + ' ' + (r.teacher_email || ''))
        .toLowerCase()
        .indexOf(q) >= 0
    );
  }

  function quizRowHtml(r) {
    const meta = [r.grade ? r.grade + '-sinf' : '', r.subject || ''].filter(Boolean).join(' · ') || '—';
    const sub = r.topic || r.book_title || '';
    return (
      '<tr data-slug="' + esc(r.slug) + '">' +
      '<td><b>' + esc(r.title || r.slug) + '</b>' +
      (sub ? '<small class="admin-until">' + esc(sub) + '</small>' : '') +
      '<small class="admin-until">/t/' + esc(r.slug) + '</small></td>' +
      '<td>' + esc(meta) + '</td>' +
      '<td><small>' + esc(r.teacher_email || '—') + '</small></td>' +
      '<td><small>' + esc(fmtDate(r.created_at)) + '</small></td>' +
      '<td><div class="admin-acts">' +
      (r.canDelete
        ? '<button type="button" class="btn btn-danger btn-sm" data-qact="delete">O‘chirish</button>'
        : '<span class="hint">— huquq yo‘q —</span>') +
      '</div></td>' +
      '</tr>'
    );
  }

  function renderQuizzes() {
    const list = quizVisible();
    const tb = $('#quizRows');
    if (!tb) return;
    tb.innerHTML = list.length
      ? list.map(quizRowHtml).join('')
      : '<tr><td colspan="5" class="admin-empty">Saqlangan test topilmadi.</td></tr>';
    $('#quizStatus').textContent = quizRows.length + ' test';
  }

  async function loadQuizzes() {
    if (!$('#quizRows')) return;
    $('#quizErr').textContent = '';
    $('#quizStatus').textContent = 'Yuklanmoqda…';
    try {
      const r = await fetch('/api/quizzes/list?token=' + encodeURIComponent(token()));
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'list_failed');
      quizRows = d.quizzes || [];
      quizLoaded = true;
      renderQuizzes();
    } catch (e) {
      $('#quizStatus').textContent = '';
      $('#quizErr').textContent = errText(e.message);
    }
  }

  async function deleteQuiz(slug) {
    const row = quizRows.find((x) => x.slug === slug);
    const name = (row && (row.title || row.slug)) || slug;
    if (!confirm('«' + name + '» testi butunlay o‘chiriladi. Havola ham ishlamaydi. Davom etamizmi?')) return;
    $('#quizErr').textContent = '';
    try {
      const r = await fetch('/api/quizzes/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token(), slug: slug })
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'delete_failed');
      quizRows = quizRows.filter((x) => x.slug !== slug);
      QZ.toast('Test o‘chirildi', 'ok');
      renderQuizzes();
    } catch (e) {
      $('#quizErr').textContent = errText(e.message);
    }
  }

  /* ---------------------------------------------------------------- ochish */

  function open() {
    QZ.show('admin');
    if (!loaded) load();
    else render();
    if (!quizLoaded) loadQuizzes();
    else renderQuizzes();
  }

  function wire() {
    $('#adminReload').addEventListener('click', load);
    $('#adminSearch').addEventListener('input', render);
    $('#adminFilter').addEventListener('change', render);
    $('#adminRows').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const tr = btn.closest('tr');
      if (!tr) return;
      act(tr.dataset.email, btn.dataset.act, tr);
    });

    if ($('#quizReload')) $('#quizReload').addEventListener('click', loadQuizzes);
    if ($('#quizSearch')) $('#quizSearch').addEventListener('input', renderQuizzes);
    if ($('#quizRows'))
      $('#quizRows').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-qact]');
        if (!btn) return;
        const tr = btn.closest('tr');
        if (tr) deleteQuiz(tr.dataset.slug);
      });
  }

  QZ.admin = {
    open: open,
    load: load,
    init: wire,
    invalidate: () => {
      loaded = false;
      quizLoaded = false;
    }
  };
})();
