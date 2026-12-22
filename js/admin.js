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
      not_found: 'Topilmadi.',
      load_failed: 'Testni ochib bo‘lmadi.',
      bad_title: 'Nomi bo‘sh bo‘lmasin.',
      no_questions: 'To‘liq savol topilmadi — kamida bittasi to‘liq bo‘lishi kerak.',
      nothing_to_update: 'O‘zgarish yo‘q.',
      individual_no_edit: 'Individual test savollari tahrirlanmaydi (faqat nomi/mavzusi).',
      no_slugs: 'Hech narsa belgilanmagan.'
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
     Admin (yoki test egasi) saqlangan testni tahrirlaydi va o'chiradi.
     Server /api/quizzes/update, /delete, /bulk-delete da huquqni yana
     tekshiradi — bu yerdagi tugmalar faqat qulaylik uchun. */
  let quizRows = [];
  let quizLoaded = false;
  const picked = new Set(); // belgilangan slug'lar (ko'p tanlab o'chirish)

  function quizFilters() {
    return {
      q: (($('#quizSearch') && $('#quizSearch').value) || '').trim().toLowerCase(),
      subject: ($('#quizSubject') && $('#quizSubject').value) || '',
      grade: ($('#quizGrade') && $('#quizGrade').value) || '',
      topic: ($('#quizTopic') && $('#quizTopic').value) || ''
    };
  }

  function quizVisible() {
    const f = quizFilters();
    return quizRows.filter((r) => {
      if (f.subject && r.subject !== f.subject) return false;
      if (f.grade && String(r.grade || '') !== f.grade) return false;
      if (f.topic && (r.topic || '') !== f.topic) return false;
      if (!f.q) return true;
      return (
        ((r.title || '') + ' ' + (r.topic || '') + ' ' + (r.book_title || '') + ' ' + (r.subject || '') + ' ' + (r.teacher_email || ''))
          .toLowerCase()
          .indexOf(f.q) >= 0
      );
    });
  }

  function fillSelect(sel, values, suffix) {
    if (!sel) return;
    const cur = sel.value;
    sel.innerHTML =
      '<option value="">— barchasi —</option>' +
      values.map((v) => '<option value="' + esc(v) + '">' + esc(v) + (suffix || '') + '</option>').join('');
    sel.value = values.indexOf(cur) >= 0 ? cur : '';
  }

  /* Filtrlar bir-biriga qarab yangilanadi: fan tanlansa faqat o'sha fandagi
     sinflar, sinf tanlansa faqat o'sha sinfdagi mavzular ko'rsatiladi. */
  function refreshQuizFilterOptions() {
    const subjSel = $('#quizSubject');
    const gradeSel = $('#quizGrade');
    const topicSel = $('#quizTopic');
    if (!subjSel) return;
    const subjects = Array.from(new Set(quizRows.map((r) => r.subject).filter(Boolean))).sort();
    fillSelect(subjSel, subjects);
    const bySubject = quizRows.filter((r) => !subjSel.value || r.subject === subjSel.value);
    const grades = Array.from(new Set(bySubject.map((r) => r.grade).filter((g) => g != null))).sort((a, b) => a - b);
    fillSelect(gradeSel, grades.map(String), '-sinf');
    const byGrade = bySubject.filter((r) => !gradeSel.value || String(r.grade || '') === gradeSel.value);
    const topics = Array.from(new Set(byGrade.map((r) => r.topic).filter(Boolean))).sort();
    fillSelect(topicSel, topics);
  }

  function quizRowHtml(r) {
    const meta = [r.grade ? r.grade + '-sinf' : '', r.subject || ''].filter(Boolean).join(' · ') || '—';
    const sub = r.topic || r.book_title || '';
    // Individual (AI banki) testning savollari ro'yxat emas — ular tahrirlagichda
    // ochilmaydi, faqat nomi/mavzusi o'zgartiriladi.
    const canQuestions = r.canDelete && r.mode !== 'individual';
    return (
      '<tr data-slug="' + esc(r.slug) + '">' +
      '<td class="admin-pick-col">' +
      (r.canDelete
        ? '<input type="checkbox" data-qpick aria-label="Belgilash"' + (picked.has(r.slug) ? ' checked' : '') + ' />'
        : '') +
      '</td>' +
      '<td><b>' + esc(r.title || r.slug) + '</b>' +
      (r.mode === 'individual' ? ' <span class="abadge is-warn">individual</span>' : '') +
      (sub ? '<small class="admin-until">' + esc(sub) + '</small>' : '') +
      '<small class="admin-until">/t/' + esc(r.slug) + '</small></td>' +
      '<td>' + esc(meta) + '</td>' +
      '<td><small>' + esc(r.teacher_email || '—') + '</small></td>' +
      '<td><small>' + esc(fmtDate(r.created_at)) + '</small></td>' +
      '<td><div class="admin-acts">' +
      (r.canDelete
        ? '<button type="button" class="btn btn-quiet btn-sm" data-qact="edit">Tahrirlash</button>' +
          (canQuestions ? '<button type="button" class="btn btn-quiet btn-sm" data-qact="questions">Savollar</button>' : '') +
          '<button type="button" class="btn btn-danger btn-sm" data-qact="delete">O‘chirish</button>'
        : '<span class="hint">— huquq yo‘q —</span>') +
      '</div></td>' +
      '</tr>'
    );
  }

  /* Belgilash paneli: nechta test belgilangani va "hammasini belgilash"
     katakchasining holati. Belgilangan test ro'yxatdan chiqib ketsa
     (filtr o'zgarsa) sanoq faqat ko'rinib turganlarni hisoblaydi — shunda
     "3 ta belgilandi" deb turib, ko'rinmayotgan testni o'chirib qo'ymaydi. */
  function refreshPickUi(list) {
    const shown = list.filter((r) => r.canDelete);
    const n = shown.filter((r) => picked.has(r.slug)).length;
    const bar = $('#quizBulkBar');
    if (bar) bar.hidden = n === 0;
    const info = $('#quizPickedInfo');
    if (info) info.textContent = n + ' ta belgilandi';
    const all = $('#quizPickAll');
    if (all) {
      all.checked = n > 0 && n === shown.length;
      all.indeterminate = n > 0 && n < shown.length;
      all.disabled = !shown.length;
    }
  }

  function renderQuizzes() {
    const list = quizVisible();
    const tb = $('#quizRows');
    if (!tb) return;
    tb.innerHTML = list.length
      ? list.map(quizRowHtml).join('')
      : '<tr><td colspan="6" class="admin-empty">Saqlangan test topilmadi.</td></tr>';
    const f = quizFilters();
    const filtered = f.q || f.subject || f.grade || f.topic;
    $('#quizStatus').textContent = filtered
      ? list.length + ' / ' + quizRows.length + ' test'
      : quizRows.length + ' test';
    refreshPickUi(list);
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
      // O'chib ketgan testlarning belgisi qolib qolmasin.
      const alive = new Set(quizRows.map((x) => x.slug));
      Array.from(picked).forEach((s) => { if (!alive.has(s)) picked.delete(s); });
      refreshQuizFilterOptions();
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
      await post('/api/quizzes/delete', { slug: slug });
      quizRows = quizRows.filter((x) => x.slug !== slug);
      picked.delete(slug);
      QZ.toast('Test o‘chirildi', 'ok');
      refreshQuizFilterOptions();
      renderQuizzes();
    } catch (e) {
      $('#quizErr').textContent = errText(e.message);
    }
  }

  /* Belgilangan testlarni birdan o'chirish (mavzu bo'yicha tozalash).
     Faqat ko'rinib turgan (filtrdan o'tgan) belgilar hisobga olinadi. */
  async function deletePicked() {
    const shown = quizVisible().filter((r) => r.canDelete && picked.has(r.slug));
    if (!shown.length) return;
    const names = shown.slice(0, 5).map((r) => '• ' + (r.title || r.slug)).join('\n');
    const more = shown.length > 5 ? '\n… va yana ' + (shown.length - 5) + ' ta' : '';
    if (!confirm(shown.length + ' ta test butunlay o‘chiriladi (havolalari ham ishlamaydi):\n\n' + names + more + '\n\nDavom etamizmi?')) return;
    $('#quizErr').textContent = '';
    const btn = $('#quizBulkDelete');
    if (btn) btn.disabled = true;
    try {
      const slugs = shown.map((r) => r.slug);
      const d = await post('/api/quizzes/bulk-delete', { slugs: slugs });
      const gone = new Set(slugs);
      quizRows = quizRows.filter((x) => !gone.has(x.slug));
      slugs.forEach((s) => picked.delete(s));
      QZ.toast((d.removed != null ? d.removed : slugs.length) + ' ta test o‘chirildi', 'ok');
      refreshQuizFilterOptions();
      renderQuizzes();
    } catch (e) {
      $('#quizErr').textContent = errText(e.message);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* ------------------------------------------- nom / sinf / fan / mavzu tahriri
     Havola (slug) ATAYLAB o'zgarmaydi: o'qituvchi tarqatgan /t/... link ishlab
     turishi kerak. Shuning uchun oynada slug faqat ko'rsatiladi. */
  let editSlug = null;

  function openQuizEdit(slug) {
    const row = quizRows.find((x) => x.slug === slug);
    if (!row || !$('#quizEditModal')) return;
    editSlug = slug;
    $('#quizEditSlug').textContent = 'Havola o‘zgarmaydi: /t/' + slug;
    $('#quizEditTitle').value = row.title || '';
    $('#quizEditGrade').value = row.grade != null ? row.grade : '';
    $('#quizEditSubject').value = row.subject || '';
    $('#quizEditTopic').value = row.topic || '';
    $('#quizEditErr').textContent = '';
    $('#quizEditModal').hidden = false;
    $('#quizEditTitle').focus();
  }

  function closeQuizEdit() {
    editSlug = null;
    if ($('#quizEditModal')) $('#quizEditModal').hidden = true;
  }

  async function saveQuizEdit() {
    if (!editSlug) return;
    const title = ($('#quizEditTitle').value || '').trim();
    if (!title) {
      $('#quizEditErr').textContent = 'Nomi bo‘sh bo‘lmasin.';
      return;
    }
    const slug = editSlug;
    const btn = $('#quizEditSave');
    btn.disabled = true;
    $('#quizEditErr').textContent = '';
    try {
      const d = await post('/api/quizzes/update', {
        slug: slug,
        title: title,
        grade: $('#quizEditGrade').value || '',
        subject: ($('#quizEditSubject').value || '').trim(),
        topic: ($('#quizEditTopic').value || '').trim()
      });
      const row = quizRows.find((x) => x.slug === slug);
      if (row) {
        // Serverdan qaytgan qatorga ishonamiz (u chegaralarni qo'llagan);
        // qaytmasa — kiritilgan qiymatlarni joyiga qo'yamiz.
        if (d.quiz) {
          row.title = d.quiz.title;
          row.grade = d.quiz.grade;
          row.subject = d.quiz.subject;
          row.topic = d.quiz.topic;
        } else {
          const g = parseInt($('#quizEditGrade').value, 10);
          row.title = title;
          row.grade = Number.isFinite(g) ? g : null;
          row.subject = ($('#quizEditSubject').value || '').trim() || null;
          row.topic = ($('#quizEditTopic').value || '').trim() || null;
        }
      }
      closeQuizEdit();
      QZ.toast('Saqlandi', 'ok');
      refreshQuizFilterOptions();
      renderQuizzes();
    } catch (e) {
      $('#quizEditErr').textContent = errText(e.message);
    } finally {
      btn.disabled = false;
    }
  }

  /* "Savollar" — testni tahrirlagichda ochadi. Saqlash tahrirlagichdagi
     "O'zgarishlarni saqlash" tugmasi bilan, aynan shu havolaning ustiga. */
  async function editQuestions(slug) {
    $('#quizErr').textContent = '';
    try {
      const r = await fetch('/api/quizzes/' + encodeURIComponent(slug));
      const d = await r.json();
      if (!d.ok || !d.quiz) throw new Error(d.error || 'not_found');
      if (!QZ.editor) throw new Error('load_failed');
      QZ.editor.resetView();
      QZ.editor.loadSaved(d.quiz, { edit: true });
      QZ.show('dash');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      $('#quizErr').textContent = errText(e.message);
    }
  }

  /* ---------------------------------------------------------------- ochish */

  // Fan (subject) nomidagi eski katta-kichik harf farqini (masalan
  // "Informatika" va "informatika" ikkita alohida fan bo'lib ko'rinishi)
  // admin panel ochilganda O'ZI, sezdirmasdan bir marta tekislaydi —
  // o'qituvchi/admin hech narsa bosishi shart emas. Bir sessiyada faqat
  // bir marta yuboriladi (ortiqcha so'rov yubormaslik uchun), va xavfsiz —
  // necha marta chaqirilsa ham hech narsani buzmaydi.
  let subjectCaseChecked = false;
  function autoFixSubjectCase() {
    if (subjectCaseChecked) return;
    subjectCaseChecked = true;
    fetch('/api/admin/normalize-subjects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: token() })
    })
      .then((r) => r.json())
      .then((d) => {
        if (d.ok && d.fixed > 0) {
          QZ.toast(d.fixed + " ta eski testning fan nomi avtomatik tuzatildi.", 'ok');
          if (quizLoaded) loadQuizzes();
        }
      })
      .catch(() => {});
  }

  /* ------------------------------------------------- Tab almashish */
  let activeAdminTab = 'avatars';

  function switchTab(tab) {
    activeAdminTab = tab || 'avatars';

    const tabAvatars = $('#adminTabAvatars');
    const tabUsers = $('#adminTabUsers');
    const tabQuizzes = $('#adminTabQuizzes');

    const secAvatars = $('#adminSecAvatars');
    const secUsers = $('#adminSecUsers');
    const secQuizzes = $('#adminSecQuizzes');

    const mainTitle = $('#adminMainTitle');
    const subTitle = $('#adminSub');

    if (tabAvatars) {
      tabAvatars.className = activeAdminTab === 'avatars' ? 'btn btn-primary' : 'btn btn-quiet';
      tabAvatars.style.fontWeight = activeAdminTab === 'avatars' ? '700' : '600';
    }
    if (tabUsers) {
      tabUsers.className = activeAdminTab === 'users' ? 'btn btn-primary' : 'btn btn-quiet';
      tabUsers.style.fontWeight = activeAdminTab === 'users' ? '700' : '600';
    }
    if (tabQuizzes) {
      tabQuizzes.className = activeAdminTab === 'quizzes' ? 'btn btn-primary' : 'btn btn-quiet';
      tabQuizzes.style.fontWeight = activeAdminTab === 'quizzes' ? '700' : '600';
    }

    if (secAvatars) secAvatars.style.display = activeAdminTab === 'avatars' ? 'block' : 'none';
    if (secUsers) secUsers.style.display = activeAdminTab === 'users' ? 'block' : 'none';
    if (secQuizzes) secQuizzes.style.display = activeAdminTab === 'quizzes' ? 'block' : 'none';

    if (mainTitle && subTitle) {
      if (activeAdminTab === 'avatars') {
        mainTitle.textContent = 'Avatarlarni boshqarish';
        subTitle.textContent = 'Saytga yangi rasmlar qo‘yish, ismini tahrirlash va o‘chirish.';
      } else if (activeAdminTab === 'users') {
        mainTitle.textContent = 'Foydalanuvchilarni boshqarish';
        subTitle.textContent = 'Ruhsat berish, muddat belgilash va o‘chirish.';
      } else if (activeAdminTab === 'quizzes') {
        mainTitle.textContent = 'Saqlangan testlar';
        subTitle.textContent = 'Testlarni tahrirlash, savollarni o‘zgartirish va o‘chirish.';
      }
    }

    if (activeAdminTab === 'avatars') {
      loadAvatars();
    } else if (activeAdminTab === 'users') {
      if (!loaded) load();
      else render();
    } else if (activeAdminTab === 'quizzes') {
      if (!quizLoaded) loadQuizzes();
      else renderQuizzes();
    }
  }

  /* ------------------------------------------------- avatarlar boshqaruvi */
  let avatarList = [];
  let avatarsLoaded = false;

  async function loadAvatars() {
    const errEl = $('#avErr');
    const statusEl = $('#avStatus');
    if (errEl) errEl.textContent = '';
    if (statusEl) statusEl.textContent = 'Yuklanmoqda…';
    try {
      const r = await fetch('/api/admin/avatars?token=' + encodeURIComponent(token()) + '&t=' + Date.now());
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Yuklab bo‘lmadi');
      avatarList = d.avatars || [];
      avatarsLoaded = true;
      if (statusEl) statusEl.textContent = 'Jami: ' + avatarList.length + ' ta avatar';
      renderAvatars();
    } catch (e) {
      if (statusEl) statusEl.textContent = '';
      if (errEl) errEl.textContent = e.message;
    }
  }

  /* ------------------------------------------------- Katta avatar preview */
  function showAdminAvatarPreview(imgWrap, avId, label) {
    let card = document.getElementById('av7xCard');
    if (!card) {
      card = document.createElement('div');
      card.id = 'av7xCard';
      card.className = 'av-hover-card';
      card.setAttribute('aria-hidden', 'true');
      document.body.appendChild(card);
    }

    const src = '/avatar/' + encodeURIComponent(avId) + '?v=' + Date.now();
    card.innerHTML =
      '<div class="av-hover-card-img-wrap"><img class="av-hover-card-img" src="' + src + '" alt="' + esc(label) + '" width="310" height="310" decoding="async"></div>' +
      '<div class="av-hover-card-meta"><div class="av-hover-card-name" style="font-size:16px; font-weight:800; color:#ffd700;">' + esc(label || avId) + '</div><div style="font-size:11px; color:#8b949e; margin-top:2px; font-family:monospace;">' + esc(avId) + '</div></div>';
    card.hidden = false;

    const rect = imgWrap.getBoundingClientRect();
    const cardWidth = 334;
    const cardHeight = 380;
    const pad = 16;

    let left, top;
    if (rect.right + pad + cardWidth <= window.innerWidth) {
      left = rect.right + pad;
      top = Math.max(pad, Math.min(window.innerHeight - cardHeight - pad, rect.top + rect.height / 2 - cardHeight / 2));
    } else if (rect.left - pad - cardWidth >= 0) {
      left = rect.left - pad - cardWidth;
      top = Math.max(pad, Math.min(window.innerHeight - cardHeight - pad, rect.top + rect.height / 2 - cardHeight / 2));
    } else {
      left = Math.max(pad, (window.innerWidth - cardWidth) / 2);
      top = Math.max(pad, Math.min(window.innerHeight - cardHeight - pad, rect.bottom + 10));
      if (top + cardHeight > window.innerHeight) top = Math.max(pad, rect.top - cardHeight - 10);
    }

    card.style.left = Math.round(left) + 'px';
    card.style.top = Math.round(top) + 'px';
  }

  function hideAdminAvatarPreview() {
    const card = document.getElementById('av7xCard');
    if (card) card.hidden = true;
  }

  function openAvatarModal(avId, label) {
    hideAdminAvatarPreview();
    const modal = $('#avatarPreviewModal');
    const img = $('#avModalImg');
    const title = $('#avModalTitle');
    const sub = $('#avModalSub');
    if (!modal) return;
    if (img) img.src = '/avatar/' + encodeURIComponent(avId) + '?v=' + Date.now();
    if (title) title.textContent = label || avId;
    if (sub) sub.textContent = avId;
    modal.hidden = false;
  }

  function closeAvatarModal() {
    const modal = $('#avatarPreviewModal');
    if (modal) modal.hidden = true;
  }

  function renderAvatars() {
    const grid = $('#adminAvatarGrid');
    if (!grid) return;
    const q = ($('#avSearch') && $('#avSearch').value || '').trim().toLowerCase();
    const sort = ($('#avSort') && $('#avSort').value) || 'newest';

    let list = avatarList.filter((av) => {
      if (!q) return true;
      return (av.label || '').toLowerCase().indexOf(q) >= 0 || (av.id || '').toLowerCase().indexOf(q) >= 0;
    });

    if (sort === 'newest') {
      list = list.slice().reverse();
    } else if (sort === 'az') {
      list = list.slice().sort((a, b) => (a.label || '').localeCompare(b.label || '', 'uz'));
    }

    if (!list.length) {
      grid.innerHTML = '<p class="hint" style="grid-column: 1 / -1; padding: 20px; text-align: center;">Avatarlar topilmadi.</p>';
      return;
    }

    grid.innerHTML = list.map((av) => {
      // Admin panelida rasm hira bo'lmasligi uchun HD sifatli asosiy rasm ko'rsatiladi
      const fullUrl = '/avatar/' + encodeURIComponent(av.id) + '?v=' + Date.now();
      const thumbUrl = '/avatar/thumb/' + encodeURIComponent(av.id) + '?v=' + Date.now();
      return (
        '<div style="background:var(--bg-card,#1e2026); border:1px solid var(--border,#2d3139); border-radius:12px; padding:12px; display:flex; flex-direction:column; align-items:center; text-align:center; position:relative; overflow:visible; box-shadow:0 4px 12px rgba(0,0,0,0.15);">' +
          '<div class="av-zoom-card-img" data-av-zoom="' + esc(av.id) + '" data-av-label="' + esc(av.label) + '" style="position:relative; width:84px; height:84px; margin-bottom:8px; cursor:zoom-in;" title="Kattalashtirish (ustiga borsangiz yoki bossangiz katta bo‘ladi)">' +
            '<img src="' + esc(fullUrl) + '" alt="' + esc(av.label) + '" style="width:100%; height:100%; border-radius:50%; object-fit:cover; border:2.5px solid #f5c518; background:#111; box-shadow:0 0 10px rgba(245,197,24,0.25);" loading="lazy" onerror="this.src=\'' + esc(thumbUrl) + '\'"/>' +
          '</div>' +
          '<div style="font-size:13px; font-weight:700; line-height:1.2; height:30px; overflow:hidden; text-overflow:ellipsis; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; margin-bottom:4px; color:#fff;" title="' + esc(av.label) + '">' + esc(av.label) + '</div>' +
          '<div style="font-size:10px; color:var(--text-sub,#8b949e); margin-bottom:10px; font-family:monospace; background:rgba(255,255,255,0.06); padding:2px 6px; border-radius:4px;">' + esc(av.id) + '</div>' +
          '<div style="display:flex; gap:6px; width:100%; justify-content:center; margin-top:auto;">' +
            '<button class="btn btn-quiet btn-sm" type="button" data-av-edit="' + esc(av.id) + '" data-av-label="' + esc(av.label) + '" title="Ismini o‘zgartirish" style="flex:1; padding:4px 6px; font-size:11px; font-weight:600;">✏️ Tahrirlash</button>' +
            '<button class="btn btn-danger btn-sm" type="button" data-av-del="' + esc(av.id) + '" title="O‘chirish" style="padding:4px 8px; font-size:11px;">🗑</button>' +
          '</div>' +
        '</div>'
      );
    }).join('');
  }

  async function handleAvatarUpload() {
    const fileInp = $('#avNewFile');
    const nameInp = $('#avNewName');
    const modeInp = $('#avNewMode');
    const btn = $('#avUploadBtn');
    const errEl = $('#avErr');

    if (!fileInp || !fileInp.files || !fileInp.files[0]) {
      if (errEl) errEl.textContent = 'Iltimos, rasm faylini tanlang.';
      return;
    }
    const label = (nameInp && nameInp.value || '').trim();
    if (!label) {
      if (errEl) errEl.textContent = 'Iltimos, avatar egasining ismini yozing.';
      return;
    }

    if (errEl) errEl.textContent = '';
    btn.disabled = true;
    const origText = btn.textContent;
    btn.textContent = 'Yuklanmoqda…';

    try {
      const file = fileInp.files[0];
      const reader = new FileReader();
      const base64 = await new Promise((resolve, reject) => {
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const d = await post('/api/admin/avatars/upload', {
        dataBase64: base64,
        label: label,
        mode: modeInp ? modeInp.value : 'orig'
      });

      if (d.avatar && d.avatar.gitSynced === false) {
        if (errEl) errEl.textContent = 'Ogohlantirish: Avatar saytga qo‘shildi, lekin GitHub’ga saqlanmadi (' + (d.avatar.gitError || 'xato') + ')';
        QZ.toast('Avatar qo‘shildi, lekin GitHub’ga saqlanmadi!', 'err');
      } else {
        QZ.toast('Yangi avatar qo‘shildi va saqlandi: ' + d.avatar.label, 'ok');
      }
      fileInp.value = '';
      nameInp.value = '';
      await loadAvatars();
      if (QZ.loadAvatarImages) QZ.loadAvatarImages();
    } catch (e) {
      if (errEl) errEl.textContent = 'Xato: ' + e.message;
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  }

  function openEditAvatarModal(filename, oldLabel) {
    let modal = document.getElementById('avEditModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'avEditModal';
      modal.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.72);display:flex;align-items:center;justify-content:center;padding:16px;';
      modal.innerHTML =
        '<div style="background:var(--bg-card,#1e2026);border:1px solid var(--border,#2d3139);border-radius:16px;padding:20px;max-width:380px;width:100%;color:#fff;box-shadow:0 18px 50px rgba(0,0,0,0.5);">' +
          '<h3 style="margin:0 0 12px;font-size:17px;">Avatarni tahrirlash</h3>' +
          '<div style="display:flex;align-items:center;gap:14px;margin-bottom:14px;">' +
            '<img id="avEditPreview" src="" alt="" style="width:76px;height:76px;border-radius:50%;object-fit:cover;border:2.5px solid #f5c518;background:#111;flex-shrink:0;" />' +
            '<div style="flex:1;min-width:0;">' +
              '<div id="avEditFileId" style="font-size:11px;color:#8b949e;font-family:monospace;margin-bottom:6px;"></div>' +
              '<label class="btn btn-quiet btn-sm" style="cursor:pointer;display:inline-block;">' +
                '🖼 Boshqa rasm tanlash' +
                '<input id="avEditFileInput" type="file" accept="image/*" style="display:none;" />' +
              '</label>' +
            '</div>' +
          '</div>' +
          '<label style="display:block;font-size:12px;color:#9ca3af;margin-bottom:4px;">Avatar nomi (ism/familiya)</label>' +
          '<input id="avEditLabelInput" type="text" class="inp" style="width:100%;margin-bottom:10px;box-sizing:border-box;" />' +
          '<div id="avEditModeWrap" style="display:none;margin-bottom:12px;">' +
            '<label style="display:block;font-size:12px;color:#9ca3af;margin-bottom:4px;">Yangi rasm uslubi</label>' +
            '<select id="avEditModeSelect" class="inp" style="width:100%;box-sizing:border-box;">' +
              '<option value="orig">Oddiy (Asl rasm)</option>' +
              '<option value="ai">AI Chizilgan (VIP)</option>' +
            '</select>' +
          '</div>' +
          '<div id="avEditErr" style="color:#f87171;font-size:12px;min-height:16px;margin-bottom:8px;"></div>' +
          '<div style="display:flex;gap:8px;justify-content:flex-end;">' +
            '<button id="avEditCancelBtn" type="button" class="btn btn-quiet">Bekor</button>' +
            '<button id="avEditSaveBtn" type="button" class="btn btn-primary">Saqlash</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(modal);
      modal.addEventListener('click', (ev) => {
        if (ev.target === modal) modal.style.display = 'none';
      });
      document.getElementById('avEditCancelBtn').addEventListener('click', () => {
        modal.style.display = 'none';
      });
    }

    const preview = document.getElementById('avEditPreview');
    const fileIdEl = document.getElementById('avEditFileId');
    const labelInp = document.getElementById('avEditLabelInput');
    const fileInp = document.getElementById('avEditFileInput');
    const modeWrap = document.getElementById('avEditModeWrap');
    const modeSel = document.getElementById('avEditModeSelect');
    const errEl = document.getElementById('avEditErr');
    const saveBtn = document.getElementById('avEditSaveBtn');

    preview.src = '/avatar/' + encodeURIComponent(filename) + '?v=' + Date.now();
    fileIdEl.textContent = filename;
    labelInp.value = oldLabel || '';
    fileInp.value = '';
    modeWrap.style.display = 'none';
    modeSel.value = 'orig';
    errEl.textContent = '';
    saveBtn.disabled = false;
    saveBtn.textContent = 'Saqlash';
    modal.style.display = 'flex';

    fileInp.onchange = () => {
      const f = fileInp.files && fileInp.files[0];
      if (!f) {
        modeWrap.style.display = 'none';
        return;
      }
      modeWrap.style.display = 'block';
      const r = new FileReader();
      r.onload = () => { preview.src = r.result; };
      r.readAsDataURL(f);
    };

    saveBtn.onclick = async () => {
      const newLabel = (labelInp.value || '').trim();
      const newFile = fileInp.files && fileInp.files[0];
      if (!newLabel && !newFile) {
        errEl.textContent = 'Ism yoki yangi rasm kiriting.';
        return;
      }
      errEl.textContent = '';
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saqlanmoqda…';
      try {
        const payload = { filename, label: newLabel || oldLabel };
        if (newFile) {
          payload.dataBase64 = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(newFile);
          });
          payload.mode = modeSel.value || 'orig';
        }
        const res = await post('/api/admin/avatars/edit', payload);
        if ((res.avatar && res.avatar.gitSynced === false) || res.gitSynced === false) {
          QZ.toast('Yangilandi, lekin GitHub’ga saqlanmadi!', 'err');
        } else {
          QZ.toast(newFile ? 'Avatar rasmi va nomi yangilandi!' : 'Nomi yangilandi', 'ok');
        }
        modal.style.display = 'none';
        await loadAvatars();
        if (QZ.loadAvatarImages) QZ.loadAvatarImages();
      } catch (err) {
        errEl.textContent = 'Xato: ' + err.message;
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Saqlash';
      }
    };
  }

  async function handleAvatarClick(e) {
    const editBtn = e.target.closest('[data-av-edit]');
    if (editBtn) {
      openEditAvatarModal(editBtn.dataset.avEdit, editBtn.dataset.avLabel);
      return;
    }

    const delBtn = e.target.closest('[data-av-del]');
    if (delBtn) {
      const filename = delBtn.dataset.avDel;
      if (!confirm(filename + ' avatarini rostdan ham o‘chirmoqchimisiz?')) return;
      try {
        await post('/api/admin/avatars/delete', { filename });
        QZ.toast('O‘chirildi', 'ok');
        await loadAvatars();
        if (QZ.loadAvatarImages) QZ.loadAvatarImages();
      } catch (err) {
        alert('Xato: ' + err.message);
      }
      return;
    }
  }

  function open(tab) {
    QZ.show('admin');
    switchTab(tab || 'avatars');
    // Panel qayta ochilganda eski belgilar qolib qolmasin.
    picked.clear();
    closeQuizEdit();
    autoFixSubjectCase();
    if (!loaded) load();
    if (!quizLoaded) loadQuizzes();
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
    // Bir martalik texnik xizmat: eski qatorlardagi "subject" (fan)
    // maydonidagi katta-kichik harf farqini (masalan "Informatika" va
    // "informatika" ikkita alohida fan bo'lib ko'rinishi) tekislaydi.
    if ($('#quizFixSubjectCase'))
      $('#quizFixSubjectCase').addEventListener('click', async () => {
        const btn = $('#quizFixSubjectCase');
        btn.disabled = true;
        const orig = btn.textContent;
        btn.textContent = 'Tekislanmoqda...';
        try {
          const r = await fetch('/api/admin/normalize-subjects', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: token() })
          });
          const d = await r.json();
          if (!d.ok) throw new Error(d.error || 'fail');
          QZ.toast(d.fixed + ' ta test tuzatildi (' + d.checked + ' tasi tekshirildi).', 'ok');
          loadQuizzes();
        } catch (e) {
          QZ.toast('Tekislab bo‘lmadi. Qayta urinib ko‘ring.', 'bad');
        }
        btn.disabled = false;
        btn.textContent = orig;
      });
    if ($('#quizSyncGithub'))
      $('#quizSyncGithub').addEventListener('click', async () => {
        const btn = $('#quizSyncGithub');
        btn.disabled = true;
        const orig = btn.textContent;
        btn.textContent = 'Zaxiralanmoqda...';
        try {
          const r = await fetch('/api/admin/sync-github', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: token() })
          });
          const d = await r.json();
          if (!d.ok) throw new Error(d.error || 'fail');
          const qc = (d.quizzes && d.quizzes.count) || 0;
          const uc = (d.users && d.users.count) || 0;
          QZ.toast('GitHubga saqlandi: ' + qc + ' ta test, ' + uc + ' ta foydalanuvchi.', 'ok');
        } catch (e) {
          QZ.toast('Zaxiralab bo‘lmadi (Supabase o‘chgan bo‘lishi mumkin).', 'bad');
        }
        btn.disabled = false;
        btn.textContent = orig;
      });
    if ($('#quizSearch')) $('#quizSearch').addEventListener('input', renderQuizzes);

    // Filtrlar bir-biriga bog'liq: fan o'zgarsa sinf/mavzu qaytadan yig'iladi.
    if ($('#quizSubject'))
      $('#quizSubject').addEventListener('change', () => {
        $('#quizGrade').value = '';
        $('#quizTopic').value = '';
        refreshQuizFilterOptions();
        renderQuizzes();
      });
    if ($('#quizGrade'))
      $('#quizGrade').addEventListener('change', () => {
        $('#quizTopic').value = '';
        refreshQuizFilterOptions();
        renderQuizzes();
      });
    if ($('#quizTopic')) $('#quizTopic').addEventListener('change', renderQuizzes);

    // Ko'rinib turgan (filtrdan o'tgan) testlarni belgilash — ko'rinmayotgani
    // hech qachon belgilanmaydi, shunda tasodifan boshqa mavzu o'chib ketmaydi.
    if ($('#quizPickAll'))
      $('#quizPickAll').addEventListener('change', (e) => {
        const shown = quizVisible().filter((r) => r.canDelete);
        shown.forEach((r) => (e.target.checked ? picked.add(r.slug) : picked.delete(r.slug)));
        renderQuizzes();
      });
    if ($('#quizPickClear'))
      $('#quizPickClear').addEventListener('click', () => {
        picked.clear();
        renderQuizzes();
      });
    if ($('#quizBulkDelete')) $('#quizBulkDelete').addEventListener('click', deletePicked);

    if ($('#quizRows')) {
      $('#quizRows').addEventListener('change', (e) => {
        const box = e.target.closest('[data-qpick]');
        if (!box) return;
        const tr = box.closest('tr');
        if (!tr) return;
        if (box.checked) picked.add(tr.dataset.slug);
        else picked.delete(tr.dataset.slug);
        refreshPickUi(quizVisible());
      });
      $('#quizRows').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-qact]');
        if (!btn) return;
        const tr = btn.closest('tr');
        if (!tr) return;
        const slug = tr.dataset.slug;
        if (btn.dataset.qact === 'edit') openQuizEdit(slug);
        else if (btn.dataset.qact === 'questions') editQuestions(slug);
        else deleteQuiz(slug);
      });
    }

    if ($('#quizEditCancel')) $('#quizEditCancel').addEventListener('click', closeQuizEdit);
    if ($('#quizEditSave')) $('#quizEditSave').addEventListener('click', saveQuizEdit);
    if ($('#quizEditModal'))
      $('#quizEditModal').addEventListener('click', (e) => {
        // Orqa fonga bosilsa yopiladi (boshqa oynalar ham shunday ishlaydi).
        if (e.target === $('#quizEditModal')) closeQuizEdit();
      });
    if ($('#quizEditTitle'))
      $('#quizEditTitle').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') saveQuizEdit();
      });

    if ($('#avUploadBtn')) $('#avUploadBtn').addEventListener('click', handleAvatarUpload);
    if ($('#adminAvatarGrid')) {
      $('#adminAvatarGrid').addEventListener('click', handleAvatarClick);

      // Sichqoncha rasm ustiga borganda katta 7x HD ko'rinish chiqadi
      let previewAv = null;
      $('#adminAvatarGrid').addEventListener('pointerover', (e) => {
        const wrap = e.target.closest('[data-av-zoom]');
        if (!wrap) return;
        const avId = wrap.dataset.avZoom;
        const label = wrap.dataset.avLabel;
        if (avId && avId !== previewAv) {
          previewAv = avId;
          showAdminAvatarPreview(wrap, avId, label);
        }
      });
      $('#adminAvatarGrid').addEventListener('pointerleave', () => {
        previewAv = null;
        hideAdminAvatarPreview();
      });
      $('#adminAvatarGrid').addEventListener('scroll', () => {
        previewAv = null;
        hideAdminAvatarPreview();
      }, { passive: true });
      $('#adminAvatarGrid').addEventListener('click', (e) => {
        const wrap = e.target.closest('[data-av-zoom]');
        if (wrap) {
          openAvatarModal(wrap.dataset.avZoom, wrap.dataset.avLabel);
        }
      });
    }

    if ($('#avModalClose')) $('#avModalClose').addEventListener('click', closeAvatarModal);
    if ($('#avatarPreviewModal')) {
      $('#avatarPreviewModal').addEventListener('click', (e) => {
        if (e.target === $('#avatarPreviewModal')) closeAvatarModal();
      });
    }

    if ($('#avSearch')) $('#avSearch').addEventListener('input', renderAvatars);
    if ($('#avSort')) $('#avSort').addEventListener('change', renderAvatars);

    if ($('#adminTabAvatars')) $('#adminTabAvatars').addEventListener('click', () => switchTab('avatars'));
    if ($('#adminTabUsers')) $('#adminTabUsers').addEventListener('click', () => switchTab('users'));
    if ($('#adminTabQuizzes')) $('#adminTabQuizzes').addEventListener('click', () => switchTab('quizzes'));
  }

  QZ.admin = {
    open: open,
    load: load,
    init: wire,
    invalidate: () => {
      loaded = false;
      quizLoaded = false;
      avatarsLoaded = false;
      picked.clear();
    }
  };
})();
