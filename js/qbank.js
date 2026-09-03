/* =========================================================================
   Quizzy Live — mavzu banki (individual/randomized test rejimi)
   Har o'yinchiga bitta mavzudan, bir xil tartibda (SLOT_TEMPLATE), lekin
   har xil savol mazmuni beriladigan mexanizm. Brauzer + server birga
   ishlatadi (qtypes.js kabi isomorphic modul).
   ========================================================================= */
(function (root, factory) {
  const QT = typeof module === 'object' && module.exports ? require('./qtypes') : root.QTYPES;
  const api = factory(QT);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.QBANK = api;
})(typeof self !== 'undefined' ? self : this, function (QT) {
  'use strict';

  // Har testning qat'iy tuzilishi: 1-7 buttons (bitta javob), 8 type
  // (yozma javob), 9 checkboxes (bir nechta javob), 10 match (moslashtirish)
  // — bu tartib hech qachon o'zgarmaydi.
  // "reorder" (ketma-ketlik) 10 talik testdan olib tashlandi.
  const SLOT_TEMPLATE = ['buttons', 'buttons', 'buttons', 'buttons', 'buttons', 'buttons', 'buttons', 'type', 'checkboxes', 'match'];

  // Har slot turi uchun bir xil, adolatli vaqt (hamma o'quvchida bir xil bo'lsin)
  const TIME_BY_TYPE = { buttons: 20, checkboxes: 25, type: 20, match: 40 };

  const TOPICS = {
    'rasm-tahrirlash': {
      id: 'rasm-tahrirlash',
      title: "Rasm tahrirlash (Informatika)",
      bank: {
        buttons: [
          { text: "Rasmning kerakli qismini kesib olish uchun qaysi asbob ishlatiladi?", options: ['Crop', 'Brush', 'Eraser', 'Zoom'], correct: 0 },
          { text: "Rasmni katta yoki kichik qilish uchun qaysi funksiya ishlatiladi?", options: ['Resize', 'Rotate', 'Crop', 'Fill'], correct: 0 },
          { text: "Rasmni soat yo'nalishida burish uchun qaysi buyruq kerak?", options: ['Rotate', 'Flip', 'Crop', 'Zoom'], correct: 0 },
          { text: "Rangni tanlash uchun qaysi asbobdan foydalaniladi?", options: ['Picker', 'Eraser', 'Lasso', 'Zoom'], correct: 0 },
          { text: "Rasm fonini shaffof saqlash uchun qaysi format kerak?", options: ['PNG', 'JPG', 'BMP', 'DOCX'], correct: 0 },
          { text: "Bir joydagi rangni nusxalab boshqa joyga qo'yish uchun qaysi asbob?", options: ['Stamp', 'Crop', 'Zoom', 'Rotate'], correct: 0 }
        ],
        checkboxes: [
          { text: "Quyidagilardan qaysilari rasm formatlari hisoblanadi?", options: ['JPG', 'PNG', 'GIF', 'MP3', 'DOCX', 'EXE'], correctSet: [0, 1, 2] },
          { text: "Quyidagi asboblardan qaysilari rasmni tanlash uchun ishlatiladi?", options: ['Lasso', 'Wand', 'Rectangle', 'Eraser', 'Rotate', 'Fill'], correctSet: [0, 1, 2] },
          { text: "Quyidagilardan qaysilari rasm tahrirlash dasturlari hisoblanadi?", options: ['Photoshop', 'GIMP', 'Canva', 'Excel', 'Word', 'Telegram'], correctSet: [0, 1, 2] },
          { text: "Quyidagilardan qaysilari rangli rejimlar hisoblanadi?", options: ['RGB', 'CMYK', 'Grayscale', 'ZIP', 'PDF', 'HTML'], correctSet: [0, 1, 2] }
        ],
        type: [
          { text: "Rasmning istalgan qismini erkin shaklda tanlaydigan asbob nomi?", answer: 'Lasso' },
          { text: "Rasmdagi keraksiz qismni o'chiradigan asbob nomi?", answer: 'Eraser' },
          { text: "Rasmga rang bilan chizadigan asbob nomi?", answer: 'Brush' },
          { text: "Rasmni yaqinlashtirib ko'radigan asbob nomi?", answer: 'Zoom' },
          { text: "Tanlangan maydonni rang bilan to'ldiradigan asbob nomi?", answer: 'Fill' },
          { text: "Rasmni burish uchun ishlatiladigan buyruq nomi?", answer: 'Rotate' }
        ],
        match: [
          { pairs: [{ left: 'Crop', right: 'Kesish' }, { left: 'Eraser', right: "O'chirish" }, { left: 'Brush', right: 'Chizish' }, { left: 'Zoom', right: 'Kattalashtirish' }] },
          { pairs: [{ left: 'Lasso', right: 'Erkin tanlash' }, { left: 'Fill', right: 'Ranglash' }, { left: 'Rotate', right: 'Burish' }, { left: 'Stamp', right: 'Nusxalash' }] },
          { pairs: [{ left: 'Picker', right: 'Rang tanlash' }, { left: 'Resize', right: "O'lchamini o'zgartirish" }, { left: 'Wand', right: 'Sehrli tanlash' }, { left: 'Flip', right: 'Oynalash' }] }
        ]
      }
    }
  };

  function listTopics() {
    return Object.keys(TOPICS).map((id) => ({ id: id, title: TOPICS[id].title }));
  }

  // Har o'quvchiga alohida tasodifiy to'plam emas, balki 2 ta VARIANT
  // beriladi (A va B). Sabab: bank ~20 savoldan iborat, sinfda 30 bola bo'lsa
  // tasodifiy tortish baribir takrorlanadi — 2 variant esa nazorat qilinadigan
  // va adolatli bo'ladi. Qo'shni partadagi ikki bola har xil variant oladi.
  const VARIANT_COUNT = 2;

  function shuffleIdx(n) {
    const a = [];
    for (let i = 0; i < n; i++) a.push(i);
    for (let i = a.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  /**
   * To'g'ri javob variantlarda har xil joyda tursin: A variantda javob
   * yuqori yarmida (a/b), B variantda pastki yarmida (c/d). Shunda bir
   * bolaning ekranidan qarab olish foydasiz bo'ladi.
   * Faqat pozitsiya almashadi — savol mazmuni va to'g'ri javob o'zgarmaydi.
   */
  function placeCorrect(q, variantIndex) {
    if (!q || !Array.isArray(q.options) || q.options.length < 2) return q;
    const n = q.options.length;
    const half = Math.floor(n / 2) || 1;

    if (q.type === 'buttons' && Number.isInteger(q.correct)) {
      const target = variantIndex % 2 === 0
        ? (Math.random() * half) | 0
        : half + (((Math.random() * (n - half)) | 0));
      if (target !== q.correct) {
        const opts = q.options.slice();
        const t = opts[target];
        opts[target] = opts[q.correct];
        opts[q.correct] = t;
        q.options = opts;
        q.correct = target;
      }
      return q;
    }

    if (q.type === 'checkboxes' && Array.isArray(q.correctSet)) {
      // Bir nechta to'g'ri javob bor — bittasini "yuqoriga" ko'chirib
      // bo'lmaydi, shuning uchun butun ro'yxat siljitiladi.
      const shift = variantIndex % 2 === 0 ? 0 : half;
      if (shift) {
        const opts = new Array(n);
        for (let i = 0; i < n; i++) opts[(i + shift) % n] = q.options[i];
        q.options = opts;
        q.correctSet = q.correctSet.map((c) => (c + shift) % n);
      }
      return q;
    }

    return q;
  }

  function cloneQ(q) {
    return JSON.parse(JSON.stringify(q));
  }

  // "reorder" bu ro'yxatda yo'q — shu sababli eski saqlangan shablonlarda
  // ketma-ketlik sloti bo'lsa ham avtomatik chiqarib tashlanadi.
  const TYPES_WITH_BANK = ['buttons', 'checkboxes', 'type', 'match'];

  // Berilgan shablonni tekshiradi: bankda kontenti YO'Q turlar butunlay
  // TASHLAB YUBORILMAYDI (aks holda so'ralgan sondan kamroq savol chiqib
  // qolardi, masalan 10 ta so'ralganda "checkboxes" bo'sh bo'lsa 9 tasi
  // chiqardi) — buning o'rniga kontenti bor birinchi turga ALMASHTIRILADI,
  // shunda slotlar SONI har doim shablon uzunligiga teng qoladi.
  function normalizeTemplateForBank(bank, template) {
    if (!bank || !Array.isArray(template) || !template.length) return SLOT_TEMPLATE.slice();
    const available = TYPES_WITH_BANK.filter((t) => bank[t] && bank[t].length);
    if (!available.length) return SLOT_TEMPLATE.slice();
    const fallback = available.indexOf('buttons') >= 0 ? 'buttons' : available[0];
    return template.map((t) => {
      const s = String(t);
      return TYPES_WITH_BANK.indexOf(s) >= 0 && bank[s] && bank[s].length ? s : fallback;
    }).slice(0, 20);
  }

  function normalizeTemplate(topicId, template) {
    const topic = TOPICS[topicId];
    if (!topic) return SLOT_TEMPLATE.slice();
    return normalizeTemplateForBank(topic.bank, template);
  }

  // Xona uchun bitta "deck": har slot turi bo'yicha aralashtirilgan navbat.
  // Bank tugasa — avtomatik qayta aralashtiriladi (takrorlanish minimallashadi).
  // `bank` — { buttons:[...], checkboxes:[...], type:[...], match:[...] } —
  // statik demo mavzudan yoki AI orqali kitob matnidan generatsiya qilingan bo'lishi mumkin.
  function createDeckFromBank(bank, template) {
    if (!bank) return null;
    const tmpl = normalizeTemplateForBank(bank, template);
    const queues = {};
    tmpl.forEach((type) => {
      if (!queues[type]) queues[type] = { pool: bank[type] || [], order: [] };
    });
    const deck = { bank: bank, template: tmpl, queues: queues, variants: [] };
    deck.variants = buildVariants(deck);
    return deck;
  }

  /**
   * Deckdan 2 ta variant yasaydi. Har variant — shablon tartibidagi to'liq
   * to'plam; savollar bankdan navbat bilan olinadi, shuning uchun A va B
   * variantda (bank yetarli bo'lsa) har xil savollar tushadi. Turlar shablon
   * bo'yicha aralash keladi, javob pozitsiyasi esa variantga qarab siljiydi.
   */
  function buildVariants(deck) {
    const out = [];
    for (let v = 0; v < VARIANT_COUNT; v++) {
      out.push(deck.template.map((type, i) => placeCorrect(buildQuestion(type, nextFromDeck(deck, type), i), v)));
    }
    return out;
  }

  function createDeck(topicId, template) {
    const topic = TOPICS[topicId];
    if (!topic) return null;
    return createDeckFromBank(topic.bank, template);
  }

  function nextFromDeck(deck, type) {
    const q = deck.queues[type];
    if (!q || !q.pool.length) return null;
    if (!q.order.length) q.order = shuffleIdx(q.pool.length);
    return q.pool[q.order.pop()];
  }

  // Oxirgi 3 savol (8, 9, 10) qiyinroq/muhimroq hisoblanadi — ko'proq ball beradi.
  // Kalit — slot indeksi (0 asosli), qolganlari standart (1000) balda qoladi.
  const POINTS_BY_SLOT = { 7: 2000, 8: 3000, 9: 4000 };

  function buildQuestion(type, raw, slotIndex) {
    const q = raw ? QT.normalize(Object.assign({}, raw, { type: type })) : QT.blank(type);
    q.time = TIME_BY_TYPE[type] || q.time;
    if (Number.isInteger(slotIndex) && POINTS_BY_SLOT[slotIndex] != null) q.points = POINTS_BY_SLOT[slotIndex];
    return q;
  }

  // Bitta o'quvchiga tegishli to'plam. `seq` — o'quvchining navbat raqami:
  // juft bo'lsa A varianti, toq bo'lsa B varianti tushadi. Variant obyekti
  // nusxalanadi, chunki har o'quvchining javoblari/vaqti alohida yoziladi.
  function buildPlayerSet(deck, seq) {
    if (deck && deck.variants && deck.variants.length) {
      const i = Math.abs(parseInt(seq, 10) || 0) % deck.variants.length;
      return deck.variants[i].map(cloneQ);
    }
    return deck.template.map((type, i) => buildQuestion(type, nextFromDeck(deck, type), i));
  }

  // Variant nomi (host ekranida ko'rsatish uchun): 0 → "A", 1 → "B".
  function variantLabel(seq) {
    return String.fromCharCode(65 + (Math.abs(parseInt(seq, 10) || 0) % VARIANT_COUNT));
  }

  // Xo'jayin (host) ekrani uchun namuna to'plam — deckni sarflamaydi, faqat ko'rsatish uchun
  function previewSetFromBank(bank, template) {
    if (!bank) return null;
    const tmpl = normalizeTemplateForBank(bank, template);
    return tmpl.map((type, i) => {
      const pool = bank[type] || [];
      const raw = pool.length ? pool[(Math.random() * pool.length) | 0] : null;
      return buildQuestion(type, raw, i);
    });
  }

  function previewSet(topicId, template) {
    const topic = TOPICS[topicId];
    if (!topic) return null;
    return previewSetFromBank(topic.bank, template);
  }

  return {
    SLOT_TEMPLATE: SLOT_TEMPLATE,
    TYPES_WITH_BANK: TYPES_WITH_BANK,
    TIME_BY_TYPE: TIME_BY_TYPE,
    VARIANT_COUNT: VARIANT_COUNT,
    TOPICS: TOPICS,
    listTopics: listTopics,
    normalizeTemplate: normalizeTemplate,
    normalizeTemplateForBank: normalizeTemplateForBank,
    createDeck: createDeck,
    createDeckFromBank: createDeckFromBank,
    buildPlayerSet: buildPlayerSet,
    variantLabel: variantLabel,
    previewSet: previewSet,
    previewSetFromBank: previewSetFromBank
  };
});
