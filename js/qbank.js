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

  // "reorder" bu ro'yxatda yo'q — shu sababli eski saqlangan shablonlarda
  // ketma-ketlik sloti bo'lsa ham avtomatik chiqarib tashlanadi.
  const TYPES_WITH_BANK = ['buttons', 'checkboxes', 'type', 'match'];

  // Berilgan shablonni tekshiradi: faqat mavjud turlar va shu bankda
  // kontenti bor turlar qoldiriladi; bo'sh/yaroqsiz bo'lsa standart
  // SLOT_TEMPLATE qaytariladi.
  function normalizeTemplateForBank(bank, template) {
    if (!bank || !Array.isArray(template) || !template.length) return SLOT_TEMPLATE.slice();
    const ok = template.map((t) => String(t)).filter((t) => TYPES_WITH_BANK.indexOf(t) >= 0 && bank[t] && bank[t].length);
    return ok.length ? ok.slice(0, 20) : SLOT_TEMPLATE.slice();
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
    return { bank: bank, template: tmpl, queues: queues };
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

  // Bitta o'quvchiga tegishli, deck.template tartibidagi savollar (deckdan iste'mol qiladi)
  function buildPlayerSet(deck) {
    return deck.template.map((type, i) => buildQuestion(type, nextFromDeck(deck, type), i));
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
    TOPICS: TOPICS,
    listTopics: listTopics,
    normalizeTemplate: normalizeTemplate,
    normalizeTemplateForBank: normalizeTemplateForBank,
    createDeck: createDeck,
    createDeckFromBank: createDeckFromBank,
    buildPlayerSet: buildPlayerSet,
    previewSet: previewSet,
    previewSetFromBank: previewSetFromBank
  };
});
