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
  // Host ekranida yangi o'yinchi qo'shilganda ovoz chiqadi: o'qituvchi
  // ekranga qaramasa ham kimning kirganini sezadi. Faqat SON OSHGANDA
  // yangraydi (chiqib ketish yoki qayta ulanishda emas) va faqat lobbida.
  let lastLobbyCount = -1;
  // Ovoz bilan e'lon qilingan o'yinchilar (pid) — bir odam ikki marta
  // aytilmasin (qayta ulanish, relang, ro'yxat yangilanishi).
  const greeted = Object.create(null);
  // Nomni ovoz uchun tozalash: emoji/belgilar Azure talaffuzini buzadi.
  function nickForVoice(nick) {
    return String(nick || '')
      .replace(/[^\p{L}\p{N}'’\- ]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40);
  }
  // TTS raqamni ("1") sonlik ("bir") deb o'qiydi, tartib ("birinchi") emas —
  // shuning uchun "1-guruh" ovozda "bir guruh" bo'lib eshitilardi. Guruh
  // nomini OVOZ uchun tartib sonli so'zga almashtiradi; ekrandagi yozuv
  // ("1-guruh") o'zgarmaydi, faqat gapirishda shu ishlatiladi.
  const TEAM_ORDINAL_WORDS = ['', 'birinchi', 'ikkinchi', 'uchinchi', "to'rtinchi"];
  function teamNameForVoice(tm) {
    if (!tm) return '';
    return (TEAM_ORDINAL_WORDS[tm.id] || tm.name) + ' guruh';
  }
  function greetNewPlayers(m) {
    if (state.role !== 'host') return;
    const first = lastLobbyCount < 0;
    const canSay = !!(QZ.tts && !QZ.tts.isMuted());
    (m.players || []).forEach((p) => {
      if (greeted[p.pid]) return;
      greeted[p.pid] = 1;
      // Sahifa ochilganda ro'yxatda turgan o'yinchilar qayta e'lon
      // qilinmaydi; faqat lobbi kutayotgan paytda qo'shilganlar aytiladi.
      if (first || m.phase !== 'lobby' || !canSay) return;
      const nick = nickForVoice(p.nick);
      if (!nick) return;
      // Guruhli jang bo'lsa — necha-guruhligi ham aytiladi.
      const tm = m.teams && p.team ? m.teams.find((x) => x.id === p.team) : null;
      QZ.tts.sayQueued(nick + (tm ? ', ' + teamNameForVoice(tm) : '') + ', xush kelibsiz!');
    });
  }
  // O'quvchi tanlagan guruh (profil yuborilmaguncha shu yerda lokal saqlanadi).
  let myTeam = null;
  function renderTeamPick(m) {
    const wrap = $('#teamPickWrap');
    const grid = $('#teamPickGrid');
    if (!wrap || !grid) return;
    const teams = m && m.teamCount ? m.teams : null;
    wrap.hidden = !teams;
    if (!teams) {
      myTeam = null;
      return;
    }
    grid.innerHTML = teams
      .map(
        (tm) =>
          '<button type="button" class="team-pick-btn' + (myTeam === tm.id ? ' is-on' : '') + '" data-team="' +
          tm.id + '" style="--tc:' + esc(tm.color) + '">' + esc(tm.name) + '</button>'
      )
      .join('');
  }

  function renderLobby(m) {
    renderTeamPick(m);
    const n = m.players.length;
    if (state.role === 'host' && lastLobbyCount >= 0 && n > lastLobbyCount) {
      try {
        if (window.SFX && SFX.join) SFX.join();
      } catch (e) {}
    }
    try {
      greetNewPlayers(m);
    } catch (e) {}
    lastLobbyCount = n;
    state.lastLobby = m;
    // Guruhli jangda har o'yinchi chipi o'z guruhi rangida chegaralanadi —
    // hali o'yin boshlanmasdan kim qaysi guruhda ekani ko'rinib tursin.
    function chipHtml(p) {
      const tm = m.teams && p.team ? m.teams.find((x) => x.id === p.team) : null;
      return (
        '<span class="player-chip' + (tm ? ' has-team' : '') + '"' + (tm ? ' style="--tc:' + tm.color + '"' : '') + '>' +
        window.avatarBadge(p.avatar, 34) + esc(p.nick) + '</span>'
      );
    }
    // Hostning o'zi ko'radigan chipda "✕" tugma qo'shiladi — bosilsa shu
    // o'quvchi xonadan chiqarib yuboriladi (tartib buzganda, xato ism bilan
    // kirganda va h.k.). O'quvchining o'z ekranida bu tugma chiqmaydi.
    function chipHtmlHost(p) {
      const tm = m.teams && p.team ? m.teams.find((x) => x.id === p.team) : null;
      return (
        '<span class="player-chip player-chip-host' + (tm ? ' has-team' : '') + '"' + (tm ? ' style="--tc:' + tm.color + '"' : '') + '>' +
        window.avatarBadge(p.avatar, 34) + esc(p.nick) +
        '<button type="button" class="player-kick" data-kick-pid="' + esc(p.pid) + '" data-kick-nick="' + esc(p.nick) +
        '" title="Xonadan chiqarib yuborish">✕</button></span>'
      );
    }
    const chips = m.players.map(chipHtml).join('');
    // Hostda guruhli jang bo'lsa — o'yinchilar TEKISLAB emas, guruh-guruh
    // (nomi va rangi bilan) ko'rsatiladi, shu guruhga kim qo'shilganini
    // darhol ko'rish uchun. O'quvchining o'z ekranida oddiy tekis ro'yxat
    // (rang bilan chegaralangan) qoladi — u faqat o'zinikini biladi.
    if (m.teamCount && m.teams) {
      const groupsHtml = m.teams
        .map((tm) => {
          const mine = m.players.filter((p) => p.team === tm.id);
          return (
            '<div class="lobby-team-group" style="--tc:' + tm.color + '">' +
            '<h4 class="lobby-team-name">' + esc(tm.name) + ' (' + mine.length + ')</h4>' +
            '<div class="player-grid">' + (mine.length ? mine.map(chipHtmlHost).join('') : '<span class="empty-note">—</span>') + '</div>' +
            '</div>'
          );
        })
        .join('');
      $('#lobbyGrid').innerHTML = groupsHtml;
    } else {
      $('#lobbyGrid').innerHTML = m.players.map(chipHtmlHost).join('');
    }
    $('#pLobbyGrid').innerHTML = chips;
    $('#lobbyCount').textContent = m.players.length;
    $('#pLobbyCount').textContent = m.players.length;
    $('#lobbyTitlePill').textContent = m.title || t('dashTitle');
    $('#lobbyQPill').textContent = (m.total || 0) + ' ' + t('qCount');
    // O'quvchilar ham testning manbasini (fan/sinf/mavzu yoki nomi) ko'rsin —
    // avval faqat hostga ko'rinardi.
    const pTitlePill = $('#pLobbyTitlePill');
    if (pTitlePill) {
      pTitlePill.textContent = m.title || '';
      pTitlePill.hidden = !m.title;
    }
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

  // AI ba'zan mazmunan xato javobni "to'g'ri" deb belgilaydi (masalan
  // "Ctrl+V" o'rniga "Ctrl+Z") — bunday xatoni matn/indeks solishtirish
  // orqali (server/ai.js) avtomatik tutib bo'lmaydi, chunki AI ikkalasida
  // ham bir xil (lekin noto'g'ri) fikrda bo'ladi. Shuning uchun o'qituvchi
  // "Savollarni ko'rib chiqish"da variantni bosib, to'g'ri javobni o'zi
  // belgilab qo'ya oladi (host_edit_bank_q).
  function reviewOptionRow(q, o, i, on) {
    return (
      '<span class="rev-opt-row">' +
      '<button type="button" class="rev-mark' + (on ? ' is-on' : '') + '" title="To‘g‘ri javob qilib belgilash" ' +
      'data-qtype="' + esc(q.type) + '" data-qid="' + esc(q.id) + '" data-j="' + i + '">' + (on ? '✓' : '') + '</button>' +
      '<input type="text" class="rev-opt-input" value="' + esc(o) + '" data-qtype="' + esc(q.type) + '" data-qid="' +
      esc(q.id) + '" data-j="' + i + '" />' +
      '</span>'
    );
  }
  function reviewQuestionHtml(q) {
    switch (q.type) {
      case 'buttons':
        return '<span class="rev-opts">' + q.options.map((o, i) => reviewOptionRow(q, o, i, i === q.correct)).join('') + '</span>';
      case 'checkboxes':
        return '<span class="rev-opts">' + q.options.map((o, i) => reviewOptionRow(q, o, i, q.correctSet.indexOf(i) >= 0)).join('') + '</span>';
      case 'reorder':
        return q.items.map((o, i) => i + 1 + '. ' + esc(o)).join('  ');
      case 'type':
        return (
          'Javob: <input type="text" class="rev-opt-input" value="' + esc(q.answer) +
          '" data-qtype="type" data-qid="' + esc(q.id) + '" />'
        );
      case 'match':
        return (
          '<span class="rev-opts">' +
          q.pairs
            .map(
              (p, i) =>
                '<span class="rev-pair-row">' +
                '<input type="text" class="rev-opt-input" value="' + esc(p.left) + '" data-qtype="match" data-qid="' +
                esc(q.id) + '" data-j="' + i + '" data-side="left" /> → ' +
                '<input type="text" class="rev-opt-input" value="' + esc(p.right) + '" data-qtype="match" data-qid="' +
                esc(q.id) + '" data-j="' + i + '" data-side="right" />' +
                '</span>'
            )
            .join('') +
          '</span>'
        );
      default:
        return '';
    }
  }

  // "Yana savol qo'shish" tugmasi faqat bank AI'dan (manba matn/mavzu bilan)
  // generatsiya qilingan xonada ko'rinadi — mavzu-bank (QB.TOPICS) yoki
  // saqlangan testda asl manba saqlanmagani uchun qo'shib bo'lmaydi.
  let canAddMoreBank = false;
  // Joriy xona QAYSI saqlangan testdan ochilgan (bo'lsa) — savol
  // o'chirish/AI'dan qo'shishdan keyin "💾 O'zgarishlarni saqlash" tugmasi
  // faqat shu holatda ko'rinadi (yangi, hali saqlanmagan testda kerak emas,
  // undan "Testni saqlab qo'yish" paneli — pastdagi — ishlatiladi).
  let currentSavedSlug = null;
  function setSavedSlug(slug) {
    currentSavedSlug = slug || null;
    const btn = $('#syncBankBtn');
    if (btn) btn.hidden = !currentSavedSlug;
  }
  // "Oldingi mavzudan qo'shish" uchun zaxira manba: editor.js'dagi aniq TOC
  // (kitob mundarijasi/yillik reja/to'garak) navigatsiyasi ishlamasa ham
  // (masalan test ⚡ orqali qayta ochilgan, brauzerda TOC holati yo'q)
  // ishlashi uchun — server room_created orqali yuboradi.
  let currentBookMeta = null;
  function setBookMeta(m) {
    currentBookMeta =
      m && m.bookFile && m.pageFrom != null ? { file: m.bookFile, from: m.pageFrom, to: m.pageTo } : null;
  }
  // Aniq TOC topilmasa: shu kitobning JORIY bo'limdan OLDINGI bir necha
  // beti (taxminiy "oldingi mavzu" — aniq dars chegarasini bilmasak ham).
  async function getPageWindowFallback() {
    if (!currentBookMeta) return null;
    const to = currentBookMeta.from;
    const from = Math.max(1, to - 10);
    if (from >= to) return null;
    try {
      const r = await fetch(
        '/api/books/topic-text?file=' + encodeURIComponent(currentBookMeta.file) + '&from=' + from + '&to=' + to
      );
      const d = await r.json();
      if (!d.ok || !d.text) return null;
      return { mode: 'text', text: d.text, title: d.title || '' };
    } catch (e) {
      return null;
    }
  }
  // IKKI BOSQICHLI, o'qituvchi nazoratida (xuddi oddiy testdagi kabi): har
  // bosishda AYNI shu mavzuda qidiradi; shu mavzuda BIRON MARTA hech narsa
  // topilmasa — flag qo'yiladi, shundan KEYINGI bosishda OLDINGI mavzudan
  // qo'shadi. Yangi test/xona ochilganda qayta boshlanadi (setCanAddMore).
  let bankTopicExhausted = false;
  function setCanAddMore(v) {
    canAddMoreBank = !!v;
    bankTopicExhausted = false;
  }
  function resetMoreBankBtn() {
    const btn = $('#moreBankQBtn');
    if (btn) {
      btn.disabled = false;
      btn.textContent = "➕ Yana savol qo‘shish (AI'dan)";
    }
    const regenBtn = $('#regenBankQBtn');
    if (regenBtn) {
      regenBtn.disabled = false;
      regenBtn.textContent = '🔄 Hammasini qaytadan tuzish';
    }
    const verifyBtn = $('#verifyBankQBtn');
    if (verifyBtn) {
      verifyBtn.disabled = false;
      verifyBtn.textContent = '🔍 Tekshirish';
    }
  }

  // 'no_new_questions'/'more_failed' xatosi keldi: birinchi marta bo'lsa —
  // shu mavzu tugaganini bildirib, keyingi bosishga tayyorlanadi; ikkinchi
  // marta (allaqachon OLDINGI mavzudan so'ralgan bo'lsa) — u ham topmadi.
  function handleMoreBankErr() {
    resetMoreBankBtn();
    if (!bankTopicExhausted) {
      bankTopicExhausted = true;
      QZ.toast('Bu mavzuda hozircha yangi savol topilmadi. Yana bossangiz, OLDINGI mavzudan qo‘shib beradi.', 'bad');
    } else {
      QZ.toast('Oldingi mavzuda ham yangi savol topilmadi.', 'bad');
    }
  }

  // Shu mavzu tugagach (bankTopicExhausted), keyingi bosishda chaqiriladi —
  // editor.js'dan OLDINGI mavzu manbasini so'rab, shu bilan qayta so'rov
  // yuboradi (server TOC'ni bilmaydi, shuning uchun manba brauzerdan keladi).
  async function sendBankMoreFromPrevTopic(btn) {
    let prev = null;
    try {
      prev = QZ.editor && QZ.editor.getPreviousTopicSource ? await QZ.editor.getPreviousTopicSource() : null;
    } catch (e) {}
    // Aniq TOC (dars chegarasi) topilmasa — shu kitobning oldingi bir necha
    // betidan (taxminiy) urinib ko'ramiz, chunki brauzer TOC holatini
    // bilmasligi mumkin (masalan test ⚡ orqali qayta ochilgan bo'lsa).
    if (!prev) {
      try {
        prev = await getPageWindowFallback();
      } catch (e) {}
    }
    if (!prev) {
      // Oldingi mavzu umuman topilmadi (masalan test "Mavzu" — erkin
      // matn — asosida tuzilgan, kitob/bet bilan bog'liq emas, shuning
      // uchun "oldingi dars" tushunchasi yo'q). Bo'sh qo'ymasdan, AYNI
      // shu mavzuda яна bir bor (endi takroriy savol ham qabul qilinadi
      // — qarang handleMoreBankErr/addMoreButtons) urinib ko'ramiz.
      if (btn) btn.textContent = 'Qo‘shilmoqda...';
      QZ.send({ t: 'host_more_bank_q' });
      return;
    }
    if (btn) btn.textContent = 'Oldingi mavzudan qo‘shilmoqda...';
    QZ.send({
      t: 'host_more_bank_q_from',
      source: { mode: prev.mode, text: prev.text || '', topic: prev.topic || '', title: prev.title }
    });
  }

  // Individual test yaratilganda: o'qituvchi o'quvchilarga berishdan oldin
  // AI generatsiya qilgan barcha savol variantlarini ko'rib chiqishi uchun.
  function renderReview(bank) {
    const wrap = $('#reviewWrap');
    if (!wrap) return;
    resetMoreBankBtn();
    const syncBtn = $('#syncBankBtn');
    if (syncBtn) syncBtn.hidden = !currentSavedSlug;
    if ($('#syncBankStatus')) $('#syncBankStatus').textContent = '';
    if (!bank) {
      wrap.hidden = true;
      if ($('#moreBankQBtn')) $('#moreBankQBtn').hidden = true;
      if (syncBtn) syncBtn.hidden = true;
      return;
    }
    const parts = [];
    Object.keys(bank).forEach((type) => {
      const list = bank[type];
      if (!list || !list.length) return;
      parts.push('<h4>' + esc(REVIEW_TYPE_LABEL[type] || type) + ' (' + list.length + ' variant)</h4>');
      parts.push(
        '<ol>' +
          list
            .map((q) => {
              const editable = type === 'buttons' || type === 'checkboxes' || type === 'type' || type === 'match';
              // AI'ning ikkinchi, mustaqil so'rovi orqali qayta tekshirilgan
              // savol ekanini bildiruvchi kichik belgi (qarang server/ai.js
              // -> verifyButtons). O'qituvchiga qaysi savollar allaqachon
              // nazoratdan o'tganini ko'rsatadi.
              const verifiedBadge = q.verified
                ? '<span class="rev-verified" title="AI ikkinchi, mustaqil so‘rov bilan qayta tekshirgan">✓ tekshirildi</span>'
                : '';
              return (
                '<li data-type="' + esc(type) + '" data-id="' + esc(q.id) + '">' +
                '<button type="button" class="review-del" title="Bu savolni o‘chirish">✕</button>' +
                verifiedBadge +
                (editable
                  ? '<textarea class="rev-qtext" rows="2" data-qtype="' + esc(type) + '" data-qid="' + esc(q.id) + '">' + esc(q.text) + '</textarea>'
                  : '<b>' + esc(q.text) + '</b><br>') +
                reviewQuestionHtml(q) +
                '</li>'
              );
            })
            .join('') +
          '</ol>'
      );
    });
    if (!parts.length) {
      wrap.hidden = true;
      if ($('#moreBankQBtn')) $('#moreBankQBtn').hidden = true;
      if (syncBtn) syncBtn.hidden = true;
      return;
    }
    $('#reviewList').innerHTML = parts.join('');
    wrap.hidden = false;
    if ($('#moreBankQBtn')) $('#moreBankQBtn').hidden = !canAddMoreBank;
    if ($('#regenBankQBtn')) $('#regenBankQBtn').hidden = !canAddMoreBank;
    if ($('#verifyBankQBtn')) $('#verifyBankQBtn').hidden = !canAddMoreBank;
  }

  /* Individual test: ko'rib chiqqandan keyin saqlash + ulashish havolasi.
     Sinf / fan / mavzu boshida tanlangani uchun avtomat to'ldiriladi. */
  function renderSavePanel(m) {
    const wrap = $('#indivSaveWrap');
    if (!wrap) return;
    if (!m) {
      wrap.hidden = true;
      return;
    }
    const meta = state.indivMeta || {};
    const set = (id, v) => {
      const el = $(id);
      if (el) el.value = v || '';
    };
    set('#saveGrade', meta.grade);
    set('#saveSubject', meta.subject);
    set('#saveTopic', meta.topic);
    set('#saveTitle', meta.title || (state.lastLobby && state.lastLobby.title) || '');
    wrap.hidden = false;
    // Test qaysi bo'limdan (Mavzu/Matn/PDF/Kitobdan/Yillik reja/To'garak)
    // tuzilgani — o'qituvchi keyin "bu qayerdan olindi?" deb adashmasin.
    // "Mavzu"da AI o'z bilimidan yozadi (kitob matni ishlatilmaydi), qolgan
    // manbalarda haqiqiy kitob matnidan foydalaniladi.
    const SOURCE_LABELS = {
      topic: "Mavzu (AI o'z bilimidan tuzgan, kitob matni ishlatilmagan)",
      text: "Matn (qo'lda kiritilgan matndan)",
      pdf: 'PDF hujjatdan',
      book: 'Kitobdan',
      yillik: 'Yillik reja (kitobdan)',
      togarak: "To'garak (kitobdan)"
    };
    const srcInfo = $('#saveSourceInfo');
    if (srcInfo) {
      // Eski saqlangan testlarda (bu ustun qo'shilishidan oldin yozilgan)
      // `source` bo'sh bo'lishi mumkin — shu holda mavjud maydonlardan
      // (kitob nomi bor-yo'qligidan) taxminiy manba chiqaramiz, "Manba"
      // umuman ko'rinmay qolmasin.
      let src = meta.source;
      if (!src) src = meta.bookTitle ? 'book' : meta.topic ? 'topic' : '';
      let label = SOURCE_LABELS[src] || '';
      if (label && ['book', 'yillik', 'togarak'].indexOf(src) >= 0 && meta.bookTitle) {
        label +=
          ': ' + meta.bookTitle + (meta.pageFrom ? ' (' + meta.pageFrom + (meta.pageTo ? '–' + (meta.pageTo - 1) : '') + '-bet)' : '');
      }
      srcInfo.textContent = label ? 'Manba: ' + label : '';
    }

    const slug = m.savedSlug || meta.slug || null;
    if (slug) showSavedLink(slug, 'Bu test allaqachon saqlangan.');
    else {
      $('#indivSaveStatus').textContent = '';
      $('#saveIndivBtn').hidden = false;
      $('#saveIndivBtn').disabled = false;
      $('#copyIndivLinkBtn').hidden = true;
      // Kitobdan/Yillik reja/To'garak'dan tuzilgan individual test (guruh
      // bilim jangi ham shu asosda) — o'qituvchi tugma bosishini kutmasdan
      // avtomat saqlanadi.
      if (['book', 'yillik', 'togarak'].indexOf(meta.source) >= 0) saveIndividual(true);
    }
  }

  let savedLink = '';

  function showSavedLink(slug, note) {
    savedLink = location.origin + '/t/' + slug;
    const st = $('#indivSaveStatus');
    if (st)
      st.innerHTML =
        (note ? esc(note) + ' ' : '') +
        'Havola: <a href="' + esc(savedLink) + '" target="_blank" rel="noopener">' + esc(savedLink) + '</a>';
    const btn = $('#saveIndivBtn');
    if (btn) btn.hidden = true;
    const copy = $('#copyIndivLinkBtn');
    if (copy) copy.hidden = false;
    if (state.indivMeta) state.indivMeta.slug = slug;
    // Endi shu xona SAQLANGAN testga bog'landi — keyingi savol
    // o'chirish/AI'dan qo'shishdan so'ng "💾 O'zgarishlarni saqlash"
    // tugmasi ko'rinishi kerak.
    setSavedSlug(slug);
  }

  // `auto` = true bo'lsa — Kitobdan/Yillik reja/To'garak'dan yaratilgan
  // individual test (yoki shu asosdagi guruh bilim jangi) uchun tugma
  // bosilmasdan avtomat chaqiriladi. Serverning /api/quizzes/save yo'li
  // xona allaqachon saqlangan bo'lsa (`room.savedSlug`) qayta yozmasdan
  // o'shani qaytaradi — shuning uchun bu funksiya bir necha marta xavfsiz
  // chaqirilishi mumkin.
  async function saveIndividual(auto) {
    const btn = $('#saveIndivBtn');
    const st = $('#indivSaveStatus');
    if (!state.session || !state.code) return;
    const meta = state.indivMeta || {};
    if (btn) btn.disabled = true;
    if (st) st.textContent = auto ? '⚡ Avtomat saqlanmoqda...' : 'Saqlanmoqda...';
    try {
      const r = await fetch('/api/quizzes/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: state.session.token,
          code: state.code, // bank serverdagi xonadan olinadi
          mode: 'individual',
          title: ($('#saveTitle').value || '').trim() || meta.title || 'Individual test',
          grade: ($('#saveGrade').value || '').trim(),
          subject: ($('#saveSubject').value || '').trim(),
          topic: ($('#saveTopic').value || '').trim(),
          bookTitle: meta.bookTitle || '',
          bookFile: meta.bookFile || meta.bookTitle || '',
          pageFrom: meta.pageFrom || null,
          pageTo: meta.pageTo || null,
          source: meta.source || null
        })
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'fail');
      if (QZ.invalidateSavedMap) QZ.invalidateSavedMap();
      showSavedLink(d.slug, auto ? '⚡ Avtomat saqlandi.' : 'Saqlandi.');
      if (!auto) {
        try {
          await navigator.clipboard.writeText(savedLink);
          st.innerHTML += ' (nusxalandi)';
        } catch (e) {}
      }
    } catch (e) {
      if (btn) btn.disabled = false;
      if (st) st.textContent = 'Saqlab bo‘lmadi. Birozdan keyin qayta urinib ko‘ring.';
    }
  }

  function renderAvatarGrid() {
    // Ro'yxat `avatar/` papkasidagi rasmlardan yoki ichki SVG'lardan keladi.
    const list = window.avatarList ? window.avatarList() : QZ.avatars;
    $('#avatarGrid').innerHTML = list
      .map(
        (a) =>
          '<button type="button" class="av-pick' +
          (state.you && state.you.avatar === a.id ? ' is-on' : '') +
          '" data-av="' + a.id + '" aria-label="' + esc(a.label) + '" title="' + esc(a.label) + '">' +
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
  function renderHostPlayBtn() {
    const btn = $('#hostJoinPlayBtn');
    const editBtn = $('#hostEditPlayBtn');
    if (!btn) return;
    const on = !!state.hostPlaying;
    btn.textContent = on ? '✓ O‘yindaman (chiqish)' : '🎮 O‘zim ham o‘ynayman';
    btn.classList.toggle('btn-primary', on);
    btn.classList.toggle('btn-ghost', !on);
    if (editBtn) editBtn.hidden = !on;
  }

  function onPaused() {
    isPaused = true;
    stopTicker();
    // Pauza — musiqa ham to'xtaydi (host ekranida). Savol o'qilayotgan bo'lsa
    // uni ham to'xtatamiz, aks holda pauzada ovoz gapirib turardi.
    if (QZ.music) QZ.music.pause();
    if (QZ.tts) QZ.tts.stop();
    [$('#hPauseBtn'), $('#pHostPauseBtn')].forEach((btn) => {
      if (btn) {
        btn.textContent = '▶ Davom ettirish';
        btn.classList.add('is-active');
      }
    });
  }
  function onResumed(m) {
    isPaused = false;
    g.endsAt = m.endsAt;
    startTicker();
    if (QZ.music) QZ.music.resume();
    [$('#hPauseBtn'), $('#pHostPauseBtn')].forEach((btn) => {
      if (btn) {
        btn.textContent = '⏸ Pauza';
        btn.classList.remove('is-active');
      }
    });
  }

  /* =============================================================== QUESTION */
  // Guruhli jang: nechta guruh bo'lsa shuncha "yonadigan" ustun (balandligi
  // ball bo'yicha) — hostda progress yonida, o'quvchida savol ustida. Har
  // ustunda a'zolarning shu savoldagi natijasi (yashil=to'g'ri, qizil=xato)
  // ko'rinadi — javob MATNI emas, faqat natija (ko'chirishga qarshi).
  function renderTeamCols(teams) {
    const hostWrap = $('#hTeamCols');
    const hostTitle = $('#hMiniBoardTitle');
    const hostBoard = $('#hMiniBoard');
    const playerWrap = $('#pTeamCols');
    const has = Array.isArray(teams) && teams.length > 0;
    if (hostWrap) hostWrap.hidden = !has;
    if (hostTitle) hostTitle.hidden = has;
    if (hostBoard) hostBoard.hidden = has;
    if (playerWrap) playerWrap.hidden = !has;
    // Guruh jangida hostning katta ekrani (proyektor/65" doska) ustunlarga
    // ko'proq joy bersin — reyting paneli kengroq bo'ladi.
    const splitWrap = hostWrap && hostWrap.closest('.game-wrap-split');
    if (splitWrap) splitWrap.classList.toggle('team-mode', has);
    if (!has) return;
    // Guruhlar soni teng bo'lmasligi mumkin (masalan 4 va 5 kishi) — shuning
    // uchun ustun balandligi va asosiy raqam YIG'INDI emas, O'RTACHA ball
    // (server allaqachon hisoblab yuboradi: tm.avg) bo'yicha — son ko'pligi
    // g'alaba keltirmasin. Jami ball kichikroq, ikkinchi darajali sifatida.
    const avgOf = (tm) => (Number.isFinite(tm.avg) ? tm.avg : tm.score || 0);
    const max = Math.max(1, ...teams.map(avgOf));
    const anyScoreForPlayer = teams.some((tm) => avgOf(tm) > 0);
    // O'quvchi ekrani: joy tor — faqat avatar rangli halqa (kim to'g'ri/xato),
    // yetakchi guruh ustida esa kichik 👑 — server allaqachon hisoblagan
    // `tm.rank`dan foydalanamiz, qo'shimcha so'rov/hisoblash yo'q, shuning
    // uchun sahifa og'irlashmaydi/qotmaydi.
    const playerHtml = teams
      .map((tm) => {
        const pct = Math.max(6, Math.round((avgOf(tm) / max) * 100));
        const isLeader = anyScoreForPlayer && tm.rank === 1;
        const members = (tm.members || [])
          .map(
            (mm) =>
              '<span class="team-mem' + (mm.answered ? (mm.correct ? ' is-good' : ' is-bad') : '') + '" title="' +
              esc(mm.nick) + '">' + window.avatarBadge(mm.avatar, 20) + '</span>'
          )
          .join('');
        return (
          '<div class="team-col' + (isLeader ? ' is-leader' : '') + '" style="--tc:' + esc(tm.color) + '">' +
          (isLeader ? '<span class="team-crown" aria-hidden="true">👑</span>' : '') +
          '<div class="team-col-bar-wrap"><div class="team-col-bar" style="height:' + pct + '%"></div></div>' +
          '<b class="team-col-score">' + avgOf(tm) + '</b>' +
          '<span class="team-col-name">' + esc(tm.name) + '</span>' +
          '<div class="team-col-mems">' + members + '</div>' +
          '</div>'
        );
      })
      .join('');
    // Host (katta, proyektor) ekrani: har a'zoning ismi + shu savolda necha
    // ball QO'SHGANI (yoki xato bo'lsa +0) aniq yozib chiqiladi — kim guruhni
    // orqaga tortayotgani darhol ko'rinsin.
    const anyScore = teams.some((tm) => avgOf(tm) > 0);
    const hostHtml = teams
      .map((tm) => {
        const pct = Math.max(6, Math.round((avgOf(tm) / max) * 100));
        const isLeader = anyScore && tm.rank === 1;
        const members = (tm.members || [])
          .slice()
          .sort((a, b) => (b.gain || 0) - (a.gain || 0))
          .map(
            (mm) =>
              '<li class="team-mem-row' + (mm.answered ? (mm.correct ? ' is-good' : ' is-bad') : '') + '">' +
              window.avatarBadge(mm.avatar, 26) + '<span class="team-mem-name">' + esc(mm.nick) + '</span>' +
              '<b class="team-mem-gain">' + (mm.answered ? '+' + (mm.gain || 0) : '···') + '</b></li>'
          )
          .join('');
        return (
          '<div class="team-col team-col-lg' + (isLeader ? ' is-leader' : '') + '" style="--tc:' + esc(tm.color) + '">' +
          (isLeader ? '<span class="team-crown" aria-hidden="true">👑</span>' : '') +
          '<div class="team-col-bar-wrap"><div class="team-col-bar" style="height:' + pct + '%"></div></div>' +
          '<span class="team-col-name">' + esc(tm.name) + '</span>' +
          '<b class="team-col-score">' + avgOf(tm) + '</b>' +
          '<span class="team-col-total">jami: ' + (tm.score || 0) + '</span>' +
          '<ul class="team-mem-list">' + members + '</ul>' +
          '</div>'
        );
      })
      .join('');
    if (hostWrap) hostWrap.innerHTML = hostHtml;
    if (playerWrap) playerWrap.innerHTML = playerHtml;
  }

  function onQuestion(m) {
    renderTeamCols(m.teams);
    // Ismi hali yo'q o'quvchi (o'yin paytida kirgan) — savol ekrani ism/avatar
    // ekranini bosib ketmasin. Server ham `profile` kelmaguncha savol yubormaydi;
    // bu qo'shimcha himoya.
    if (state.role === 'player' && (!state.you || !state.you.nick)) return;
    state.clockOffset = m.serverNow - Date.now();
    state.lastQuestion = m;
    state.lastReveal = null;
    state.answered = false;
    lastAnsweredN = 0;
    stopConfetti();
    stopAutoNext();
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
    g.sentText = null;
    g.isHost = state.role === 'host' && !state.hostPlaying;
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
      $('#hCodePill').innerHTML = '<span class="code-lbl">' + esc(t('inRoom')) + '</span> <b>' + esc(state.code || '') + '</b>';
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
      const pHostBar = $('#pHostBar');
      const isHostPlay = state.role === 'host' && !!state.hostPlaying;
      if (pHostBar) {
        pHostBar.hidden = !isHostPlay;
        pHostBar.style.display = isHostPlay ? 'flex' : 'none';
        if (isHostPlay) {
          const skipB = $('#pHostSkipBtn');
          const nextB = $('#pHostNextBtn');
          const ansEl = $('#pHostAnswered');
          if (skipB) skipB.hidden = false;
          if (nextB) nextB.hidden = true;
          if (ansEl) ansEl.textContent = '0 / 0';
        }
      }
      if (m.rank) {
        if (!state.you) state.you = {};
        state.you.rank = m.rank;
        if (m.players) state.you.players = m.players;
      }
      renderPlayerRankPill();
      $('#pQCounter').textContent = t('qOf') + ' ' + (m.index + 1) + ' / ' + m.total +
        (m.variant ? ' · ' + m.variant + ' variant' : '');
      const pCode = $('#pCodePill');
      if (pCode) pCode.innerHTML = '<span class="code-lbl">' + esc(t('inRoom')) + '</span> <b>' + esc(state.code || '') + '</b>';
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
      $('#pSubmit').textContent = t('submit');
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
        return (
          '<h4 class="mini-title">' + esc(t('typedLiveTitle')) + '</h4>' +
          '<ol class="typed-live" data-typed><li class="empty-note">' + esc(t('hostViewNote')) + '</li></ol>'
        );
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
        return (
          '<p class="stage-hint">' + esc(t('oneWordHint')) + '</p>' +
          '<div class="type-play"><input type="text" data-type-in placeholder="' + esc(t('yourAnswerPh')) + '" autocomplete="off" spellcheck="false" maxlength="60" /></div>'
        );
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
        // Javob bitta so'z: bo'shliq kiritilmaydi.
        const clean = () => {
          const one = inp.value.replace(/\s+/g, '');
          if (one !== inp.value) inp.value = one;
          return one;
        };
        inp.addEventListener('input', () => {
          const v = clean();
          g.draft = { text: v };
          // yuborilgandan keyin ham tuzatish mumkin — matn o'zgarsa tugma yonadi
          submit.disabled = !v || v === g.sentText;
        });
        inp.addEventListener('keydown', (e) => {
          if (e.key === ' ') e.preventDefault();
          if (e.key === 'Enter') {
            const v = clean();
            if (v && v !== g.sentText) submitDraft();
          }
        });
        setTimeout(() => inp.focus(), 120);
        break;
      }

      case 'match': {
        const wrap = stage.querySelector('[data-match]');
        // Bir marta tanlangan variant boshqa qatorlarda tanlanmaydi —
        // o'sha variant qolgan selectlarda o'chirib qo'yiladi.
        const sync = () => {
          const selects = $$('select', wrap);
          const used = selects.map((s) => s.value).filter(Boolean);
          selects.forEach((s) => {
            $$('option', s).forEach((o) => {
              if (!o.value) return;
              o.disabled = o.value !== s.value && used.indexOf(o.value) >= 0;
            });
          });
          const map = {};
          selects.forEach((s) => {
            if (s.value) map[s.dataset.left] = s.value;
          });
          g.draft = { map: map };
          submit.disabled = Object.keys(map).length === 0;
        };
        wrap.addEventListener('change', () => {
          if (state.answered) return;
          sync();
        });
        sync();
        break;
      }
    }
  }

  function submitDraft() {
    if (!g.draft) return;
    if (state.answered && !canRetry()) return;
    lockAnswer(g.draft);
  }

  // Yozma javob (type): vaqt tugagunicha tuzatib qayta yuborish mumkin.
  function canRetry() {
    return !!(g.q && g.q.type === 'type');
  }

  function lockAnswer(payload) {
    const retry = canRetry();
    if (state.answered && !retry) return;
    state.answered = true;
    g.frozen = QT.liveScore(g.points, QZ.now() - g.startAt, g.limitMs);
    QZ.send({ t: 'answer', a: payload });
    const submit = $('#pSubmit');
    const s = $('#pStatus');
    if (retry) {
      g.sentText = payload && payload.text ? String(payload.text) : '';
      submit.hidden = false;
      submit.disabled = true;
      submit.textContent = t('resendAnswer');
      s.className = 'play-status is-sent';
      s.textContent =
        t('answerSent') + ': «' + g.sentText + '» · ' + g.frozen + ' ' + t('lockedAt') + ' — ' + t('canFixHint');
      return;
    }
    submit.disabled = true;
    submit.hidden = true;
    $('#pStage').classList.add('is-locked');
    s.className = 'play-status is-locked';
    s.textContent = t('youAnswered') + ' · ' + g.frozen + ' ' + t('lockedAt');
  }

  function onAnsOk(m) {
    if (typeof m.frozen === 'number') g.frozen = m.frozen;
  }

  let lastAnsweredN = 0;
  function onAnsweredCount(m) {
    if (state.role !== 'host') return;
    const txt = m.n + ' / ' + m.total + ' ' + t('answered');
    const hEl = $('#hAnswered');
    if (hEl) hEl.textContent = txt;
    const pEl = $('#pHostAnswered');
    if (pEl) pEl.textContent = txt;
    if (window.SFX && m.n > lastAnsweredN) SFX.select();
    lastAnsweredN = m.n;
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
    renderTeamCols(m.teams);
    if (state.role === 'host' && !state.hostPlaying) {
      revealHost(m);
    } else {
      revealPlayer(m);
      if (state.role === 'host' && state.hostPlaying) {
        const skipB = $('#pHostSkipBtn');
        const nextB = $('#pHostNextBtn');
        if (skipB) skipB.hidden = true;
        if (nextB) {
          nextB.hidden = false;
          nextB.textContent = m.isLast ? t('showResults') : t('nextQ');
        }
        startAutoNext(m);
      }
    }
  }

  function drain() {
    const pre = state.role === 'host' && !state.hostPlaying ? 'h' : 'p';
    const ring = $('#' + pre + 'Ring');
    const num = $('#' + pre + 'Timer');
    if (num) num.textContent = '0';
    if (ring) {
      ring.style.strokeDashoffset = RING_LEN;
      ring.classList.remove('is-low');
    }
    const live = $('#' + pre + 'Live');
    if (live && state.role === 'host' && !state.hostPlaying) live.textContent = '0';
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
    if (window.SFX) SFX.correct();
    // Individual rejimda 1-8-slot (tugma) uchun server ATAYLAB `answer: null`
    // yuboradi (ko'chirishga qarshi — proyektorda hammaga ko'rinadigan hostda
    // to'g'ri javob ko'rsatilmaydi). Bunday holda faqat progress/mini-reyting
    // ko'rsatiladi, javob bilan bog'liq bo'laklar butunlay o'tkazib yuboriladi.
    if (!a) {
      $$('#hStage .host-ans').forEach((el) => {
        el.classList.remove('is-correct', 'is-wrong');
        const tl = el.querySelector('.tally');
        if (tl) tl.hidden = true;
      });
      $('#hCorrect').innerHTML = '';
      $('#hExplain').textContent = '';
      $('#hExplain').hidden = true;
      $('#hMiniBoard').innerHTML = miniBoard(m.top);
      const detWrap = $('#hPlayerDetailsWrap');
      if (detWrap) detWrap.hidden = true;
      $('#hNextBtn').textContent = m.isLast ? t('showResults') : t('nextQ');
      startAutoNext(m);
      $('#hRevealBox').hidden = false;
      $('#hSkipBtn').hidden = true;
      return;
    }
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
      if (m.playerDetails) {
        const titleEl = detWrap.querySelector('.mini-title');
        if (titleEl) {
          titleEl.textContent = q && q.type === 'type' ? (t('typedRevealTitle') || 'Kim nima deb javob berdi') : (t('playerDetailsTitle') || 'Kim qaysi savolga javob berdi');
        }
        $('#hPlayerDetails').innerHTML = playerDetailsHtml(m.playerDetails);
      }
    }

    $('#hNextBtn').textContent = m.isLast ? t('showResults') : t('nextQ');
    startAutoNext(m);
    $('#hRevealBox').hidden = false;
    $('#hSkipBtn').hidden = true;
  }

  /* Host hech narsa bosmaydi: keyingi savol (yoki natijalar) o'zi ochiladi.
     Tugma faqat tezlatgich sifatida qoladi — unda qolgan sekundlar ko'rinadi. */
  let autoTimer = null;
  function stopAutoNext() {
    if (autoTimer) clearInterval(autoTimer);
    autoTimer = null;
  }
  function startAutoNext(m) {
    stopAutoNext();
    const btns = [$('#hNextBtn'), $('#pHostNextBtn')].filter(Boolean);
    const base = m.isLast ? t('showResults') : t('nextQ');
    if (!btns.length) return;
    if (!m.autoNextMs) {
      btns.forEach((b) => { b.textContent = base; });
      return;
    }
    const until = Date.now() + m.autoNextMs;
    const paint = () => {
      const left = Math.ceil((until - Date.now()) / 1000);
      if (left <= 0) {
        btns.forEach((b) => { b.textContent = base; });
        stopAutoNext();
        return;
      }
      btns.forEach((b) => { b.textContent = base + ' (' + left + ')'; });
    };
    paint();
    autoTimer = setInterval(paint, 250);
  }

  /* Yozma javob — host kim javob berganini ko'rib turadi (ko'chirishga qarshi matn yashirilgan) */
  function onTyped(m) {
    if (state.role !== 'host') return;
    const ol = $('#hStage [data-typed]');
    if (!ol) return;
    if (!m.list || !m.list.length) {
      ol.innerHTML = '<li class="empty-note">' + esc(t('hostViewNote')) + '</li>';
      return;
    }
    ol.innerHTML = m.list
      .map(
        (p) => {
          const has = !!(p.typed || (p.text && p.text !== ''));
          return (
            '<li class="' + (has ? 'is-typed' : 'is-empty') + '">' +
            window.avatarBadge(p.avatar, 26) +
            '<span class="pd-nick">' + esc(p.nick) + '</span>' +
            (has
              ? '<span class="pd-ans is-submitted">' + esc(t('typedSent') || 'Javob berildi ✓') + '</span>'
              : '<span class="pd-ans is-muted">' + esc(t('notTypedYet')) + '</span>') +
            '</li>'
          );
        }
      )
      .join('');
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
          (p.answerText
            ? '<span class="pd-ans">' + esc(p.answerText) + '</span>'
            : p.questionType === 'type'
              ? '<span class="pd-ans is-muted">' + esc(t('notTypedYet')) + '</span>'
              : '') +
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

    if (me.rank) {
      if (!state.you) state.you = {};
      state.you.rank = me.rank;
      if (me.players) state.you.players = me.players;
    }
    renderPlayerRankPill();

    const myRank = me.rank || (state.you && state.you.rank) || 1;
    const totalPlayers = me.players || (state.you && state.you.players) || 1;
    const rankBadge = formatRankBadge(myRank);
    const gainText = me.gain ? ' <span class="prh-gain">+' + me.gain + '</span>' : '';

    $('#pRevealHead').innerHTML =
      '<div class="player-rank-hero rank-' + Math.min(4, myRank) + '">' +
        '<div class="prh-badge">' + rankBadge + '</div>' +
        '<div class="prh-sub">' + totalPlayers + ' ' + esc(t('playersJoined') || 'o‘quvchidan') + '</div>' +
        '<div class="prh-score">' + (me.score || 0) + ' ' + esc(t('points')) + gainText + '</div>' +
        (me.streak >= 2 ? '<div class="prh-streak">🔥 ' + me.streak + ' ' + esc(t('streak')) + '</div>' : '') +
      '</div>';
    $('#pMiniBoard').innerHTML = miniBoard(m.top);
    $('#pRevealBox').hidden = false;
    setTimeout(() => {
      try {
        $('#pRevealBox').scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (e) {}
    }, 140);
  }

  function formatRankBadge(rank) {
    if (rank === 1) return '🥇 1-o‘rin';
    if (rank === 2) return '🥈 2-o‘rin';
    if (rank === 3) return '🥉 3-o‘rin';
    return '🏅 ' + rank + '-o‘rin';
  }

  function renderPlayerRankPill() {
    const el = $('#pRankPill');
    if (!el) return;
    if (state.role !== 'player' || !state.you || !state.you.rank) {
      el.hidden = true;
      return;
    }
    const rank = state.you.rank;
    el.hidden = false;
    el.className = 'pill pill-rank rank-' + Math.min(4, rank);
    const totalP = state.you.players ? ' <small class="rank-total">/' + state.you.players + '</small>' : '';
    el.innerHTML = formatRankBadge(rank) + totalP;
  }

  function miniBoard(top) {
    if (!top || !top.length) return '<li class="empty-note">—</li>';
    return top
      .map(
        (p) => {
          const isYou = state.you && p.pid === state.you.pid;
          return (
            '<li' + (isYou ? ' class="is-you"' : '') + '>' +
            '<span class="rank-num">' + p.rank + '</span>' +
            window.avatarBadge(p.avatar, 30) +
            '<span class="rank-nick">' + esc(p.nick) + (isYou ? ' <span class="you-badge">Siz</span>' : '') + '</span>' +
            (p.gain ? '<span class="rank-gain">+' + p.gain + '</span>' : '') +
            '<b>' + p.score + '</b></li>'
          );
        }
      )
      .join('');
  }

  /* ================================================================= FINAL */
  async function onFinal(m) {
    stopTicker();
    stopAutoNext();
    state.lastFinal = m;
    renderFinal(m);
    renderTeamCols(m.teams);
    QZ.show('final');
    startConfetti();
    // Sovg'a videosi FAQAT hostda ko'rsatiladi (o'quvchilarda umuman
    // chiqmaydi) — 1-o'rin ISMI ovozda aytib bo'lingandan KEYIN chiqadi.
    // Musiqa TTS boshida pasaygan (duckStart) — video davomida ham, undan
    // keyin ham (yoki umuman video bo'lmasa ham) natijalar ekranida
    // OXIRIGACHA shu PASAYGAN (past) holda qoladi, baland ovozga
    // qaytarilmaydi — 30 soniyadan keyin o'zi yumshoq o'chadi.
    if (state.role === 'host') {
      // TTS ba'zan (brauzer ovoz ro'yxati yuklanmasa) hech qachon
      // tugamasligi mumkin — video shu sabab abadiy kutib qolmasin
      // deb, eng ko'pi bilan 30 soniya kutiladi (5 gapgacha, sekin
      // tarmoqda ham to'liq eshitilishi uchun 20 soniyadan ko'tarildi).
      await Promise.race([announceWinners(m.ranking, m.teams), new Promise((r) => setTimeout(r, 30000))]);
      renderGiftVideo(m.giftVideo, restoreMusicAfterGift);
    }
  }

  // Video tugagach (yoki umuman ko'rsatilmasa/xato bersa) musiqa OLDINGI
  // baland ovoziga QAYTARILMAYDI — natijalar ekranida oxirigacha PASAYGAN
  // (past) holda qoladi, so'ng o'zi (30 soniyadan keyin) yumshoq o'chadi.
  const FINAL_MUSIC_MS = 30000;
  function restoreMusicAfterGift() {
    if (QZ.music) QZ.music.stopAfter(FINAL_MUSIC_MS);
  }

  // Natijalarni ovoz chiqarib e'lon qilish: birinchi -> ikkinchi -> uchinchi.
  // Foydalanuvchi talabi:
  // 1) Guruhli jang: "o'rtacha" so'zi aytilmaydi va yozilmaydi — "G'olib" va ball aytiladi.
  // 2) Donalik (yakka tartib): 1-o'rindan boshlab (1 -> 2 -> 3), ism birinchi aytiladi,
  //    keyin o'rin raqami va balli, 1-o'ringa sovg'a tabrigi aytiladi.
  // Musiqa e'lon boshida pasayadi — TTS tugagach ham PASAYGAN holda qoladi,
  // chunki keyin sovg'a videosi o'z ovozi bilan chiqadi.
  async function announceWinners(ranking, teams) {
    if (QZ.music) QZ.music.duckStart();
    // Guruhli jang: guruhlar natijasi ("o'rtacha" so'zisiz)
    if (QZ.tts && Array.isArray(teams) && teams.length) {
      const topTeams = teams.slice(0, 3);
      const lines = ["Diqqat! O'yin tugadi. Guruhlar natijasini e'lon qilamiz."];
      const place = ["G‘olib guruh", 'ikkinchi o‘rin', 'uchinchi o‘rin'];
      for (let i = 0; i < topTeams.length; i++) {
        const tm = topTeams[i];
        const voiceName = teamNameForVoice(tm);
        const scoreVal = Number.isFinite(tm.avg) ? tm.avg : tm.score;
        if (i === 0) {
          lines.push(voiceName + ' — G‘olib guruh! ' + scoreVal + ' ball! Tabriklaymiz, sizlar mutlaq g‘olibsiz!');
        } else {
          lines.push(voiceName + ', ' + place[i] + '! ' + scoreVal + ' ball!');
        }
      }
      try {
        await QZ.tts.sayLines(lines);
      } catch (e) {}
      return;
    }
    if (QZ.tts && Array.isArray(ranking) && ranking.length) {
      const top = ranking.slice(0, 3);
      const lines = ["Diqqat! O'yin tugadi. Natijalarni e'lon qilamiz."];
      // 1-o'rin -> 2-o'rin -> 3-o'rin tartibida: raqamsiz, to'liq o'zbekcha so'z bilan
      const placeWords = ['birinchi o‘rin', 'ikkinchi o‘rin', 'uchinchi o‘rin'];
      for (let i = 0; i < top.length; i++) {
        const p = top[i];
        if (i === 0) {
          lines.push(p.nick + ', birinchi o‘rin! ' + p.score + ' ball! Tabriklaymiz, siz mutlaq g‘olibsiz!');
        } else {
          lines.push(p.nick + ', ' + (placeWords[i] || ((i + 1) + '-o‘rin')) + '! ' + p.score + ' ball!');
        }
      }
      try {
        await QZ.tts.sayLines(lines);
      } catch (e) {}
    }
    // MUHIM: musiqa bu yerda balandlashtirilmaydi — u pasaygan holda
    // qoladi, chunki darhol keyin sovg'a videosi o'z ovozi bilan
    // ko'rsatiladi. Musiqa faqat video tugagach balandlashadi
    // (restoreMusicAfterGift, qarang onFinal).
  }

  /* Oxirgi savolning javobi YAKUNIY natija ekranida ko'rsatiladi: shu savol
     uchun alohida "javob" ekrani ochilmaydi. `last` faqat o'yin ayni shu
     paytda tugaganda keladi — qayta ulanishda (rejoin/resync) bo'lmaydi,
     shunda blok yashiriladi. */
  function renderFinalLast(last) {
    const box = $('#finalLast');
    if (!box) return;
    const q = state.lastQuestion ? state.lastQuestion.q : null;
    if (!last || !last.scored || !last.answer || !q) {
      box.hidden = true;
      return;
    }
    $('#finalLastAns').innerHTML =
      '<span class="lbl">' + esc(t('correctIs')) + '</span> <b>' + correctHtml(q, last.answer) + '</b>';
    const ex = $('#finalLastExplain');
    ex.textContent = last.answer.explain || '';
    ex.hidden = !last.answer.explain;

    // O'quvchiga shu savolda nima olganini ham aytamiz (host ekranida kerak emas).
    const st = $('#finalLastStatus');
    const me = last.me;
    if (state.role === 'player' && me) {
      st.hidden = false;
      if (!me.answered) {
        st.className = 'play-status is-late';
        st.textContent = t('lateMsg');
      } else if (me.correct) {
        st.className = 'play-status is-good';
        st.textContent = t('correctMsg') + ' +' + me.gain + ' ' + t('points');
      } else if (me.gain > 0) {
        st.className = 'play-status is-part';
        st.textContent = t('partialMsg') + ' +' + me.gain + ' ' + t('points');
      } else {
        st.className = 'play-status is-bad';
        st.textContent = t('wrongMsg');
      }
    } else {
      st.hidden = true;
      st.textContent = '';
    }

    // Host: oxirgi savolda kim nima javob berganini shu yerda ko'radi
    // (avval bu reveal ekranida chiqardi).
    const dw = $('#finalLastDetailsWrap');
    if (dw) {
      const show = state.role === 'host' && !!last.playerDetails;
      dw.hidden = !show;
      if (show) $('#finalLastDetails').innerHTML = playerDetailsHtml(last.playerDetails);
    }
    box.hidden = false;
  }

  // G'olibga sovg'a videosi: har `renderFinal` chaqirilganda (yangi o'yin
  // tugaganda) `m.giftVideo` bo'lsa ekranga TO'LIQ chiqadi (host va
  // o'quvchilarda bir xil). Video tugagach yoki ✕ bosilsa avtomatik
  // yopiladi. Yuklanmasa/xato bersa (sekin internet, brauzer bloklasa)
  // shunchaki ko'rinmay qoladi — natijalar ekrani bunga bog'liq emas,
  // hech qachon "qotib qolmaydi".
  // `onDone` — video tugagach (yoki umuman ko'rsatilmasa/xato bersa,
  // yoki ✕ bosilsa) chaqiriladi — hostda shu orqali musiqa qayta
  // balandlashtiriladi (qarang onFinal/restoreMusicAfterGift).
  let giftDoneCb = null;
  function closeGiftOverlay() {
    const wrap = $('#giftOverlay');
    const v = $('#finalGiftVideo');
    if (wrap) wrap.hidden = true;
    if (v) {
      try {
        v.pause();
      } catch (e) {}
    }
    const cb = giftDoneCb;
    giftDoneCb = null;
    if (cb) cb();
  }
  function renderGiftVideo(url, onDone) {
    const wrap = $('#giftOverlay');
    const v = $('#finalGiftVideo');
    giftDoneCb = onDone || null;
    if (!wrap || !v) {
      if (onDone) onDone();
      return;
    }
    if (!url) {
      closeGiftOverlay();
      return;
    }
    v.onerror = closeGiftOverlay;
    v.onended = closeGiftOverlay;
    if (v.dataset.src !== url) {
      v.dataset.src = url;
      v.src = url;
    }
    wrap.hidden = false;
    // Video o'z ovozi bilan ko'rinsin (musiqa shu payt pasaygan holda
    // qoladi) — ba'zi brauzerlar avtomatik ovozli video ijrosini
    // bloklashi mumkin, shunda ovozsiz (muted) rejimga tushamiz, hech
    // bo'lmasa video ko'rinib tursin.
    v.muted = false;
    v.play().catch(() => {
      v.muted = true;
      v.play().catch(() => {});
    });
  }
  const giftCloseBtn = $('#giftCloseBtn');
  if (giftCloseBtn) giftCloseBtn.addEventListener('click', closeGiftOverlay);

  // Podium pedestalidagi katta raqam ("1", "2"...) yolg'iz o'zi nima
  // ekani noaniq bo'lishi mumkin — "1-o'rin"/"2-o'rin" deb yozib qo'yamiz.
  function ordinalPlace(rank) {
    const lg = QZ.lang ? QZ.lang() : 'uz';
    if (lg === 'ru') return rank + '-е ' + t('place');
    if (lg === 'en') {
      const suf = rank === 1 ? 'st' : rank === 2 ? 'nd' : rank === 3 ? 'rd' : 'th';
      return rank + suf + ' ' + t('place');
    }
    return rank + '-' + t('place');
  }

  function bsbGradeInfo(p) {
    if (!p || !p.bsbMax || p.bsbScore == null) return '';
    const g = p.bsbGrade || 2;
    const lbl = g === 5 ? "A'lo" : g === 4 ? 'Yaxshi' : g === 3 ? 'Qoniqarli' : 'Qoniqarsiz';
    const col = g === 5 ? '#22c55e' : g === 4 ? '#38bdf8' : g === 3 ? '#f59e0b' : '#ef4444';
    return ' · <span style="color:' + col + ';font-weight:700;">' + p.bsbScore + '/' + p.bsbMax + ' ball (' + g + ' baho — ' + lbl + ')</span>';
  }

  function renderFinal(m) {
    // Guruhli jang bo'lsa — podium va reyting O'YINCHI emas, GURUH bo'yicha
    // chiqadi (o'rtacha ball, qarang teamBoard). Guruhlar odatda 2-4 ta —
    // hammasi podiumga sig'adi, alohida "to'liq reyting" kerak emas.
    const teams = Array.isArray(m.teams) && m.teams.length ? m.teams : null;
    const r = teams || m.ranking || [];
    const order = [1, 0, 2];
    $('#podium').innerHTML = order
      .filter((i) => r[i])
      .map((i) => {
        const p = r[i];
        const scoreVal = teams ? (Number.isFinite(p.avg) ? p.avg : p.score) : p.score;
        const isMine = teams
          ? state.role === 'player' && state.you && state.you.team === p.id
          : state.you && p.pid === state.you.pid;
        const av = teams
          ? '<span class="pod-av pod-team-av" style="--tc:' + esc(p.color) + '"></span>'
          : '<span class="pod-av">' + window.avatarBadge(p.avatar, 58) + '</span>';
        // Guruhli jangda yutgan (1-o'rin) guruh boshiga toj kiyadi.
        const crown = teams && p.rank === 1 ? '<span class="pod-crown" aria-hidden="true">👑</span>' : '';
        return (
          '<div class="pod pod-' + p.rank + (isMine ? ' is-you' : '') + '"' +
          (teams ? ' style="--tc:' + esc(p.color) + '"' : '') + '>' +
          crown +
          av +
          '<b class="pod-nick">' + esc(teams ? p.name : p.nick) + '</b>' +
          '<span class="pod-score">' + scoreVal + ' ' + esc(t('points')) + (!teams ? bsbGradeInfo(p) : '') + '</span>' +
          '<div class="pod-block"><span>' + esc(ordinalPlace(p.rank)) + '</span></div></div>'
        );
      })
      .join('');

    // Guruhli jangda podium yonida har guruhning a'zolari — ismi va shu
    // o'yinda YEGGAN (jami to'plagan) balli — alohida ko'rsatiladi, guruh
    // ichida kim ko'proq/kamroq qo'shganini o'qituvchi va o'quvchilar bilsin.
    const rosterWrap = $('#finalTeamRosters');
    if (rosterWrap) {
      if (teams) {
        rosterWrap.hidden = false;
        rosterWrap.innerHTML = teams
          .map((tm, i) => {
            // Yutgan guruh (rank 1) a'zolari ismi oldida ham kichik toj —
            // qo'shimcha so'rovsiz, faqat CSS/emoji, sahifa og'irlashmaydi
            // (statik matn, hech qanday qo'shimcha hisoblash/so'rov yo'q).
            const isWinningTeam = tm.rank === 1;
            const members = (tm.members || [])
              .slice()
              .sort((a, b) => (b.score || 0) - (a.score || 0))
              .map(
                (mm) =>
                  '<li class="final-team-mem-row' +
                  (state.you && state.role === 'player' && mm.pid === state.you.pid ? ' is-you' : '') +
                  '">' +
                  window.avatarBadge(mm.avatar, 24) +
                  '<span class="final-team-mem-name">' + (isWinningTeam ? '👑 ' : '') + esc(mm.nick) + '</span>' +
                  '<b class="final-team-mem-score">' + (mm.score || 0) + '</b></li>'
              )
              .join('');
            // Podium O'RTADA (order:0) turishi uchun kartalar navbat bilan
            // chapga (manfiy order) va o'ngga (musbat order) taqsimlanadi:
            // 1-guruh chapga, 2-guruh o'ngga, 3-guruh yana chapga... 2 ta
            // guruhda aynan "ikki tomonga" chiqadi.
            const side = i % 2 === 0 ? -1 : 1;
            const depth = Math.floor(i / 2) + 1;
            const order = side * depth;
            return (
              '<div class="final-team-card' + (isWinningTeam ? ' is-winner' : '') + '" style="--tc:' + esc(tm.color) + ';order:' + order + '">' +
              '<h4>' + esc(tm.name) + '</h4>' +
              '<ul class="final-team-mem-list">' + members + '</ul>' +
              '</div>'
            );
          })
          .join('');
      } else {
        rosterWrap.hidden = true;
        rosterWrap.innerHTML = '';
      }
    }

    if (teams) {
      $('#rankList').innerHTML = '';
      $('#rankWrap').hidden = true;
    } else {
      // 1-2-3 podiumda, qolgan BARCHA o'yinchilar (4-o'rindan boshlab)
      // pastdagi "To'liq reyting" ro'yxatida.
      $('#rankList').innerHTML = r
        .slice(3)
        .map(
          (p) => {
            const isYou = state.you && p.pid === state.you.pid;
            return (
              '<li' + (isYou ? ' class="is-you"' : '') + '>' +
              '<span class="rank-num">' + p.rank + '</span>' +
              window.avatarBadge(p.avatar, 32) +
              '<span class="rank-nick">' + esc(p.nick) + (isYou ? ' <span class="you-badge">Siz</span>' : '') + '</span>' +
              '<b>' + p.score + ' ' + esc(t('points')) + bsbGradeInfo(p) + '</b></li>'
            );
          }
        )
        .join('');
      $('#rankWrap').hidden = r.length <= 3;
    }
    renderFinalLast(m.last);

    const me = (m.ranking || []).find((x) => state.you && x.pid === state.you.pid);
    const pCard = $('#playerFinalHero');
    if (pCard) {
      if (me && state.role === 'player') {
        pCard.hidden = false;
        pCard.className = 'player-final-hero rank-' + Math.min(4, me.rank);
        const icon = me.rank === 1 ? '🥇' : me.rank === 2 ? '🥈' : me.rank === 3 ? '🥉' : '🎖️';
        pCard.innerHTML =
          '<div class="pfh-icon">' + icon + '</div>' +
          '<div class="pfh-body">' +
            '<div class="pfh-title">Siz <b>' + me.rank + '-o‘rin</b>ni egalladingiz!</div>' +
            '<div class="pfh-sub">' + (m.ranking ? m.ranking.length : 1) + ' ta o‘quvchi orasida · ' + me.score + ' ' + esc(t('points')) + bsbGradeInfo(me) + '</div>' +
          '</div>';
      } else {
        pCard.hidden = true;
      }
    }

    let msg = t('thanks');
    if (teams) {
      if (r[0]) msg = '🏆 ' + r[0].name + ' — G‘olib! ' + (Number.isFinite(r[0].avg) ? r[0].avg : r[0].score) + ' ' + t('points');
    } else if (state.role === 'player' && state.you) {
      const me = r.find((x) => x.pid === state.you.pid);
      if (me) msg = t('youFinished') + ': ' + me.rank + ' ' + t('place') + ' · ' + me.score + ' ' + t('points');
    } else if (r[0]) {
      msg = '🏆 ' + r[0].nick + ' — ' + r[0].score + ' ' + t('points');
    }
    $('#finalMsg').textContent = msg;
    $('#finalTitlePill').textContent = m.title || '';
    const fCode = $('#finalCodePill');
    if (fCode) fCode.innerHTML = '<span class="code-lbl">' + esc(t('inRoom')) + '</span> <b>' + esc(state.code || '') + '</b>';
    $('#newGameBtn').hidden = state.role !== 'host';
    $('#newQuizBtn').hidden = state.role !== 'host';
    // Sessiyani tugatish — faqat hostda; sessiyadan chiqish — faqat o'quvchida.
    const endBtn = $('#endSessionBtn');
    if (endBtn) endBtn.hidden = state.role !== 'host';
    const leaveBtn = $('#pLeaveFinalBtn');
    if (leaveBtn) leaveBtn.hidden = state.role !== 'player';
    // O'quvchiga eslatma: xonadan chiqmasin, host keyingi testni shu kodda
    // boshlaydi (host ekranida bu eslatma keraksiz).
    const stay = $('#finalStayNote');
    if (stay) stay.hidden = state.role !== 'player';
    paintTtsBtn();
  }

  /* Host: sessiyani tugatadi. Server `closeRoom` orqali hamma o'yinchiga
     `closed` yuboradi — ular bosh sahifaga chiqariladi. */
  function endSession() {
    if (!window.confirm(t('endSessionAsk'))) return;
    stopConfetti();
    if (QZ.tts) QZ.tts.stop();
    if (QZ.music) {
      if (QZ.music.cancelStopAfter) QZ.music.cancelStopAfter();
      QZ.music.stop();
    }
    QZ.send({ t: 'host_close' });
    state.code = null;
    state.lastLobby = null;
    QZ.show('dash');
    QZ.toast(t('sessionEnded'), 'ok');
  }

  function paintTtsBtn() {
    const b = $('#ttsBtn');
    if (!b) return;
    b.hidden = state.role !== 'host' || !QZ.tts;
    if (b.hidden) return;
    b.textContent = QZ.tts.isMuted() ? t('soundOff') : t('soundOn');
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
    /* individual bank: maqul kelmagan savolni o'chirish (host, lobbi bosqichida) */
    const reviewListEl = $('#reviewList');
    if (reviewListEl) {
      reviewListEl.addEventListener('click', (e) => {
        const btn = e.target.closest('.review-del');
        if (!btn) return;
        const li = btn.closest('li[data-id]');
        if (!li) return;
        QZ.send({ t: 'host_remove_bank_q', qtype: li.dataset.type, qid: li.dataset.id });
      });
      // "✓" tugmasini bosib, AI xato belgilagan to'g'ri javobni tuzatish.
      reviewListEl.addEventListener('click', (e) => {
        const mark = e.target.closest('.rev-mark');
        if (!mark) return;
        const qtype = mark.dataset.qtype;
        const qid = mark.dataset.qid;
        const j = parseInt(mark.dataset.j, 10);
        if (qtype === 'buttons') {
          QZ.send({ t: 'host_edit_bank_q', qtype: qtype, qid: qid, correct: j });
        } else if (qtype === 'checkboxes') {
          const siblings = mark.closest('.rev-opts').querySelectorAll('.rev-mark');
          const set = [];
          siblings.forEach((s, i) => {
            const willBeOn = s === mark ? !mark.classList.contains('is-on') : s.classList.contains('is-on');
            if (willBeOn) set.push(i);
          });
          QZ.send({ t: 'host_edit_bank_q', qtype: qtype, qid: qid, correctSet: set });
        }
      });
      // Savol matnini yoki variant matnini o'zgartirib, boshqa joyga
      // o'tganda (blur) yuboriladi — AI'ning to'g'ri javobi rost bo'lsa
      // ham, savol/variant matni noaniq/xato yozilgan bo'lishi mumkin.
      reviewListEl.addEventListener(
        'change',
        (e) => {
          const qtextEl = e.target.closest('.rev-qtext');
          if (qtextEl) {
            QZ.send({ t: 'host_edit_bank_q', qtype: qtextEl.dataset.qtype, qid: qtextEl.dataset.qid, text: qtextEl.value });
            return;
          }
          const optEl = e.target.closest('.rev-opt-input');
          if (!optEl) return;
          const qtype = optEl.dataset.qtype;
          const qid = optEl.dataset.qid;
          if (qtype === 'type') {
            QZ.send({ t: 'host_edit_bank_q', qtype: qtype, qid: qid, answer: optEl.value });
          } else if (qtype === 'match') {
            const pairs = Array.prototype.map.call(optEl.closest('.rev-opts').querySelectorAll('.rev-pair-row'), (row) => ({
              left: row.querySelector('[data-side="left"]').value,
              right: row.querySelector('[data-side="right"]').value
            }));
            QZ.send({ t: 'host_edit_bank_q', qtype: qtype, qid: qid, pairs: pairs });
          } else {
            const options = Array.prototype.map.call(optEl.closest('.rev-opts').querySelectorAll('.rev-opt-input'), (el) => el.value);
            QZ.send({ t: 'host_edit_bank_q', qtype: qtype, qid: qid, options: options });
          }
        },
        true
      );
    }

    /* individual bank: AI'dan qo'shimcha savol so'rash (host, lobbi bosqichida) —
       savollar yetmasa bosiladi, yetarli bo'lsa bosilmaydi. Javob 'bank_updated'
       (renderReview qayta chizadi va tugmani tiklaydi) yoki 'err' orqali keladi. */
    const moreBankQBtn = $('#moreBankQBtn');
    if (moreBankQBtn) {
      moreBankQBtn.addEventListener('click', () => {
        moreBankQBtn.disabled = true;
        if (bankTopicExhausted) {
          sendBankMoreFromPrevTopic(moreBankQBtn);
        } else {
          moreBankQBtn.textContent = 'Qo‘shilmoqda...';
          QZ.send({ t: 'host_more_bank_q' });
        }
      });
    }

    // Hammasini AYNI shu manbadan BUTUNLAY qaytadan tuzish — hozirgi
    // savollarning barchasi almashtiriladi (qo'lda kiritgan tuzatishlar
    // ham yo'qoladi), shuning uchun bosishdan oldin tasdiq so'raladi.
    const regenBankQBtn = $('#regenBankQBtn');
    if (regenBankQBtn) {
      regenBankQBtn.addEventListener('click', () => {
        if (!confirm('Diqqat: barcha savollar AI tomonidan butunlay qaytadan tuziladi va hozirgi (jumladan qo‘lda tuzatilgan) savollar yo‘qoladi. Davom etasizmi?'))
          return;
        regenBankQBtn.disabled = true;
        if (moreBankQBtn) moreBankQBtn.disabled = true;
        regenBankQBtn.textContent = 'Qaytadan tuzilmoqda...';
        QZ.send({ t: 'host_regen_bank_q' });
      });
    }

    // Mavjud savollarni QAYTA TUZMASDAN nazorat qilish: xato javobni
    // tuzatadi, tuzatib bo'lmaydigan savolni olib tashlab, o'rniga
    // yangisi bilan to'ldiradi. To'g'ri savollarga tegmaydi — tasdiq
    // so'ralmaydi (regen'dan farqli, bu qaytarilmas ma'lumot yo'qotmaydi).
    const verifyBankQBtn = $('#verifyBankQBtn');
    if (verifyBankQBtn) {
      verifyBankQBtn.addEventListener('click', () => {
        verifyBankQBtn.disabled = true;
        if (moreBankQBtn) moreBankQBtn.disabled = true;
        if (regenBankQBtn) regenBankQBtn.disabled = true;
        verifyBankQBtn.textContent = 'Tekshirilmoqda...';
        QZ.send({ t: 'host_verify_bank_q' });
      });
    }

    // Test allaqachon saqlangan bo'lsa: savol o'chirilgan/AI'dan qo'shilgan
    // bo'lishi mumkin (faqat xonada, xotirada) — shu tugma bilan joriy
    // bank BAZADAGI yozuvga qayta yoziladi (havola o'zgarmaydi).
    const syncBankBtn = $('#syncBankBtn');
    if (syncBankBtn) {
      syncBankBtn.addEventListener('click', async () => {
        if (!state.session || !state.code) return;
        const st = $('#syncBankStatus');
        syncBankBtn.disabled = true;
        if (st) st.textContent = 'Saqlanmoqda...';
        try {
          const r = await fetch('/api/quizzes/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: state.session.token, code: state.code, mode: 'individual' })
          });
          const d = await r.json();
          if (!d.ok) throw new Error(d.error || 'fail');
          if (st) st.textContent = '✓ Saqlandi.';
          QZ.toast('O‘zgarishlar saqlandi.', 'ok');
        } catch (e) {
          if (st) st.textContent = '';
          QZ.toast('Saqlab bo‘lmadi. Qayta urinib ko‘ring.', 'bad');
        }
        syncBankBtn.disabled = false;
      });
    }

    /* profil */
    const avGrid = $('#avatarGrid');
    if (avGrid) {
      function showAvatar7xPreview(btn, avId, label) {
        let card = document.getElementById('av7xCard');
        if (!card) {
          card = document.createElement('div');
          card.id = 'av7xCard';
          card.className = 'av-hover-card';
          card.setAttribute('aria-hidden', 'true');
          document.body.appendChild(card);
        }

        const list = window.avatarList ? window.avatarList() : [];
        const found = list.find((x) => x.id === avId);
        const src = found && found.src ? found.src : 'avatar/' + encodeURIComponent(avId);
        const isImg = /\.(webp|png|jpe?g|avif|svg)$/i.test(avId);

        let contentHtml = '';
        if (isImg) {
          contentHtml = '<div class="av-hover-card-img-wrap"><img class="av-hover-card-img" src="' + src + '" alt="" width="310" height="310" decoding="async"></div>';
        } else {
          contentHtml = '<div class="av-hover-card-img-wrap" style="display:grid;place-items:center;">' + (window.avatarSvg ? window.avatarSvg(avId, 'av-hover-card-img') : '') + '</div>';
        }

        card.innerHTML = contentHtml + '<div class="av-hover-card-meta"><div class="av-hover-card-name">' + esc(label || avId) + '</div></div>';
        card.hidden = false;

        const gridRect = avGrid.getBoundingClientRect();
        const btnRect = btn.getBoundingClientRect();
        const cardWidth = 334;
        const cardHeight = 370;
        const pad = 16;

        let left, top;
        if (gridRect.right + pad + cardWidth <= window.innerWidth) {
          left = gridRect.right + pad;
          top = Math.max(pad, Math.min(window.innerHeight - cardHeight - pad, btnRect.top + btnRect.height / 2 - cardHeight / 2));
        } else if (gridRect.left - pad - cardWidth >= 0) {
          left = gridRect.left - pad - cardWidth;
          top = Math.max(pad, Math.min(window.innerHeight - cardHeight - pad, btnRect.top + btnRect.height / 2 - cardHeight / 2));
        } else {
          if (btnRect.right + pad + cardWidth <= window.innerWidth) {
            left = btnRect.right + pad;
          } else if (btnRect.left - pad - cardWidth >= 0) {
            left = btnRect.left - pad - cardWidth;
          } else {
            left = Math.max(pad, (window.innerWidth - cardWidth) / 2);
          }
          top = Math.max(pad, Math.min(window.innerHeight - cardHeight - pad, btnRect.top - cardHeight - 8));
          if (top < pad) top = btnRect.bottom + 8;
        }

        card.style.left = Math.round(left) + 'px';
        card.style.top = Math.round(top) + 'px';
      }

      function hideAvatar7xPreview() {
        const card = document.getElementById('av7xCard');
        if (card) card.hidden = true;
      }

      avGrid.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-av]');
        if (!b || !state.you) return;
        state.you.avatar = b.dataset.av;
        renderAvatarGrid();
        renderNickPreview();
        hideAvatar7xPreview();
      });

      // Sichqoncha avatarga borganda (hover) — 7 barobar katta HD ko'rinish va profil preview
      let previewAv = null;
      avGrid.addEventListener('pointerover', (e) => {
        const b = e.target.closest('button[data-av]');
        if (!b) return;
        const avId = b.dataset.av;
        const label = b.getAttribute('title') || b.getAttribute('aria-label') || '';
        if (avId && avId !== previewAv) {
          previewAv = avId;
          const np = $('#nickPreview');
          if (np) np.innerHTML = window.avatarBadge(avId, 88);
          showAvatar7xPreview(b, avId, label);
        }
      });

      avGrid.addEventListener('pointerleave', () => {
        previewAv = null;
        hideAvatar7xPreview();
        renderNickPreview();
      });

      avGrid.addEventListener('scroll', () => {
        previewAv = null;
        hideAvatar7xPreview();
      }, { passive: true });
    }
    $('#shuffleBtn').addEventListener('click', () => {
      if (!state.you) return;
      const list = window.avatarList ? window.avatarList() : QZ.avatars;
      state.you.avatar = list[(Math.random() * list.length) | 0].id;
      renderAvatarGrid();
      renderNickPreview();
    });
    $('#teamPickGrid').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-team]');
      if (!b) return;
      myTeam = parseInt(b.dataset.team, 10) || null;
      renderTeamPick(state.lastLobby);
    });
    $('#readyBtn').addEventListener('click', () => {
      if (!state.you) return;
      const nick = ($('#nickInput').value || '').trim().slice(0, 28);
      if (!nick) {
        $('#nickInput').focus();
        return;
      }
      // Guruhli jang xonasida guruh tanlanmasa kirish taqiqlanadi.
      if (state.lastLobby && state.lastLobby.teamCount && !myTeam) {
        QZ.toast(t('pickTeamFirst') || "Avval guruhingizni tanlang", 'bad');
        return;
      }
      state.you.nick = nick;
      QZ.send({ t: 'profile', nick: nick, avatar: state.you.avatar, team: myTeam || undefined });
      QZ.show(state.role === 'host' ? 'hostlobby' : 'plobby');
    });
    $('#pEditBtn').addEventListener('click', () => {
      renderAvatarGrid();
      renderNickPreview();
      renderTeamPick(state.lastLobby);
      $('#nickInput').value = state.you ? state.you.nick : '';
      QZ.show('nick');
    });

    /* host boshqaruvi */
    const hostJoinBtn = $('#hostJoinPlayBtn');
    if (hostJoinBtn) {
      hostJoinBtn.addEventListener('click', () => {
        if (state.role !== 'host') return;
        if (state.hostPlaying) {
          QZ.send({ t: 'host_leave_play' });
          return;
        }
        const defNick = ((state.session && state.session.user && state.session.user.name) || 'Host').trim().slice(0, 28);
        const list = window.avatarList ? window.avatarList() : QZ.avatars;
        const defAv = list && list.length ? list[0].id : undefined;
        QZ.send({ t: 'host_join_play', nick: defNick, avatar: defAv });
        if (state.lastLobby && state.lastLobby.teamCount) {
          setTimeout(() => {
            if (!state.you) return;
            renderAvatarGrid();
            renderNickPreview();
            renderTeamPick(state.lastLobby);
            $('#nickInput').value = state.you.nick || defNick;
            QZ.show('nick');
          }, 80);
        }
      });
    }
    const hostEditBtn = $('#hostEditPlayBtn');
    if (hostEditBtn) {
      hostEditBtn.addEventListener('click', () => {
        if (!state.you) return;
        renderAvatarGrid();
        renderNickPreview();
        renderTeamPick(state.lastLobby);
        $('#nickInput').value = state.you.nick || '';
        QZ.show('nick');
      });
    }
    const pHostPauseBtn = $('#pHostPauseBtn');
    if (pHostPauseBtn) {
      pHostPauseBtn.addEventListener('click', () => {
        QZ.send({ t: isPaused ? 'host_resume' : 'host_pause' });
      });
    }
    const pHostSkipBtn = $('#pHostSkipBtn');
    if (pHostSkipBtn) {
      pHostSkipBtn.addEventListener('click', () => QZ.send({ t: 'host_skip' }));
    }
    const pHostNextBtn = $('#pHostNextBtn');
    if (pHostNextBtn) {
      pHostNextBtn.addEventListener('click', () => {
        stopAutoNext();
        QZ.send({ t: 'host_next' });
      });
    }
    $('#startNowBtn').addEventListener('click', () => {
      if (!state.lastLobby || !state.lastLobby.players.length) {
        $('#waitNote').textContent = t('needPlayers');
        return;
      }
      if (QZ.music) QZ.music.cancelStopAfter();
      // "Hammaga omad!" — boshlashda ovoz bilan aytiladi; gap tugaguncha
      // musiqa pasayib turadi, keyin o'z ovoziga qaytadi.
      const goodLuck = () => {
        if (!QZ.tts || QZ.tts.isMuted()) return;
        if (QZ.music) QZ.music.duckStart();
        QZ.tts.sayQueued('Hammaga omad!').then(() => {
          if (QZ.music) QZ.music.duckEnd();
        });
      };
      const started = QZ.music ? QZ.music.start() : null;
      (started && started.then ? started : Promise.resolve()).then(goodLuck);
      QZ.send({ t: 'host_start' });
    });
    // Musiqa boshqaruvi bir nechta ekranda (lobbi + o'yin) turadi — barchasi
    // shu yerda bir marta ulanadi va treklar ro'yxati oldindan yuklanadi.
    if (QZ.music) {
      QZ.music.wire();
      QZ.music.load();
    }
    $('#closeRoomBtn').addEventListener('click', () => {
      endSession();
    });
    $('#copyCodeBtn').addEventListener('click', () => {
      const code = $('#codeBig').textContent;
      navigator.clipboard
        .writeText(code)
        .then(() => QZ.toast(t('copied'), 'ok'))
        .catch(() => {});
    });
    /* individual testni saqlash + havolani nusxalash */
    const saveIndivBtn = $('#saveIndivBtn');
    if (saveIndivBtn) saveIndivBtn.addEventListener('click', () => saveIndividual(false));
    const copyIndivBtn = $('#copyIndivLinkBtn');
    if (copyIndivBtn)
      copyIndivBtn.addEventListener('click', () => {
        if (!savedLink) return;
        navigator.clipboard
          .writeText(savedLink)
          .then(() => QZ.toast(t('copied'), 'ok'))
          .catch(() => {});
      });

    // Hostning lobbi ro'yxatida bitta o'quvchini chiqarib yuborish (✕ tugma).
    const lobbyGridEl = $('#lobbyGrid');
    if (lobbyGridEl)
      lobbyGridEl.addEventListener('click', (e) => {
        const btn = e.target.closest('.player-kick');
        if (!btn) return;
        const pid = btn.dataset.kickPid;
        if (!pid) return;
        if (!window.confirm((btn.dataset.kickNick || 'Bu o‘quvchi') + ' xonadan chiqarib yuborilsinmi?')) return;
        QZ.send({ t: 'kick_player', pid: pid });
      });

    $('#hSkipBtn').addEventListener('click', () => QZ.send({ t: 'host_skip' }));
    const hEnd = $('#hEndBtn');
    if (hEnd) hEnd.addEventListener('click', endSession);
    const endBtn = $('#endSessionBtn');
    if (endBtn) endBtn.addEventListener('click', endSession);
    $('#hPauseBtn').addEventListener('click', () => QZ.send({ t: isPaused ? 'host_resume' : 'host_pause' }));
    $('#hNextBtn').addEventListener('click', () => QZ.send({ t: 'host_next' }));
    $('#newGameBtn').addEventListener('click', () => {
      stopConfetti();
      if (QZ.tts) QZ.tts.stop();
      if (QZ.music) QZ.music.cancelStopAfter();
      QZ.send({ t: 'host_reset' });
      $('#hMiniBoard').innerHTML = '<li class="empty-note">—</li>';
      QZ.show('hostlobby');
    });
    $('#newQuizBtn').addEventListener('click', () => {
      stopConfetti();
      if (QZ.tts) QZ.tts.stop();
      if (QZ.music) QZ.music.stop();
      // Xonani YOPMAYMIZ. Avval bu tugma `host_close` yuborib hammani
      // chiqarib yuborardi. Endi kod va o'yinchilar joyida qoladi: host
      // saqlangan testni tanlasa yoki yangi test tuzsa, server o'sha xonani
      // yangi savollar bilan qayta ishlatadi (restartRoom) va o'quvchilar
      // avtomatik yangi lobbiga qaytadi.
      // Tugma nomi "Yangi quiz yaratish" — shunga mos ravishda darhol
      // BO'SH yaratish ekraniga o'tadi (oldingi testdan qolgan savollar/
      // sarlavha bilan emas), xuddi bosh sahifadagi "Test yaratish" kabi.
      if (QZ.newDash) QZ.newDash();
      else QZ.show('dash');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      if (state.code) {
        QZ.toast(
          'O‘quvchilar ' + state.code + ' xonasida qoldi. Yangi test tanlab "Xona ochish"ni bosing.',
          'ok'
        );
      }
    });
    const ttsBtn = $('#ttsBtn');
    if (ttsBtn)
      ttsBtn.addEventListener('click', () => {
        if (!QZ.tts) return;
        const off = QZ.tts.toggle();
        paintTtsBtn();
        // yoqilganda — natijalarni qaytadan e'lon qiladi
        if (!off && state.lastFinal) announceWinners(state.lastFinal.ranking, state.lastFinal.teams);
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
    setCanAddMore: setCanAddMore,
    setSavedSlug: setSavedSlug,
    setBookMeta: setBookMeta,
    resetMoreBankBtn: resetMoreBankBtn,
    handleMoreBankErr: handleMoreBankErr,
    renderSavePanel: renderSavePanel,
    renderAvatarGrid: renderAvatarGrid,
    renderHostPlayBtn: renderHostPlayBtn,
    renderNickPreview: renderNickPreview,
    renderYouCard: renderYouCard,
    onQuestion: onQuestion,
    onAnsOk: onAnsOk,
    onAnsweredCount: onAnsweredCount,
    onTyped: onTyped,
    onReveal: onReveal,
    onFinal: onFinal,
    onPaused: onPaused,
    onResumed: onResumed,
    stopConfetti: stopConfetti
  };
})();
