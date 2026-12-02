/* =========================================================================
   Quizzy Live — asosiy qobiq: til, mavzu, ekranlar, Google kirish, WebSocket
   ========================================================================= */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const I18N = window.QUIZZY_I18N;
  const AVATARS = window.QUIZZY_AVATARS;

  /* ---------------------------------------------------------- xotira */
  const SAFE = (function () {
    try {
      const s = window.localStorage;
      s.setItem('__t', '1');
      s.removeItem('__t');
      return s;
    } catch (e) {
      return null;
    }
  })();
  const mem = {};
  /* O'yinchi yozuvi (pid) uchun ALOHIDA xotira: sessionStorage.
     Sabab: sinfda bir kompyuterda navbat bilan bir necha o'quvchi o'ynaydi.
     localStorage'da pid saqlansa, keyingi o'quvchi sahifani ochishi bilan
     avvalgi o'quvchining o'yinchisiga "qaytib" kirib qolardi — ismi ham,
     bali ham o'sha bo'lib, ikkovi bitta o'yinchini bo'lishib olardi (bittasi
     javob bersa savol hamma uchun o'tib ketardi). sessionStorage F5 dan
     keyin ham saqlanadi (shuning uchun yangilash o'yindan chiqarmaydi),
     lekin yorliq/brauzer yopilsa o'chadi — yangi o'quvchi ism va avatarni
     o'zi tanlab kiradi. */
  const SESS = (function () {
    try {
      const s = window.sessionStorage;
      s.setItem('__t', '1');
      s.removeItem('__t');
      return s;
    } catch (e) {
      return null;
    }
  })();
  const PLAYER_KEY = 'quizzy_player';
  const backend = (k) => (k === PLAYER_KEY ? SESS : SAFE);
  const store = {
    get(k) {
      try {
        const b = backend(k);
        return b ? b.getItem(k) : mem[k];
      } catch (e) {
        return mem[k];
      }
    },
    set(k, v) {
      mem[k] = v;
      try {
        const b = backend(k);
        if (b) b.setItem(k, v);
      } catch (e) {}
    },
    del(k) {
      delete mem[k];
      try {
        const b = backend(k);
        if (b) b.removeItem(k);
      } catch (e) {}
      // Eski versiyadan qolgan yozuv localStorage'da turgan bo'lishi mumkin.
      try {
        if (k === PLAYER_KEY && SAFE) SAFE.removeItem(k);
      } catch (e) {}
    }
  };
  // Migratsiya: avval pid localStorage'da saqlangan — uni tozalaymiz,
  // aks holda eski yozuv boshqa o'quvchini o'zgalar o'yiniga tortib kirardi.
  try {
    if (SAFE) SAFE.removeItem(PLAYER_KEY);
  } catch (e) {}

  /* ------------------------------------------------------------- i18n */
  let lang = store.get('quizzy_lang') || 'uz';
  if (!I18N[lang]) lang = 'uz';
  const t = (k) => (I18N[lang] && I18N[lang][k]) || I18N.uz[k] || k;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function applyLang() {
    document.documentElement.lang = lang;
    $$('[data-i18n]').forEach((el) => (el.textContent = t(el.dataset.i18n)));
    $$('[data-i18n-html]').forEach((el) => (el.innerHTML = t(el.dataset.i18nHtml)));
    $$('[data-i18n-ph]').forEach((el) => (el.placeholder = t(el.dataset.i18nPh)));
    $$('[data-i18n-aria]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
    $$('#langSwitch button').forEach((b) => b.classList.toggle('is-on', b.dataset.lang === lang));
    if (QZ.editor) QZ.editor.render();
    if (QZ.play) QZ.play.relang();
    // Google tugmasi Google'ning o'z skripti orqali BIR MARTA render
    // qilinadi (gsiReady) — til almashtirilganda ham eski tilda qolib
    // ketardi. Keyingi safar (yoki login oynasi hozir ochiq bo'lsa
    // darhol) yangi tilda qayta chizilishi uchun majburlanadi.
    gsiReady = false;
    if (loginModal && !loginModal.hidden) {
      setupGoogle();
      setupTelegram();
    }
  }

  /* ------------------------------------------------------------ mavzu */
  // Standart mavzu — qorong'i (dark). Foydalanuvchi almashtirsa, tanlovi
  // localStorage'da saqlanadi va keyingi tashriflarda shu ishlatiladi.
  const savedTheme = store.get('quizzy_theme');
  document.documentElement.dataset.theme = savedTheme === 'light' ? 'light' : 'dark';

  /* ---------------------------------------------------------- ekranlar */
  function show(id) {
    $$('.screen').forEach((s) => s.classList.toggle('is-active', s.id === 'screen-' + id));
    document.body.classList.toggle('in-game', id === 'host' || id === 'play');
    window.scrollTo({ top: 0, behavior: 'auto' });
    state.screen = id;
  }

  // Host aktiv xonada (lobbi/savol/natija — istalgan holatda) logotipni
  // bossa — sahifadan chiqib ketmasin (o'yin holati yo'qolmasin), buning
  // o'rniga F11 kabi to'liq ekranga o'tadi/qaytadi.
  function toggleFullscreen() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    else document.exitFullscreen().catch(() => {});
  }

  function goHome() {
    if (QZ.play) QZ.play.stopConfetti();
    // Ovoz va musiqa bosh sahifada davom etmasin.
    if (QZ.tts) QZ.tts.stop();
    if (QZ.music) {
      if (QZ.music.cancelStopAfter) QZ.music.cancelStopAfter();
      QZ.music.stop();
    }
    if (state.role === 'player' && sock && sock.readyState === 1) send({ t: 'leave' });
    // O'yinchi butunlay chiqadi: xona kodi va ro'yxat ham tozalanadi.
    // Host uchun kodni saqlab qolamiz — u bosh sahifadan xonasiga qaytishi
    // mumkin (o'quvchilar xonada turgan bo'ladi).
    if (state.role !== 'host') {
      state.code = null;
      state.lastLobby = null;
    }
    state.role = null;
    state.you = null;
    state.lastQuestion = null;
    state.lastReveal = null;
    state.lastFinal = null;
    state.answered = false;
    store.del('quizzy_player');
    show('home');
  }

  /** O'quvchi "Sessiyadan chiqish" tugmasini bosdi: tasdiqlab, xonadan
      chiqadi (server ro'yxatdan ham o'chiradi) va bosh sahifaga qaytadi. */
  function leaveSession() {
    if (state.role === 'player' && !window.confirm(t('leaveSessionAsk'))) return;
    goHome();
  }

  /* -------------------------------------------------------------- holat */
  const state = {
    screen: 'home',
    role: null,
    session: null,
    me: null,
    config: { googleClientId: '', allowDevLogin: false, ai: { enabled: false, provider: '' }, tts: { enabled: false, provider: '', voice: '' } },
    code: null,
    quiz: { title: '', time: 20, questions: [] },
    you: null,
    lastLobby: null,
    lastQuestion: null,
    lastReveal: null,
    lastFinal: null,
    clockOffset: 0,
    answered: false
  };

  /* --------------------------------------------------------- toast */
  let toastTimer = null;
  function toast(msg, kind) {
    const el = $('#toast');
    el.textContent = msg;
    el.className = 'toast is-on' + (kind ? ' is-' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.className = 'toast'), 3200);
  }

  /* --------------------------------------------------------- WebSocket */
  const WS_URL = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
  let sock = null;
  let queue = [];
  let reconnectTimer = null;

  function setConn(ok) {
    const d = $('#connDot');
    d.classList.toggle('is-on', !!ok);
    d.title = ok ? 'online' : t('offline');
  }

  function connect() {
    if (sock && (sock.readyState === 0 || sock.readyState === 1)) return sock;
    sock = new WebSocket(WS_URL);
    sock.addEventListener('open', () => {
      setConn(true);
      queue.forEach((m) => sock.send(JSON.stringify(m)));
      queue = [];
      send({ t: 'ping' });
      if (state.session) send({ t: 'host_hello', token: state.session.token });
      resumePlayer();
    });
    sock.addEventListener('message', (ev) => {
      let m;
      try {
        m = JSON.parse(ev.data);
      } catch (e) {
        return;
      }
      handle(m);
    });
    sock.addEventListener('close', () => {
      setConn(false);
      if (!reconnectTimer) {
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connect();
        }, 1400);
      }
    });
    sock.addEventListener('error', () => setConn(false));
    return sock;
  }

  function send(m) {
    connect();
    if (sock.readyState === 1) sock.send(JSON.stringify(m));
    else queue.push(m);
  }

  // Sahifa yangilanganda (F5 / brauzer qayta ochilganda) o'yinchi o'yindan
  // chiqib qolmasin: localStorage da pid+code saqlanadi va ulanish ochilishi
  // bilan `rejoin` yuboriladi. Avval bu yerda `state.role !== 'player'`
  // sharti bor edi — yangilangandan keyin `role` bo'sh bo'lgani uchun rejoin
  // hech qachon ketmasdi va o'quvchi bosh sahifada qolardi.
  function resumePlayer() {
    if (state.role === 'host') return;
    try {
      const raw = JSON.parse(store.get('quizzy_player') || 'null');
      if (raw && raw.pid && raw.code) send({ t: 'rejoin', code: raw.code, pid: raw.pid });
    } catch (e) {}
  }

  /* ============================================================
     GOOGLE ORQALI KIRISH (yagona host kirish usuli)
     ============================================================ */
  const loginModal = $('#loginModal');

  function openLogin() {
    loginModal.hidden = false;
    document.body.classList.add('modal-open');
    setupGoogle();
    setupTelegram();
  }
  function closeLogin() {
    loginModal.hidden = true;
    document.body.classList.remove('modal-open');
  }

  let gsiLoaded = false;
  function loadGsi() {
    return new Promise((resolve, reject) => {
      if (gsiLoaded) return resolve();
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = () => {
        gsiLoaded = true;
        resolve();
      };
      s.onerror = () => reject(new Error('gsi_load'));
      document.head.appendChild(s);
    });
  }

  let gsiReady = false;
  async function setupGoogle() {
    const box = $('#googleBox');
    const warn = $('#loginWarn');
    const clientId = state.config.googleClientId;

    if (!clientId) {
      box.innerHTML = '';
      warn.hidden = false;
      warn.textContent = t('googleMissing');
      $('#devLoginWrap').hidden = !state.config.allowDevLogin;
      return;
    }
    warn.hidden = true;
    $('#devLoginWrap').hidden = !state.config.allowDevLogin;
    if (gsiReady) return;

    try {
      await loadGsi();
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: onGoogleCredential,
        auto_select: false,
        cancel_on_tap_outside: true,
        ux_mode: 'popup'
      });
      box.innerHTML = '';
      window.google.accounts.id.renderButton(box, {
        theme: document.documentElement.dataset.theme === 'dark' ? 'filled_black' : 'outline',
        size: 'large',
        shape: 'pill',
        width: 300,
        text: 'continue_with',
        locale: lang
      });
      gsiReady = true;
    } catch (e) {
      warn.hidden = false;
      warn.textContent = t('authFailed');
    }
  }

  async function onGoogleCredential(resp) {
    const warn = $('#loginWarn');
    warn.hidden = true;
    try {
      const r = await fetch('/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: resp.credential })
      });
      const data = await r.json();
      if (!data.ok) throw new Error(data.error || 'auth');
      setSession(data.session);
      closeLogin();
      enterDash();
    } catch (e) {
      warn.hidden = false;
      warn.textContent = String(e.message) === 'not_allowed' ? t('notAllowed') : t('authFailed');
    }
  }

  /* ============================================================
     TELEGRAM ORQALI KIRISH (Google'ga qo'shimcha, ixtiyoriy)
     ============================================================ */
  let telegramWidgetLang = '';
  function setupTelegram() {
    const box = $('#telegramBox');
    const orWrap = $('#loginOrWrap');
    if (!box || !orWrap) return;
    const username = state.config && state.config.telegramBotUsername;
    if (!username) {
      box.hidden = true;
      orWrap.hidden = true;
      return;
    }
    box.hidden = false;
    orWrap.hidden = false;
    // Widget tugmasini Telegram'ning o'zi chizadi va tilni o'zi tanlaydi —
    // sayt tilidan qat'i nazar doim ruscha chiqib qolardi. `data-lang` bilan
    // aniq ko'rsatamiz; til almashsa (telegramWidgetLang mos kelmasa) tugma
    // butunlay qayta yaratiladi, aks holda eski tilda qotib qolardi.
    if (telegramWidgetLang === lang) return;
    telegramWidgetLang = lang;
    box.innerHTML = '';
    // Widget global funksiyani chaqiradi (data-onauth) — shuning uchun
    // window'ga ochiq qo'yiladi (bu fayl IIFE ichida yopilgan).
    window.onTelegramAuth = onTelegramAuth;
    const s = document.createElement('script');
    s.src = 'https://telegram.org/js/telegram-widget.js?22';
    s.setAttribute('data-telegram-login', username);
    s.setAttribute('data-size', 'large');
    s.setAttribute('data-radius', '20');
    s.setAttribute('data-lang', lang);
    s.setAttribute('data-onauth', 'onTelegramAuth(user)');
    s.setAttribute('data-request-access', 'write');
    box.appendChild(s);
  }

  async function onTelegramAuth(user) {
    const warn = $('#loginWarn');
    warn.hidden = true;
    try {
      const r = await fetch('/api/auth/telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(user)
      });
      const data = await r.json();
      if (!data.ok) throw new Error(data.error || 'auth');
      setSession(data.session);
      closeLogin();
      enterDash();
    } catch (e) {
      warn.hidden = false;
      warn.textContent = String(e.message) === 'not_allowed' ? t('notAllowed') : t('authFailed');
    }
  }

  async function devLogin() {
    const name = ($('#devName').value || '').trim() || 'Test Host';
    const email = ($('#devEmail').value || '').trim() || 'dev@localhost';
    try {
      const r = await fetch('/api/auth/dev', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name, email: email })
      });
      const data = await r.json();
      if (!data.ok) throw new Error(data.error);
      setSession(data.session);
      closeLogin();
      enterDash();
    } catch (e) {
      toast(t('authFailed'), 'bad');
    }
  }

  function setSession(s) {
    state.session = s;
    store.set('quizzy_host', JSON.stringify(s));
    paintHostChip();
    send({ t: 'host_hello', token: s.token });
    refreshMe();
  }

  /* ------------------------------------------------------ ruhsat holati */
  async function refreshMe() {
    if (!state.session) {
      state.me = null;
      paintAccess();
      return;
    }
    try {
      const r = await fetch('/api/me?token=' + encodeURIComponent(state.session.token));
      const d = await r.json();
      state.me = d && d.ok ? d : null;
    } catch (e) {
      state.me = null;
    }
    paintAccess();
  }

  function paintAccess() {
    const me = state.me;
    const btn = $('#adminBtn');
    if (btn) btn.hidden = !(me && me.isAdmin);
    const avBtn = $('#topAvatarsBtn');
    if (avBtn) avBtn.hidden = !(me && me.isAdmin);

    const note = $('#accessNote');
    if (!note) return;
    const a = me && me.access;
    if (!a || a.admin || a.level === 'unlimited') {
      note.hidden = true;
      return;
    }
    let txt = '';
    let cls = 'access-note';
    if (a.level === 'blocked') {
      txt = 'Hisobingiz bloklangan — yangi test tuza olmaysiz. Administrator bilan bog‘laning.';
      cls += ' is-bad';
    } else if (a.level === 'day') {
      if (!a.allowed) {
        txt = 'Ruhsat muddati tugagan — yangi test tuza olmaysiz. Administrator bilan bog‘laning.';
        cls += ' is-bad';
      } else {
        const d = Math.max(0, Math.ceil((new Date(a.until).getTime() - Date.now()) / 86400e3));
        txt = 'Ruhsat muddati: ' + d + ' kun qoldi.';
        cls += ' is-ok';
      }
    } else if (a.level === 'trial') {
      if (!a.allowed) {
        txt = 'Sinov limiti tugadi (' + (a.limit || 0) + ' ta test). Davom etish uchun administratordan ruhsat so‘rang.';
        cls += ' is-bad';
      } else {
        txt = 'Sinov rejimi: yana ' + a.remaining + ' ta test tuzishingiz mumkin.';
        cls += ' is-warn';
      }
    }
    note.className = cls;
    note.textContent = txt;
    note.hidden = !txt;
  }

  function paintHostChip() {
    const s = state.session;
    $('#hostBtn').hidden = !!s;
    $('#hostChip').hidden = !s;
    if (!s) return;
    $('#hostChipName').textContent = s.name;
    const av = $('#hostAvatar');
    if (s.picture) {
      av.style.backgroundImage = 'url(' + s.picture + ')';
      av.textContent = '';
    } else {
      av.style.backgroundImage = '';
      av.textContent = (s.name || '?').charAt(0).toUpperCase();
    }
  }

  function signOut() {
    if (state.session) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: state.session.token })
      }).catch(() => {});
    }
    if (gsiReady && window.google) {
      try {
        window.google.accounts.id.disableAutoSelect();
      } catch (e) {}
    }
    state.session = null;
    state.role = null;
    state.code = null;
    state.me = null;
    store.del('quizzy_host');
    paintHostChip();
    paintAccess();
    if (QZ.admin) QZ.admin.invalidate();
    goHome();
  }

  function enterDash() {
    state.role = 'host';
    if (QZ.editor) QZ.editor.render();
    show('dash');
  }

  // "Test yaratish" — hozirgi (yuklangan/qoralama) testdan qat'i nazar,
  // chinakam bo'sh, yangi test yaratish oynasiga o'tadi.
  function newDash() {
    if (QZ.editor && QZ.editor.resetView) QZ.editor.resetView();
    enterDash();
  }

  function requireHost() {
    if (state.session) return true;
    openLogin();
    return false;
  }

  /* -------------------------------------------------------- xabar router */
  function handle(m) {
    switch (m.t) {
      case 'pong':
        state.clockOffset = m.serverNow - Date.now();
        break;

      case 'host_ok':
        if (state.session) {
          state.session.name = m.name;
          state.session.picture = m.picture || state.session.picture;
          store.set('quizzy_host', JSON.stringify(state.session));
          paintHostChip();
        }
        break;

      case 'bank_updated':
        if (QZ.play) QZ.play.renderReview(m.bank || null);
        if (m.fromPrevTopic) toast('Savollar OLDINGI MAVZUDAN qo‘shildi (bu mavzuda yangisi qolmagan edi).', 'ok');
        break;

      case 'room_created':
        state.code = m.code;
        state.role = 'host';
        if (!m.resumed) state.hostPlaying = false;
        if (QZ.play && QZ.play.renderHostPlayBtn) QZ.play.renderHostPlayBtn();
        if (QZ.play && QZ.play.setSavedSlug) QZ.play.setSavedSlug(m.savedSlug || null);
        if (QZ.play && QZ.play.setBookMeta) QZ.play.setBookMeta(m);
        if (QZ.play && QZ.play.setCanAddMore) QZ.play.setCanAddMore(m.canAddMore);
        if (QZ.play) QZ.play.renderReview(m.bank || null);
        if (QZ.play) QZ.play.renderSavePanel(m.bank ? m : null);
        if (!m.resumed) show('hostlobby');
        break;

      case 'host_play_state':
        state.hostPlaying = !!m.playing;
        if (m.playing) {
          state.you = {
            pid: m.pid,
            nick: m.nick || '',
            avatar: m.avatar,
            team: m.team || null,
            score: m.score || 0
          };
        } else {
          state.you = null;
        }
        if (QZ.play && QZ.play.renderHostPlayBtn) QZ.play.renderHostPlayBtn();
        break;

      case 'lobby':
        state.code = m.code;
        QZ.play.renderLobby(m);
        // Host o'yinchilarni chiqarib yubormay boshqa test tanlagan/
        // takrorlagan bo'lishi mumkin — bunda xona HOLATI 'lobby' ga
        // qaytadi, shuning uchun o'yinchi ham yangi lobbiga o'tadi.
        // Lekin o'yin davom etayotganda ('question'/'reveal'/'final')
        // bu xabar shunchaki ro'yxat yangilanishi (kimdir qo'shildi/
        // chiqdi) — o'yinchini ekranidan uzib olmaymiz.
        if (
          state.role === 'player' &&
          (m.phase == null || m.phase === 'lobby') &&
          state.screen !== 'plobby' &&
          state.screen !== 'nick'
        ) {
          QZ.play.stopConfetti();
          if (state.you) state.you.score = 0;
          show('plobby');
        }
        break;

      case 'joined':
        state.role = 'player';
        state.you = { pid: m.pid, nick: m.nick, avatar: m.avatar, score: m.score || 0 };
        state.code = m.code;
        store.set('quizzy_player', JSON.stringify({ pid: m.pid, code: m.code }));
        // Nik maydoni avtomat to'ldirilmaydi — o'quvchi o'zi yozadi.
        $('#nickInput').value = '';
        $('#nickCode').textContent = m.code;
        QZ.play.renderAvatarGrid();
        QZ.play.renderNickPreview();
        QZ.play.renderYouCard();
        // Xonaga kirganda ro'yxat yana tekshiriladi — `avatar/` papkasiga
        // yangi rasm qo'shilgan bo'lsa o'quvchi hammasini ko'radi.
        loadAvatarImages();
        $('#codeInput').value = '';
        $('#joinErr').textContent = '';
        // Nomi yo'q bo'lsa (nik yozmasdan sahifani yangilagan) — yana nik
        // ekrani: nomsiz o'yinchi lobbi ro'yxatida ko'rinmaydi.
        if (!m.resumed || !m.nick) show('nick');
        else if (m.phase === 'lobby') show('plobby');
        // 'question' va 'final' holatida server darhol mos xabar yuboradi.
        // 'reveal' (javob ko'rsatilayotgan payt) da esa hech narsa kelmaydi —
        // shuning uchun kutish ekranini ko'rsatamiz, keyingi savol kelsa
        // avtomatik almashadi (avval o'quvchi bosh sahifada qolib ketardi).
        else if (m.phase !== 'question' && m.phase !== 'final') show('plobby');
        break;

      case 'profile_ok':
        if (state.you) {
          state.you.nick = m.nick;
          state.you.avatar = m.avatar;
          state.you.team = m.team || null;
        }
        QZ.play.renderYouCard();
        break;

      case 'question':
        QZ.play.onQuestion(m);
        break;

      case 'ans_ok':
        QZ.play.onAnsOk(m);
        break;

      case 'answered':
        QZ.play.onAnsweredCount(m);
        break;

      case 'typed':
        QZ.play.onTyped(m);
        break;

      case 'reveal':
        QZ.play.onReveal(m);
        break;

      case 'paused':
        QZ.play.onPaused(m);
        break;

      case 'resumed':
        QZ.play.onResumed(m);
        break;

      case 'final':
        QZ.play.onFinal(m);
        break;

      case 'closed':
        // Host sessiyani tugatdi (yoki xona muddati o'tdi): o'yinchi qaysi
        // ekranda bo'lsa ham darhol bosh sahifaga chiqariladi va saqlangan
        // pid o'chiriladi — endi `rejoin` bilan qaytib kirmaydi.
        if (state.role === 'player') {
          $('#joinErr').textContent = t('roomClosed');
          goHome();
          toast(t('roomClosed'), 'bad');
        } else {
          state.code = null;
          state.lastLobby = null;
          state.hostPlaying = false;
          if (QZ.tts) QZ.tts.stop();
          if (QZ.music) {
            if (QZ.music.cancelStopAfter) QZ.music.cancelStopAfter();
            QZ.music.stop();
          }
          show('dash');
        }
        break;

      case 'kicked':
        // Host o'quvchini xonadan chiqarib yubordi — bosh sahifaga qaytadi,
        // saqlangan pid o'chiriladi (endi `rejoin` bilan qaytib kirmaydi).
        if (state.role === 'player') {
          $('#joinErr').textContent = t('kickedFromRoom');
          goHome();
          toast(t('kickedFromRoom'), 'bad');
        }
        break;

      case 'err':
        onError(m);
        break;
    }
  }

  function onError(m) {
    // Avtomatik `rejoin` muvaffaqiyatsiz bo'lsa (xona yopilgan yoki eski
    // yozuv) — o'quvchini xato bilan qo'rqitmaymiz: saqlangan yozuvni
    // tozalab, bosh sahifada qoldiramiz.
    if ((m.code === 'no_player' || m.code === 'bad_code') && !state.role && store.get('quizzy_player')) {
      store.del('quizzy_player');
      return;
    }
    if (m.code === 'no_session') {
      state.session = null;
      store.del('quizzy_host');
      paintHostChip();
      openLogin();
      return;
    }
    if (m.code === 'no_access') {
      refreshMe();
      toast('Ruhsat yo‘q: sinov limiti tugagan yoki muddat o‘tgan. Administrator bilan bog‘laning.', 'bad');
      return;
    }
    if (m.code === 'need_team') {
      toast('Avval guruhingizni tanlang.', 'bad');
      return;
    }
    const map = {
      bad_code: 'errBadCode',
      in_progress: 'errInProgress',
      room_full: 'errFull',
      no_room: 'errNoRoom',
      no_player: 'errNoRoom',
      empty_quiz: 'needQuestions',
      create_failed: 'aiError',
      no_players: 'needPlayers'
    };
    // AI xatolari — sababi bilan (detail: gemini_429 = tezlik chegarasi va h.k.)
    const AI_ERR = {
      ai_failed: 'AI savol tuzib bermadi. Bir daqiqadan keyin qayta urinib ko‘ring.',
      ai_bank_empty: 'Savol tuzilmadi — AI javob qaytarmadi. Bir daqiqadan keyin qayta urinib ko‘ring.',
      no_new_questions: 'Hozircha yangi (takrorlanmagan) savol topilmadi. Birozdan keyin qayta urinib ko‘ring.',
      no_source: 'Bu testga qo‘shimcha savol qo‘shib bo‘lmaydi (manba saqlanmagan).',
      more_failed: 'AI savol tuzib bermadi. Bir daqiqadan keyin qayta urinib ko‘ring.',
      regen_failed: 'Hammasini qaytadan tuzib bo‘lmadi. Bir daqiqadan keyin qayta urinib ko‘ring — eski savollar o‘zgarishsiz qoldi.',
      verify_failed: 'Tekshirib bo‘lmadi. Bir daqiqadan keyin qayta urinib ko‘ring — savollar o‘zgarishsiz qoldi.'
    };
    // Individual/guruhli bank "Yana savol qo'shish": shu mavzuda hech narsa
    // topa olmasa — play.js o'zi holatni boshqaradi (birinchi marta bo'lsa
    // "yana bossangiz oldingisidan" deydi, ikkinchi martada chinakam xato).
    if ((m.code === 'no_new_questions' || m.code === 'more_failed') && QZ.play && QZ.play.handleMoreBankErr) {
      QZ.play.handleMoreBankErr();
      return;
    }
    if ((m.code === 'no_source' || m.code === 'regen_failed' || m.code === 'verify_failed') && QZ.play && QZ.play.resetMoreBankBtn) {
      QZ.play.resetMoreBankBtn();
    }
    const msg = AI_ERR[m.code]
      ? AI_ERR[m.code] + (m.detail ? ' [' + m.detail + ']' : '')
      : t(map[m.code] || 'errConn');
    // "Individual boshlash"/"O'yinni boshlash" tugmasi "Yaratilmoqda..." holatida
    // muzlab qolmasin — xato kelsa darhol asl holatiga qaytariladi.
    ['startIndividualBtn', 'startGameBtn'].forEach((id) => {
      const b = $('#' + id);
      if (b && b.disabled) {
        b.disabled = false;
        b.textContent = id === 'startIndividualBtn' ? 'Individual boshlash' : t('startGame');
      }
    });
    // no_source — "Yana savol qo'shish" tugmasi hostlobby ekranida (dash
    // emas) bosiladi, shuning uchun ko'rinmay qoladigan #dashErr o'rniga
    // toast bilan ko'rsatiladi.
    if (m.code === 'no_source') toast(msg, 'bad');
    else if (m.code === 'empty_quiz' || m.code === 'create_failed' || AI_ERR[m.code]) $('#dashErr').textContent = msg;
    else if (m.code === 'no_players') $('#waitNote').textContent = msg;
    else if (state.role === 'player' && state.screen === 'home') $('#joinErr').textContent = msg;
    else toast(msg, 'bad');
  }

  /* ------------------------------------------------------------ hodisalar */
  function wire() {
    // Tugma bosish tovushi — faqat hostda (o'qituvchi ekranida). 20 ta
    // o'quvchi kompyuterida bir vaqtda ovoz chiqishi shart emas.
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('button, .btn');
      if (btn && !btn.disabled && window.SFX && state.role === 'host') SFX.click();
    });

    $('#langSwitch').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-lang]');
      if (!b) return;
      lang = b.dataset.lang;
      store.set('quizzy_lang', lang);
      gsiReady = false;
      applyLang();
    });

    $('#themeToggle').addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      store.set('quizzy_theme', next);
      gsiReady = false;
    });

    $$('[data-nav]').forEach((el) =>
      el.addEventListener('click', (e) => {
        e.preventDefault();
        const to = el.dataset.nav;
        if (to === 'home' && state.role === 'host' && state.code) toggleFullscreen();
        else if (to === 'home') goHome();
        else show(to);
      })
    );

    /* O'quvchi "Sessiyadan chiqish" — lobbi, o'yin va natijalar ekranida.
       Delegatsiya: tugmalar bir nechta ekranda turadi. */
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-leave]');
      if (!b) return;
      e.preventDefault();
      leaveSession();
    });

    $('#hostBtn').addEventListener('click', () => {
      if (state.session) enterDash();
      else openLogin();
    });
    $('#topCreateBtn').addEventListener('click', () => {
      const multiWrap = $('#multiTopicWrap');
      if (multiWrap) { multiWrap.open = false; multiWrap.hidden = true; }
      if (state.session) newDash();
      else openLogin();
    });
    // "Guruh bilim jangi" — bir xil test yaratish oynasini ochadi, faqat
    // guruh sonini oldindan 2 ga o'rnatib qo'yadi (host xohlasa 3/4ga
    // o'zgartiradi). Boshlash tugmasi shu tanlovni o'qib guruh rejimini yoqadi.
    $('#topTeamBtn').addEventListener('click', () => {
      if (!state.session) return openLogin();
      const multiWrap = $('#multiTopicWrap');
      if (multiWrap) { multiWrap.open = false; multiWrap.hidden = true; }
      newDash();
      const sel = $('#teamCountSel');
      if (sel) sel.value = '2';
      toast("Guruh sonini tanlab, savollarni tayyorlab \"O'yinni boshlash\"ni bosing", 'ok');
    });
    const multiBtn = $('#topMultiBtn');
    if (multiBtn) {
      multiBtn.addEventListener('click', () => {
        if (!state.session) return openLogin();
        enterDash();
        if ($('.dash')) $('.dash').hidden = true;
        const savedWrap = $('#savedBrowseWrap');
        if (savedWrap) { savedWrap.open = false; savedWrap.hidden = true; }
        const wrap = $('#multiTopicWrap');
        if (wrap) {
          wrap.hidden = false;
          wrap.open = true;
        }
        if (QZ.editor && QZ.editor.openMultiTopic) {
          QZ.editor.openMultiTopic();
        }
      });
    }
    $('#topSavedBtn').addEventListener('click', () => {
      if (!state.session) return openLogin();
      enterDash();
      const multiWrap = $('#multiTopicWrap');
      if (multiWrap) { multiWrap.open = false; multiWrap.hidden = true; }
      if ($('.dash')) $('.dash').hidden = true;
      if (QZ.editor && QZ.editor.openSavedBrowse) {
        QZ.editor.openSavedBrowse(true);
      } else {
        const wrap = $('#savedBrowseWrap');
        if (wrap) {
          wrap.hidden = false;
          wrap.open = true;
        }
      }
    });
    $('#hostChipName').addEventListener('click', () => {
      if (!state.session) return;
      state.role = 'host';
      show(state.code && state.lastLobby && state.screen !== 'final' ? 'hostlobby' : 'dash');
    });
    $('#signOutBtn').addEventListener('click', signOut);
    $('#adminBtn').addEventListener('click', () => {
      if (!state.session) return openLogin();
      if (QZ.admin) QZ.admin.open();
    });
    if ($('#topAvatarsBtn')) {
      $('#topAvatarsBtn').addEventListener('click', () => {
        if (!state.session) return openLogin();
        if (QZ.admin) QZ.admin.open('avatars');
      });
    }
    $('#loginCancel').addEventListener('click', closeLogin);
    $('#devLoginBtn').addEventListener('click', devLogin);
    loginModal.addEventListener('click', (e) => {
      if (e.target === loginModal) closeLogin();
    });

    /* "Biz haqimizda" oynasi */
    const aboutModal = $('#aboutModal');
    function openAbout() {
      aboutModal.hidden = false;
      document.body.classList.add('modal-open');
    }
    function closeAbout() {
      aboutModal.hidden = true;
      document.body.classList.remove('modal-open');
    }
    $('#aboutBtn').addEventListener('click', openAbout);
    aboutModal.addEventListener('click', (e) => {
      if (e.target === aboutModal || e.target.closest('[data-close-about]')) closeAbout();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!loginModal.hidden) closeLogin();
      if (!aboutModal.hidden) closeAbout();
    });

    /* join */
    const codeInput = $('#codeInput');
    codeInput.addEventListener('input', () => {
      codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, 6);
      $('#joinErr').textContent = '';
    });
    $('#joinForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const code = codeInput.value.trim();
      if (code.length !== 6) {
        $('#joinErr').textContent = t('errCode6');
        return;
      }
      state.role = 'player';
      send({ t: 'join', code: code });
    });
  }

  /* ---------------------------------------------------------------- boot */
  const QZ = (window.QZ = {
    $: $,
    $$: $$,
    t: t,
    esc: esc,
    store: store,
    state: state,
    send: send,
    show: show,
    goHome: goHome,
    leaveSession: leaveSession,
    toast: toast,
    newDash: newDash,
    requireHost: requireHost,
    openLogin: openLogin,
    refreshMe: refreshMe,
    avatars: AVATARS,
    loadAvatarImages: loadAvatarImages,
    lang: () => lang,
    now: () => Date.now() + state.clockOffset,
    applyLang: applyLang
  });

  /* `avatar/` papkasidagi rasmlar ro'yxatini oladi va ekranlarni qayta chizadi.
     Boot'da bir marta, keyin xonaga kirganda yana chaqiriladi — egasi yangi
     rasm qo'shsa o'quvchi sahifani yangilamasdan ham hammasini ko'radi.
     `?t=` — brauzer/CDN keshi eski (qisqa) ro'yxatni qaytarib qo'ymasin. */
  async function loadAvatarImages() {
    try {
      const ar = await fetch('/api/avatars?t=' + Date.now(), { cache: 'no-store' });
      const ad = await ar.json();
      if (!ad || !ad.ok || !Array.isArray(ad.avatars) || !ad.avatars.length) return;
      if (!window.setAvatarImages) return;
      window.setAvatarImages(ad.avatars);
      if (!QZ.play) return;
      QZ.play.renderAvatarGrid();
      QZ.play.renderNickPreview();
      QZ.play.renderYouCard();
      // Host ekrani rasmlar yuklanishidan oldin chizilgan bo'lishi mumkin —
      // ro'yxatni qaytadan chizamiz, aks holda SVG avatarlar qolib ketardi.
      if (state.lastLobby) QZ.play.renderLobby(state.lastLobby);
    } catch (e) {}
  }

  async function boot() {
    wire();
    try {
      const raw = store.get('quizzy_host');
      if (raw) {
        const s = JSON.parse(raw);
        if (s && s.token) {
          state.session = s;
          paintHostChip();
          refreshMe();
        }
      }
    } catch (e) {}

    try {
      const r = await fetch('/api/config');
      const cfg = await r.json();
      if (cfg && cfg.ok) state.config = cfg;
    } catch (e) {}

    const slug = linkSlug();

    if (QZ.editor) QZ.editor.init({ skipDraft: !!slug });
    if (QZ.play) QZ.play.init();
    if (QZ.admin) QZ.admin.init();
    applyLang();
    setConn(false);
    connect();

    // Avatar rasmlari (`avatar/` papkasi). Bo'lsa — o'quvchi shu rasmlardan
    // tanlaydi, bo'lmasa ichki SVG avatarlar qoladi.
    await loadAvatarImages();

    if (slug && QZ.editor) {
      try {
        const r = await fetch('/api/quizzes/' + encodeURIComponent(slug));
        const d = await r.json();
        if (d.ok && d.quiz) {
          QZ.editor.loadSaved(d.quiz);
          // Havola orqali ochilganda darhol test ko'rinishiga o'tamiz —
          // aks holda "xona kodini kiriting" bosh sahifasida qolib qolardi.
          show('dash');
          toast('Test havoladan yuklandi', 'ok');
        } else {
          toast('Bu havola yaroqsiz yoki test topilmadi.', 'bad');
        }
      } catch (e) {
        toast('Testni yuklab bo‘lmadi. Sahifani qayta yuklab ko‘ring.', 'bad');
      }
      // Havola bir marta ishlatildi — manzil satridan ?q=... ni olib
      // tashlaymiz. Aks holda sayt bo'ylab yurganda ham brauzerda o'sha
      // havola turib qolardi, sahifa yangilanganda esa yana shu test
      // qayta yuklanib, bosh sahifaga qaytib bo'lmasdi.
      clearLinkParam();
    }
  }

  /* Saqlangan test havolasi ikki ko'rinishda bo'lishi mumkin:
       - yangi, o'qiladigan:  /t/7-sinf-informatika-rasm-tahrirlash-k3n8p
       - eski, savol bilan:   /?q=08aoqau
     Ikkalasi ham qabul qilinadi. */
  function linkSlug() {
    const m = location.pathname.match(/^\/t\/([a-z0-9-]{1,90})\/?$/i);
    if (m) return m[1].toLowerCase();
    return new URLSearchParams(location.search).get('q');
  }

  /** Havola ishlatilgach manzilni bosh sahifaga qaytaradi (tarixni buzmasdan). */
  function clearLinkParam() {
    try {
      const u = new URL(location.href);
      const pretty = /^\/t\//i.test(u.pathname);
      if (!pretty && !u.searchParams.has('q')) return;
      u.searchParams.delete('q');
      u.hash = '';
      history.replaceState(null, '', (pretty ? '/' : u.pathname) + (u.search || ''));
    } catch (e) {}
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else setTimeout(boot, 0);
})();
