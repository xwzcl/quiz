/* =========================================================================
   Quizzy Live — o'yin ekranlari (host + o'yinchi), barcha savol turlari
   ========================================================================= */
(function () {
  'use strict';

  const QZ = window.QZ;
  const QT = window.QTYPES;
  const $ = QZ.$;
  const $$ = QZ.$$;
  const t = QZ.t;
  const esc = QZ.esc;
  const state = QZ.state;

  const RING_LEN = 2 * Math.PI * 19;

  /* ------------------------------------------------------------- lokal holat */
  const g = {
    q: null, // joriy savol (public view)
    endsAt: 0,
    startAt: 0,
    limitMs: 0,
    points: 1000,
    frozen: null, // javob berilgan lahzadagi ball
    raf: null,
    draft: null, // o'yinchi javobi (yuborilmagan)
    map: null,
    isHost: false
  };

  /* ============================================================== LOBBY / PROFIL */
  function renderLobby(m) {
    state.lastLobby = m;
    const chips = m.players
      .map((p) => '<span class="player-chip">' + window.avatarBadge(p.avatar, 34) + esc(p.nick) + '</span>')
      .join('');
    $('#lobbyGrid').innerHTML = chips;
    $('#pLobbyGrid').innerHTML = chips;
    $('#lobbyCount').textContent = m.players.length;
    $('#pLobbyCount').textContent = m.players.length;
    $('#lobbyTitlePill').textContent = m.title || t('dashTitle');
    $('#lobbyQPill').textContent = (m.total || 0) + ' ' + t('qCount');
    $('#codeBig').textContent = m.code;
    $('#pLobbyCode').textContent = m.code;
    $('#nickCode').textContent = m.code;
    $('#waitNote').textContent = m.players.length ? '' : t('waitingPlayers');
  }

  const REVIEW_TYPE_LABEL = {
    buttons: 'Tugmalar',
    checkboxes: 'Katakchalar',
    reorder: 'Ketma-ketlik',
    type: 'Yozma javob',
    match: 'Moslashtirish'
  };

  function reviewQuestionHtml(q) {
    switch (q.type) {
      case 'buttons':
        return q.options.map((o, i) => (i === q.correct ? '<b>' + esc(o) + '</b>' : esc(o))).join(' · ');
      case 'checkboxes':
        return q.options.map((o, i) => (q.correctSet.indexOf(i) >= 0 ? '<b>' + esc(o) + '</b>' : esc(o))).join(' · ');
      case 'reorder':
        return q.items.map((o, i) => i + 1 + '. ' + esc(o)).join('  ');
      case 'type':
        return 'Javob: <b>' + esc(q.answer) + '</b>';
      case 'match':
        return q.pairs.map((p) => esc(p.left) + ' → ' + esc(p.right)).join(' · ');
      default:
        return '';
    }
  }

  // Individual test yaratilganda: o'qituvchi o'quvchilarga berishdan oldin
  // AI generatsiya qilgan barcha savol variantlarini ko'rib chiqishi uchun.
  function renderReview(bank) {
    const wrap = $('#reviewWrap');
    if (!wrap) return;
    if (!bank) {
      wrap.hidden = true;
      return;
    }
    const parts = [];
    Object.keys(bank).forEach((type) => {
      const list = bank[type];
      if (!list || !list.length) return;
      parts.push('<h4>' + esc(REVIEW_TYPE_LABEL[type] || type) + ' (' + list.length + ' variant)</h4>');
      parts.push(
        '<ol>' +
          list.map((q) => '<li><b>' + esc(q.text) + '</b><br>' + reviewQuestionHtml(q) + '</li>').join('') +
          '</ol>'
      );
    });
    if (!parts.length) {
      wrap.hidden = true;
      return;
    }
    $('#reviewList').innerHTML = parts.join('');
    wrap.hidden = false;
  }

  function renderAvatarGrid() {
    $('#avatarGrid').innerHTML = QZ.avatars
      .map(
        (a) =>
          '<button type="button" class="av-pick' +
          (state.you && state.you.avatar === a.id ? ' is-on' : '') +
          '" data-av="' + a.id + '" aria-label="' + esc(a.label) + '">' +
          window.avatarBadge(a.id) + '</button>'
      )
      .join('');
  }
  function renderNickPreview() {
    if (!state.you) return;
    $('#nickPreview').innerHTML = window.avatarBadge(state.you.avatar, 88);
  }
  function renderYouCard() {
    if (!state.you) return;
    $('#youCard').innerHTML =
      window.avatarBadge(state.you.avatar, 60) +
      '<div><span class="you-label">' + esc(t('youAre')) + '</span><b>' + esc(state.you.nick) + '</b></div>';
  }

  /* =================================================================== TIMER */
  function startTicker() {
    stopTicker();
    tick();
  }
  function stopTicker() {
    if (g.raf) cancelAnimationFrame(g.raf);
    g.raf = null;
  }

  function tick() {
    const now = QZ.now();
    const left = Math.max(0, g.endsAt - now);
    const frac = g.limitMs ? Math.max(0, Math.min(1, left / g.limitMs)) : 0;
    const secs = Math.ceil(left / 1000);
    const live = QT.liveScore(g.points, g.limitMs - left, g.limitMs);

    const pre = g.isHost ? 'h' : 'p';
    const num = $('#' + pre + 'Timer');
    const ring = $('#' + pre + 'Ring');
    const score = $('#' + pre + 'Live');
    if (num) num.textContent = secs;
    if (ring) {
      ring.style.strokeDasharray = RING_LEN;
      ring.style.strokeDashoffset = RING_LEN * (1 - frac);
      ring.classList.toggle('is-low', frac < 0.28);
    }
    if (score) {
      const val = g.frozen != null ? g.frozen : live;
      score.textContent = val;
      score.classList.toggle('is-frozen', g.frozen != null);
      score.classList.toggle('is-low', g.frozen == null && live < g.points * 0.3);
    }
    if (left > 0) g.raf = requestAnimationFrame(tick);
    else g.raf = null;
  }

  /* ================================================================= PAUZA */
  let isPaused = false;
  function onPaused() {
    isPaused = true;
    stopTicker();
    const btn = $('#hPauseBtn');
    if (btn) {
      btn.textContent = '▶ Davom ettirish';
      btn.classList.add('is-active');
    }
  }
  function onResumed(m) {
    isPaused = false;
    g.endsAt = m.endsAt;
    startTicker();
    const btn = $('#hPauseBtn');
    if (btn) {
      btn.textContent = '⏸ Pauza';
      btn.classList.remove('is-active');
    }
  }

  /* =============================================================== QUESTION */
  function onQuestion(m) {
    state.clockOffset = m.serverNow - Date.now();
    state.lastQuestion = m;
    state.lastReveal = null;
    state.answered = false;
    stopConfetti();
    isPaused = false;
    const pauseBtn = $('#hPauseBtn');
    if (pauseBtn) {
      pauseBtn.textContent = '⏸ Pauza';
      pauseBtn.classList.remove('is-active');
    }

    const q = m.q;
    g.q = q;
    g.startAt = m.endsAt - q.time * 1000;
    g.endsAt = m.endsAt;
    g.limitMs = q.time * 1000;
    g.points = q.points;
    g.frozen = QT.TYPES[q.type].scored ? null : 0;
    g.draft = null;
    g.isHost = state.role === 'host';
    if (g.map) {
      try {
        g.map.remove();
      } catch (e) {}
      g.map = null;
    }

    const pct = ((m.index + 1) / m.total) * 100;

    if (g.isHost) {
      QZ.show('host');
      $('#hQCounter').textContent = t('qOf') + ' ' + (m.index + 1) + ' / ' + m.total;
      $('#hCodePill').textContent = t('inRoom') + ' ' + (state.code || '');
      $('#hProgress').style.width = pct + '%';
      $('#hQType').innerHTML = QZ.editor.icon(q.type) + '<span>' + esc(t('t_' + q.type)) + '</span>';
      $('#hFinalBadge').hidden = !m.isFinal;
      $('#hQText').textContent = q.text;
      $('#hQImage').innerHTML = q.image ? '<img src="' + q.image + '" alt="" />' : '';
      $('#hStage').innerHTML = hostStage(q);
      $('#hRevealBox').hidden = true;
      $('#hSkipBtn').hidden = false;
      $('#hAnswered').textContent = '0 / 0';
      if (q.type === 'location') mountMap($('#hStage [data-map]'), null, false);
    } else {
      QZ.show('play');
      $('#pQCounter').textContent = t('qOf') + ' ' + (m.index + 1) + ' / ' + m.total;
      $('#pProgress').style.width = pct + '%';
      $('#pQType').innerHTML = QZ.editor.icon(q.type) + '<span>' + esc(t('t_' + q.type)) + '</span>';
      $('#pFinalBadge').hidden = !m.isFinal;
      $('#pQText').textContent = q.text;
      $('#pQImage').innerHTML = q.image ? '<img src="' + q.image + '" alt="" />' : '';
      $('#pTotal').textContent = (state.you ? state.you.score || 0 : 0) + ' ' + t('points');
      // eski hodisa tinglovchilaridan xoli yangi sahna
      const oldStage = $('#pStage');
      const fresh = oldStage.cloneNode(false);
      fresh.className = 'stage';
      oldStage.replaceWith(fresh);
      fresh.innerHTML = playerStage(q);
      $('#pStatus').textContent = '';
      $('#pStatus').className = 'play-status';
      $('#pRevealBox').hidden = true;
      $('#pSubmit').hidden = !needsSubmit(q.type);
      $('#pSubmit').disabled = true;
      mountInteractions(q);
    }
    startTicker();
  }

  const needsSubmit = (type) =>
    ['checkboxes', 'reorder', 'range', 'location', 'pinpoint', 'type', 'match'].indexOf(type) >= 0;

  /* ------------------------------------------------------------ HOST sahna */
  function hostStage(q) {
    switch (q.type) {
      case 'buttons':
      case 'checkboxes':
        return (
          '<div class="answers host-answers">' +
          q.options
            .map(
              (o, i) =>
                '<div class="ans host-ans opt-' + (i % 4) + '" data-i="' + i + '">' +
                '<span class="opt-key">' + String.fromCharCode(65 + i) + '</span>' +
                '<span class="ans-text">' + esc(o) + '</span>' +
                '<b class="tally" hidden>0</b></div>'
            )
            .join('') +
          '</div>'
        );
      case 'reorder':
        return (
          '<ol class="order-list is-static">' +
          q.items.map((o) => '<li><span class="ans-text">' + esc(o) + '</span></li>').join('') +
          '</ol>'
        );
      case 'range':
        return (
          '<div class="range-view"><div class="range-track"><span class="range-fill" style="width:50%"></span></div>' +
          '<div class="range-ends"><span>' + q.range.min + '</span><span>' + q.range.max + '</span></div></div>'
        );
      case 'location':
        return '<div class="map-box is-play" data-map></div>';
      case 'pinpoint':
        return '<div class="pin-stage is-play"><img src="' + q.pinpoint.image + '" alt="" /></div>';
      case 'type':
        return '<p class="host-note">' + esc(t('hostViewNote')) + '</p>';
      case 'info':
        return '<div class="info-slide">' + esc(q.note || '').replace(/\n/g, '<br />') + '</div>';
      case 'match':
        return (
          '<div class="match-view">' +
          '<ul class="match-col">' + q.left.map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul>' +
          '<ul class="match-col is-right">' + q.right.map((r) => '<li>' + esc(r) + '</li>').join('') + '</ul>' +
          '</div>'
        );
      default:
        return '';
    }
  }

  /* -------------------------------------------------------- O'YINCHI sahna */
  function playerStage(q) {
    switch (q.type) {
      case 'buttons':
        return (
          '<div class="answers play-answers">' +
          q.options
            .map(
              (o, i) =>
                '<button type="button" class="ans play-ans opt-' + (i % 4) + '" data-i="' + i + '">' +
                '<span class="opt-key">' + String.fromCharCode(65 + i) + '</span>' +
                '<span class="ans-text">' + esc(o) + '</span></button>'
            )
            .join('') +
          '</div>'
        );
      case 'checkboxes':
        return (
          '<p class="stage-hint">' + esc(t('correctHintMulti')) + (q.pick ? ' — ' + q.pick : '') + '</p>' +
          '<div class="answers play-answers is-multi">' +
          q.options
            .map(
              (o, i) =>
                '<button type="button" class="ans play-ans is-check opt-' + (i % 4) + '" data-i="' + i + '" aria-pressed="false">' +
                '<span class="box"></span><span class="ans-text">' + esc(o) + '</span></button>'
            )
            .join('') +
          '</div>'
        );
      case 'reorder':
        return (
          '<p class="stage-hint">' + esc(t('dragToOrder')) + '</p>' +
          '<ol class="order-list" data-order>' +
          q.items
            .map(
              (o, i) =>
                '<li draggable="true" data-v="' + esc(o) + '"><span class="ord-num">' + (i + 1) + '</span>' +
                '<span class="ans-text">' + esc(o) + '</span>' +
                '<span class="ord-tools"><button type="button" data-move="up" aria-label="' + esc(t('up')) + '">↑</button>' +
                '<button type="button" data-move="down" aria-label="' + esc(t('down')) + '">↓</button></span></li>'
            )
            .join('') +
          '</ol>'
        );
      case 'range': {
        const mid = (q.range.min + q.range.max) / 2;
        return (
          '<div class="range-play">' +
          '<output class="range-out" data-out>' + fmt(mid) + '</output>' +
          '<input type="range" data-range min="' + q.range.min + '" max="' + q.range.max + '" step="' + q.range.step + '" value="' + mid + '" />' +
          '<div class="range-ends"><span>' + fmt(q.range.min) + '</span><span>' + fmt(q.range.max) + '</span></div>' +
          '</div>'
        );
      }
      case 'location':
        return '<p class="stage-hint">' + esc(t('pickOnMap')) + '</p><div class="map-box is-play" data-map></div>';
      case 'pinpoint':
        return (
          '<p class="stage-hint">' + esc(t('pickOnImage')) + '</p>' +
          '<div class="pin-stage is-play" data-pin><img src="' + q.pinpoint.image + '" alt="" /></div>'
        );
      case 'type':
        return '<div class="type-play"><input type="text" data-type-in placeholder="' + esc(t('yourAnswerPh')) + '" autocomplete="off" /></div>';
      case 'info':
        return '<div class="info-slide">' + esc(q.note || '').replace(/\n/g, '<br />') + '</div>';
      case 'match':
        return (
          '<p class="stage-hint">' + esc(t('matchHint')) + '</p>' +
          '<div class="match-play" data-match>' +
          q.left
            .map(
              (l, i) =>
                '<div class="match-row"><span class="match-left">' + esc(l) + '</span>' +
                '<select data-left="' + esc(l) + '"><option value="">—</option>' +
                q.right.map((r) => '<option value="' + esc(r) + '">' + esc(r) + '</option>').join('') +
                '</select></div>'
            )
            .join('') +
          '</div>'
        );
      default:
        return '';
    }
  }

  function fmt(n) {
    return Math.round(n * 100) / 100;
  }

  /* ------------------------------------------------------- interaktivlik */
  function mountInteractions(q) {
    const stage = $('#pStage');
    const submit = $('#pSubmit');

    switch (q.type) {
      case 'buttons':
        stage.addEventListener('click', (e) => {
          const b = e.target.closest('.play-ans');
          if (!b || state.answered) return;
          lockAnswer({ idx: +b.dataset.i });
          $$('.play-ans', stage).forEach((x) => x.classList.add('is-dim'));
          b.classList.remove('is-dim');
          b.classList.add('is-picked');
        });
        break;

      case 'checkboxes':
        stage.addEventListener('click', (e) => {
          const b = e.target.closest('.play-ans');
          if (!b || state.answered) return;
          const on = b.classList.toggle('is-picked');
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
          const set = $$('.play-ans.is-picked', stage).map((x) => +x.dataset.i);
          g.draft = { set: set };
          submit.disabled = !set.length;
        });
        break;

      case 'reorder': {
        const ol = stage.querySelector('[data-order]');
        const renum = () => {
          $$('li', ol).forEach((li, i) => (li.querySelector('.ord-num').textContent = i + 1));
          g.draft = { order: $$('li', ol).map((li) => li.dataset.v) };
          submit.disabled = false;
        };
        ol.addEventListener('click', (e) => {
          const b = e.target.closest('button[data-move]');
          if (!b || state.answered) return;
          const li = b.closest('li');
          if (b.dataset.move === 'up' && li.previousElementSibling) ol.insertBefore(li, li.previousElementSibling);
          if (b.dataset.move === 'down' && li.nextElementSibling) ol.insertBefore(li.nextElementSibling, li);
          renum();
        });
        let drag = null;
        ol.addEventListener('dragstart', (e) => {
          drag = e.target.closest('li');
          if (drag) drag.classList.add('is-drag');
        });
        ol.addEventListener('dragend', () => {
          if (drag) drag.classList.remove('is-drag');
          drag = null;
          renum();
        });
        ol.addEventListener('dragover', (e) => {
          e.preventDefault();
          const li = e.target.closest('li');
          if (!li || !drag || li === drag) return;
          const r = li.getBoundingClientRect();
          const after = e.clientY > r.top + r.height / 2;
          ol.insertBefore(drag, after ? li.nextElementSibling : li);
        });
        renum();
        break;
      }

      case 'range': {
        const inp = stage.querySelector('[data-range]');
        const out = stage.querySelector('[data-out]');
        const upd = () => {
          out.textContent = fmt(parseFloat(inp.value));
          g.draft = { value: parseFloat(inp.value) };
          submit.disabled = false;
        };
        inp.addEventListener('input', upd);
        upd();
        break;
      }

      case 'location':
        mountMap(stage.querySelector('[data-map]'), (latlng) => {
          g.draft = { lat: latlng.lat, lng: latlng.lng };
          submit.disabled = false;
        }, true);
        break;

      case 'pinpoint': {
        const box = stage.querySelector('[data-pin]');
        box.addEventListener('click', (e) => {
          if (state.answered) return;
          const r = box.getBoundingClientRect();
          const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
          const y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
          let dot = box.querySelector('.pin-dot.is-me');
          if (!dot) {
            dot = document.createElement('span');
            dot.className = 'pin-dot is-me';
            box.appendChild(dot);
          }
          dot.style.left = x * 100 + '%';
          dot.style.top = y * 100 + '%';
          g.draft = { x: x, y: y };
          submit.disabled = false;
        });
        break;
      }

      case 'type': {
        const inp = stage.querySelector('[data-type-in]');
        inp.addEventListener('input', () => {
          g.draft = { text: inp.value };
          submit.disabled = !inp.value.trim();
        });
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && inp.value.trim()) submitDraft();
        });
        setTimeout(() => inp.focus(), 120);
        break;
      }

      case 'match': {
        const wrap = stage.querySelector('[data-match]');
        wrap.addEventListener('change', () => {
          const map = {};
          $$('select', wrap).forEach((s) => {
            if (s.value) map[s.dataset.left] = s.value;
          });
          g.draft = { map: map };
          submit.disabled = Object.keys(map).length === 0;
          // takroriy tanlovni belgilash
          const used = {};
          $$('select', wrap).forEach((s) => {
            used[s.value] = (used[s.value] || 0) + 1;
          });
          $$('select', wrap).forEach((s) => s.classList.toggle('is-dupe', !!s.value && used[s.value] > 1));
        });
        break;
      }
    }
  }

  function submitDraft() {
    if (state.answered || !g.draft) return;
    lockAnswer(g.draft);
  }

  function lockAnswer(payload) {
    if (state.answered) return;
    state.answered = true;
    g.frozen = QT.liveScore(g.points, QZ.now() - g.startAt, g.limitMs);
    QZ.send({ t: 'answer', a: payload });
    $('#pSubmit').disabled = true;
    $('#pSubmit').hidden = true;
    $('#pStage').classList.add('is-locked');
    const s = $('#pStatus');
    s.className = 'play-status is-locked';
    s.textContent = t('youAnswered') + ' · ' + g.frozen + ' ' + t('lockedAt');
  }

  function onAnsOk(m) {
    if (typeof m.frozen === 'number') g.frozen = m.frozen;
  }

  function onAnsweredCount(m) {
    if (state.role === 'host') $('#hAnswered').textContent = m.n + ' / ' + m.total + ' ' + t('answered');
  }

  /* -------------------------------------------------------------- xarita */
  let leafletP = null;
  function loadLeaflet() {
    if (leafletP) return leafletP;
    leafletP = new Promise((resolve, reject) => {
      if (window.L) return resolve(window.L);
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(css);
      const s = document.createElement('script');
      s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      s.onload = () => resolve(window.L);
      s.onerror = () => reject(new Error('leaflet'));
      document.head.appendChild(s);
    });
    return leafletP;
  }

  function mountMap(el, onPick, interactive) {
    if (!el) return;
    loadLeaflet()
      .then((L) => {
        const map = L.map(el, { attributionControl: true, worldCopyJump: true }).setView([25, 20], 2);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 18,
          attribution: '© OpenStreetMap'
        }).addTo(map);
        g.map = map;
        let mine = null;
        if (interactive) {
          map.on('click', (ev) => {
            if (state.answered) return;
            if (mine) map.removeLayer(mine);
            mine = L.marker(ev.latlng).addTo(map);
            if (onPick) onPick(ev.latlng);
          });
        }
        setTimeout(() => map.invalidateSize(), 150);
      })
      .catch(() => {
        el.innerHTML = '<p class="hint">' + esc(t('errConn')) + '</p>';
      });
  }

  /* ================================================================ REVEAL */
  function onReveal(m) {
    state.lastReveal = m;
    stopTicker();
    drain();
    if (state.role === 'host') revealHost(m);
    else revealPlayer(m);
  }

  function drain() {
    const pre = state.role === 'host' ? 'h' : 'p';
    const ring = $('#' + pre + 'Ring');
    const num = $('#' + pre + 'Timer');
    if (num) num.textContent = '0';
    if (ring) {
      ring.style.strokeDashoffset = RING_LEN;
      ring.classList.remove('is-low');
    }
    const live = $('#' + pre + 'Live');
    if (live && state.role === 'host') live.textContent = '0';
  }

  function correctHtml(q, a) {
    switch (q.type) {
      case 'buttons':
        return esc(q.options[a.correct]);
      case 'checkboxes':
        return a.correctSet.map((i) => esc(q.options[i])).join(' · ');
      case 'reorder':
        return a.order.map((o, i) => i + 1 + '. ' + esc(o)).join('  ');
      case 'range':
        return fmt(a.answer) + (a.tolerance ? ' (±' + fmt(a.tolerance) + ')' : '');
      case 'location':
        return a.lat.toFixed(3) + ', ' + a.lng.toFixed(3);
      case 'pinpoint':
        return '✓';
      case 'type':
        return esc(a.answer);
      case 'match':
        return a.pairs.map((p) => esc(p.left) + ' → ' + esc(p.right)).join(' · ');
      default:
        return '';
    }
  }

  function revealHost(m) {
    const q = g.q;
    const a = m.answer;
    if (q.type === 'buttons' || q.type === 'checkboxes') {
      const right = q.type === 'buttons' ? [a.correct] : a.correctSet;
      $$('#hStage .host-ans').forEach((el, i) => {
        el.classList.toggle('is-correct', right.indexOf(i) >= 0);
        el.classList.toggle('is-wrong', right.indexOf(i) < 0);
        const tl = el.querySelector('.tally');
        if (tl && m.tally) {
          tl.hidden = false;
          tl.textContent = m.tally[i];
        }
      });
    } else if (q.type === 'range') {
      const pct = ((a.answer - q.range.min) / (q.range.max - q.range.min)) * 100;
      const fill = $('#hStage .range-fill');
      if (fill) fill.style.width = Math.max(0, Math.min(100, pct)) + '%';
    } else if (q.type === 'location' && g.map && window.L) {
      const L = window.L;
      L.circle([a.lat, a.lng], {
        radius: a.radiusKm * 1000,
        color: '#0d9488',
        fillColor: '#14b8a6',
        fillOpacity: 0.2
      }).addTo(g.map);
      L.marker([a.lat, a.lng]).addTo(g.map);
      g.map.setView([a.lat, a.lng], 4);
    } else if (q.type === 'pinpoint') {
      const stage = $('#hStage .pin-stage');
      if (stage) {
        const dot = document.createElement('span');
        dot.className = 'pin-dot';
        dot.style.left = a.x * 100 + '%';
        dot.style.top = a.y * 100 + '%';
        dot.style.setProperty('--pr', a.radius * 100 + '%');
        stage.appendChild(dot);
      }
    }

    $('#hCorrect').innerHTML = m.scored
      ? '<span class="lbl">' + esc(t('correctIs')) + '</span> <b>' + correctHtml(q, a) + '</b>'
      : '';
    $('#hExplain').textContent = a.explain || '';
    $('#hExplain').hidden = !a.explain;
    $('#hMiniBoard').innerHTML = miniBoard(m.top);

    const detWrap = $('#hPlayerDetailsWrap');
    if (detWrap) {
      detWrap.hidden = !m.playerDetails;
      if (m.playerDetails) $('#hPlayerDetails').innerHTML = playerDetailsHtml(m.playerDetails);
    }

    $('#hNextBtn').textContent = m.isLast ? t('showResults') : t('nextQ');
    $('#hRevealBox').hidden = false;
    $('#hSkipBtn').hidden = true;
  }

  function playerDetailsHtml(list) {
    if (!list || !list.length) return '<li class="empty-note">—</li>';
    return list
      .map(
        (p) =>
          '<li class="' + (p.correct ? 'is-correct' : p.answered ? 'is-wrong' : 'is-empty') + '">' +
          window.avatarBadge(p.avatar, 26) +
          '<span class="pd-nick">' + esc(p.nick) + '</span>' +
          '<span class="pd-q">' + esc(p.questionText || '') + '</span>' +
          '<span class="pd-mark">' + (p.answered ? (p.correct ? '✓' : '✗') : '…') + '</span>' +
          '</li>'
      )
      .join('');
  }

  function revealPlayer(m) {
    const q = g.q;
    const a = m.answer;
    const me = m.me || {};
    if (state.you) state.you.score = me.score || 0;

    if (q.type === 'buttons' || q.type === 'checkboxes') {
      const right = q.type === 'buttons' ? [a.correct] : a.correctSet;
      const picked = q.type === 'buttons' ? [me.detail && me.detail.idx] : (me.detail && me.detail.set) || [];
      $$('#pStage .play-ans').forEach((el, i) => {
        el.classList.remove('is-dim');
        el.disabled = true;
        el.classList.toggle('is-correct', right.indexOf(i) >= 0);
        el.classList.toggle('is-wrong', picked.indexOf(i) >= 0 && right.indexOf(i) < 0);
      });
    } else if (q.type === 'reorder') {
      const ol = $('#pStage [data-order]');
      if (ol)
        $$('li', ol).forEach((li, i) => {
          li.classList.toggle('is-correct', li.dataset.v === a.order[i]);
          li.classList.toggle('is-wrong', li.dataset.v !== a.order[i]);
        });
    } else if (q.type === 'range') {
      const inp = $('#pStage [data-range]');
      if (inp) inp.disabled = true;
      const out = $('#pStage [data-out]');
      if (out) out.textContent = fmt(a.answer) + ' ← ' + t('correctIs');
    } else if (q.type === 'location' && g.map && window.L) {
      const L = window.L;
      L.circle([a.lat, a.lng], { radius: a.radiusKm * 1000, color: '#0d9488', fillColor: '#14b8a6', fillOpacity: 0.2 }).addTo(g.map);
      L.marker([a.lat, a.lng]).addTo(g.map);
      if (me.detail && Number.isFinite(me.detail.lat)) {
        L.polyline(
          [
            [me.detail.lat, me.detail.lng],
            [a.lat, a.lng]
          ],
          { color: '#64748b', dashArray: '4 6', weight: 2 }
        ).addTo(g.map);
      }
      g.map.setView([a.lat, a.lng], 3);
    } else if (q.type === 'pinpoint') {
      const stage = $('#pStage [data-pin]');
      if (stage) {
        const dot = document.createElement('span');
        dot.className = 'pin-dot';
        dot.style.left = a.x * 100 + '%';
        dot.style.top = a.y * 100 + '%';
        dot.style.setProperty('--pr', a.radius * 100 + '%');
        stage.appendChild(dot);
      }
    } else if (q.type === 'match') {
      const wrap = $('#pStage [data-match]');
      if (wrap) {
        const right = {};
        a.pairs.forEach((p) => (right[p.left] = p.right));
        $$('.match-row', wrap).forEach((row) => {
          const sel = row.querySelector('select');
          sel.disabled = true;
          const ok = QT.norm(sel.value) === QT.norm(right[sel.dataset.left] || '');
          row.classList.toggle('is-correct', ok);
          row.classList.toggle('is-wrong', !ok);
          if (!ok) {
            const b = document.createElement('span');
            b.className = 'match-fix';
            b.textContent = right[sel.dataset.left] || '';
            row.appendChild(b);
          }
        });
      }
    }

    const s = $('#pStatus');
    if (!m.scored) {
      s.className = 'play-status';
      s.textContent = t('infoSlide');
    } else if (!me.answered) {
      s.className = 'play-status is-late';
      s.textContent = t('lateMsg');
    } else if (me.correct) {
      s.className = 'play-status is-good';
      s.textContent = t('correctMsg') + ' +' + me.gain + ' ' + t('points');
    } else if (me.gain > 0) {
      s.className = 'play-status is-part';
      s.textContent = t('partialMsg') + ' +' + me.gain + ' ' + t('points');
    } else {
      s.className = 'play-status is-bad';
      s.textContent = t('wrongMsg');
    }

    $('#pLive').textContent = me.gain != null ? '+' + me.gain : '0';
    $('#pLive').classList.toggle('is-gain', !!me.gain);
    $('#pTotal').textContent = (me.score || 0) + ' ' + t('points');

    $('#pCorrect').innerHTML = m.scored
      ? '<span class="lbl">' + esc(t('correctIs')) + '</span> <b>' + correctHtml(q, a) + '</b>'
      : '';
    $('#pExplain').textContent = a.explain || '';
    $('#pExplain').hidden = !a.explain;
    $('#pRevealHead').innerHTML =
      '<span class="pill">' + (me.rank || '-') + ' / ' + (me.players || 1) + ' ' + esc(t('place')) + '</span>' +
      '<span class="pill">' + (me.score || 0) + ' ' + esc(t('points')) + '</span>' +
      (me.detail && Number.isFinite(me.detail.distKm) ? '<span class="pill">' + esc(t('distance')) + ': ' + me.detail.distKm + ' km</span>' : '') +
      (me.streak >= 2 ? '<span class="pill pill-streak">🔥 ' + me.streak + ' ' + esc(t('streak')) + '</span>' : '');
    $('#pMiniBoard').innerHTML = miniBoard(m.top);
    $('#pRevealBox').hidden = false;
    setTimeout(() => {
      try {
        $('#pRevealBox').scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (e) {}
    }, 140);
  }

  function miniBoard(top) {
    if (!top || !top.length) return '<li class="empty-note">—</li>';
    return top
      .map(
        (p) =>
          '<li' + (state.you && p.pid === state.you.pid ? ' class="is-you"' : '') + '>' +
          '<span class="rank-num">' + p.rank + '</span>' +
          window.avatarBadge(p.avatar, 30) +
          '<span class="rank-nick">' + esc(p.nick) + '</span>' +
          (p.gain ? '<span class="rank-gain">+' + p.gain + '</span>' : '') +
          '<b>' + p.score + '</b></li>'
      )
      .join('');
  }

  /* ================================================================= FINAL */
  function onFinal(m) {
    stopTicker();
    state.lastFinal = m;
    renderFinal(m);
    QZ.show('final');
    startConfetti();
    if (state.role === 'host') announceWinners(m.ranking);
  }

  // Ko'p brauzerlarda o'zbekcha ovoz mavjud emas — shu bo'lgan ovozlar
  // orasidan eng yaqinini (uz -> tr -> ru) tanlaymiz, aks holda standart
  // ovoz ishlatiladi (talaffuzi 100% to'g'ri bo'lmasligi mumkin).
  function pickVoice() {
    const voices = window.speechSynthesis.getVoices() || [];
    if (!voices.length) return null;
    return (
      voices.find((v) => /^uz/i.test(v.lang)) ||
      voices.find((v) => /^tr/i.test(v.lang)) ||
      voices.find((v) => /^ru/i.test(v.lang)) ||
      null
    );
  }

  function announceWinners(ranking) {
    if (!window.speechSynthesis || !Array.isArray(ranking) || !ranking.length) return;
    const place = ['birinchi', 'ikkinchi', 'uchinchi'];
    const lines = ranking
      .slice(0, 3)
      .map((p, i) => p.nick + ' ' + place[i] + ' o‘rinni egalladi')
      .join('. ');
    const speak = () => {
      const utter = new SpeechSynthesisUtterance('Tabriklaymiz! ' + lines + '.');
      const voice = pickVoice();
      if (voice) {
        utter.voice = voice;
        utter.lang = voice.lang;
      } else {
        utter.lang = 'uz-UZ';
      }
      utter.rate = 0.92;
      try {
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utter);
      } catch (e) {}
    };
    if (window.speechSynthesis.getVoices().length) speak();
    else window.speechSynthesis.addEventListener('voiceschanged', speak, { once: true });
  }

  function renderFinal(m) {
    const r = m.ranking || [];
    const order = [1, 0, 2];
    $('#podium').innerHTML = order
      .filter((i) => r[i])
      .map((i) => {
        const p = r[i];
        return (
          '<div class="pod pod-' + p.rank + (state.you && p.pid === state.you.pid ? ' is-you' : '') + '">' +
          '<span class="pod-av">' + window.avatarBadge(p.avatar, 58) + '</span>' +
          '<b class="pod-nick">' + esc(p.nick) + '</b>' +
          '<span class="pod-score">' + p.score + ' ' + esc(t('points')) + '</span>' +
          '<div class="pod-block"><span>' + p.rank + '</span></div></div>'
        );
      })
      .join('');

    $('#rankList').innerHTML = r
      .slice(3)
      .map(
        (p) =>
          '<li' + (state.you && p.pid === state.you.pid ? ' class="is-you"' : '') + '>' +
          '<span class="rank-num">' + p.rank + '</span>' +
          window.avatarBadge(p.avatar, 32) +
          '<span class="rank-nick">' + esc(p.nick) + '</span>' +
          '<b>' + p.score + ' ' + esc(t('points')) + '</b></li>'
      )
      .join('');
    $('#rankWrap').hidden = r.length <= 3;

    let msg = t('thanks');
    if (state.role === 'player' && state.you) {
      const me = r.find((x) => x.pid === state.you.pid);
      if (me) msg = t('youFinished') + ': ' + me.rank + ' ' + t('place') + ' · ' + me.score + ' ' + t('points');
    } else if (r[0]) {
      msg = '🏆 ' + r[0].nick + ' — ' + r[0].score + ' ' + t('points');
    }
    $('#finalMsg').textContent = msg;
    $('#finalTitlePill').textContent = m.title || '';
    $('#newGameBtn').hidden = state.role !== 'host';
    $('#newQuizBtn').hidden = state.role !== 'host';
  }

  /* -------------------------------------------------------------- konfeti */
  const cv = $('#confetti');
  const ctx = cv ? cv.getContext('2d') : null;
  let parts = [];
  let confRaf = null;

  function startConfetti() {
    if (!ctx) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    cv.width = innerWidth * dpr;
    cv.height = innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(document.documentElement);
    const colors = [
      css.getPropertyValue('--brand').trim() || '#14b8a6',
      css.getPropertyValue('--brand-2').trim() || '#3b82c4',
      css.getPropertyValue('--ok').trim() || '#12a87a',
      css.getPropertyValue('--text').trim() || '#0b1f22'
    ];
    parts = Array.from({ length: 140 }, () => ({
      x: innerWidth / 2 + (Math.random() - 0.5) * innerWidth * 0.6,
      y: innerHeight * 0.3 + (Math.random() - 0.5) * 90,
      vx: (Math.random() - 0.5) * 7,
      vy: Math.random() * -9 - 3,
      s: 4 + Math.random() * 7,
      r: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.28,
      c: colors[(Math.random() * colors.length) | 0],
      life: 1
    }));
    if (!confRaf) confRaf = requestAnimationFrame(tickConfetti);
  }

  function tickConfetti() {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    let alive = 0;
    parts.forEach((p) => {
      p.vy += 0.22;
      p.vx *= 0.995;
      p.x += p.vx;
      p.y += p.vy;
      p.r += p.vr;
      if (p.y > innerHeight * 0.75) p.life -= 0.018;
      if (p.life <= 0) return;
      alive++;
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.r);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s * 0.55);
      ctx.restore();
    });
    if (alive > 0) confRaf = requestAnimationFrame(tickConfetti);
    else {
      confRaf = null;
      ctx.clearRect(0, 0, innerWidth, innerHeight);
    }
  }

  function stopConfetti() {
    if (confRaf) cancelAnimationFrame(confRaf);
    confRaf = null;
    parts = [];
    if (ctx) ctx.clearRect(0, 0, innerWidth, innerHeight);
  }

  /* ================================================================== INIT */
  function init() {
    /* profil */
    $('#avatarGrid').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-av]');
      if (!b || !state.you) return;
      state.you.avatar = b.dataset.av;
      renderAvatarGrid();
      renderNickPreview();
    });
    $('#shuffleBtn').addEventListener('click', () => {
      if (!state.you) return;
      state.you.avatar = QZ.avatars[(Math.random() * QZ.avatars.length) | 0].id;
      renderAvatarGrid();
      renderNickPreview();
    });
    $('#readyBtn').addEventListener('click', () => {
      if (!state.you) return;
      const nick = ($('#nickInput').value || '').trim().slice(0, 16) || state.you.nick;
      state.you.nick = nick;
      QZ.send({ t: 'profile', nick: nick, avatar: state.you.avatar });
      QZ.show('plobby');
    });
    $('#pEditBtn').addEventListener('click', () => {
      renderAvatarGrid();
      renderNickPreview();
      $('#nickInput').value = state.you ? state.you.nick : '';
      QZ.show('nick');
    });

    /* host boshqaruvi */
    $('#startNowBtn').addEventListener('click', () => {
      if (!state.lastLobby || !state.lastLobby.players.length) {
        $('#waitNote').textContent = t('needPlayers');
        return;
      }
      QZ.send({ t: 'host_start' });
    });
    $('#closeRoomBtn').addEventListener('click', () => {
      QZ.send({ t: 'host_close' });
      state.code = null;
      QZ.show('dash');
    });
    $('#copyCodeBtn').addEventListener('click', () => {
      const code = $('#codeBig').textContent;
      navigator.clipboard
        .writeText(code)
        .then(() => QZ.toast(t('copied'), 'ok'))
        .catch(() => {});
    });
    $('#hSkipBtn').addEventListener('click', () => QZ.send({ t: 'host_skip' }));
    $('#hPauseBtn').addEventListener('click', () => QZ.send({ t: isPaused ? 'host_resume' : 'host_pause' }));
    $('#hNextBtn').addEventListener('click', () => QZ.send({ t: 'host_next' }));
    $('#newGameBtn').addEventListener('click', () => {
      stopConfetti();
      QZ.send({ t: 'host_reset' });
      QZ.show('hostlobby');
    });
    $('#newQuizBtn').addEventListener('click', () => {
      QZ.send({ t: 'host_close' });
      state.code = null;
      state.lastLobby = null;
      stopConfetti();
      QZ.show('dash');
    });

    /* o'yinchi javobni yuborish */
    $('#pSubmit').addEventListener('click', submitDraft);

    /* klaviatura yorliqlari (tugmalar turi) */
    document.addEventListener('keydown', (e) => {
      if (state.screen !== 'play' || state.answered || !g.q || g.q.type !== 'buttons') return;
      const i = { 1: 0, 2: 1, 3: 2, 4: 3, a: 0, b: 1, c: 2, d: 3 }[String(e.key).toLowerCase()];
      if (i == null) return;
      const btn = $('#pStage .play-ans[data-i="' + i + '"]');
      if (btn) btn.click();
    });

    window.addEventListener('resize', () => {
      if (g.map) setTimeout(() => g.map.invalidateSize(), 60);
    });
  }

  function relang() {
    if (state.lastLobby) renderLobby(state.lastLobby);
    if (state.you) {
      renderYouCard();
      renderAvatarGrid();
    }
    if (state.lastFinal && state.screen === 'final') renderFinal(state.lastFinal);
  }

  QZ.play = {
    init: init,
    relang: relang,
    renderLobby: renderLobby,
    renderReview: renderReview,
    renderAvatarGrid: renderAvatarGrid,
    renderNickPreview: renderNickPreview,
    renderYouCard: renderYouCard,
    onQuestion: onQuestion,
    onAnsOk: onAnsOk,
    onAnsweredCount: onAnsweredCount,
    onReveal: onReveal,
    onFinal: onFinal,
    onPaused: onPaused,
    onResumed: onResumed,
    stopConfetti: stopConfetti
  };
})();
