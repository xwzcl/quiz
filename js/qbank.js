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

  // Har testning qat'iy tuzilishi: 1-8 buttons (bitta javob), 9 type (yozma,
  // bitta so'zli javob), 10 match (moslashtirish) — bu tartib hech qachon
  // o'zgarmaydi. "checkboxes" bu ro'yxatdan OLIB TASHLANDI: bir nechta
  // "buttons" savolining to'g'ri javoblarini sun'iy birlashtirib yasalgan
  // "checkboxes" ko'pincha mantiqsiz/chalkash chiqib qolardi (masalan
  // bir-biriga aloqasiz ikkita atamani "qaysilari to'g'ri?" deb birlashtirish)
  // — shuning uchun o'sha slot endi oddiy "buttons"ga aylantirildi.
  // "reorder" (ketma-ketlik) ham 10 talik testdan olib tashlangan edi.
  const SLOT_TEMPLATE = ['buttons', 'buttons', 'buttons', 'buttons', 'buttons', 'buttons', 'buttons', 'buttons', 'type', 'match'];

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

  // Bitta xonadagi HAMMA o'quvchiga bir xil savollar beriladi (kontent
  // 1 ta) — faqat har birining variantlar TARTIBI (javob joylashuvi)
  // alohida, mustaqil aralashtiriladi (qarang shuffleClonedOptions).
  // Oldin 2 ta alohida kontent-variant (A/B) bo'lgan — bu AI bankidan
  // ~2 baravar ko'p noyob savol talab qilardi va generatsiyani sekinlashtirib,
  // ko'pincha muvaffaqiyatsiz qilardi. Endi bank faqat 1 ta to'plamga
  // yetsa kifoya, generatsiya yengil va tezroq.
  const VARIANT_COUNT = 1;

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
   * Har o'quvchi savolni o'z ekranida MUSTAQIL aralashtirilgan variantlar
   * tartibida ko'radi — savol mazmuni va to'g'ri javob o'zgarmaydi, faqat
   * variantlar (options) tasodifiy qayta joylashadi. Shu orqali qo'shni
   * partadagi ikki bolaning ekranida bir xil savol bo'lsa ham, to'g'ri
   * javob turgan joy (A/B/C/D) har xil bo'ladi — ko'chirib olish foydasiz.
   */
  function shuffleClonedOptions(q) {
    if (!q || !Array.isArray(q.options) || q.options.length < 2) return q;
    const order = shuffleIdx(q.options.length); // order[yangi joy] = eski joy
    const newOptions = order.map((oldIdx) => q.options[oldIdx]);
    if (q.type === 'buttons' && Number.isInteger(q.correct)) {
      q.correct = order.indexOf(q.correct);
      q.options = newOptions;
    } else if (q.type === 'checkboxes' && Array.isArray(q.correctSet)) {
      q.correctSet = q.correctSet.map((oldIdx) => order.indexOf(oldIdx));
      q.options = newOptions;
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
   * Deckdan bitta bazaviy to'plam yasaydi — shablon tartibidagi to'liq
   * savollar, bankdan navbat bilan olinadi. Har o'quvchiga xuddi shu
   * to'plam beriladi (kontenti bir xil), variantlar tartibi esa
   * `buildPlayerSet`da har biri uchun alohida aralashtiriladi.
   */
  function buildVariants(deck) {
    const out = [];
    for (let v = 0; v < VARIANT_COUNT; v++) {
      out.push(deck.template.map((type, i) => buildQuestion(type, nextFromDeck(deck, type), i)));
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

  // Yozma javob va moslashtirish boshqacha formatda va qiyinroq hisoblanadi —
  // ko'proq ball beradi. MUHIM: kalit — savolning O'ZI turi (type/match),
  // SLOT INDEKSI (pozitsiya) EMAS. Avval indeks bo'yicha (8-,9-slot) belgilangan
  // edi — bu o'qituvchi "Savol turlari tartibini o'zgartirish" orqali
  // tartibni almashtirsa (masalan "type"ni 8-o'ringa qo'ysa), o'sha joyga
  // tasodifan tushib qolgan oddiy "buttons" savoli ham noto'g'ri 3000/4000
  // ball olib qolishiga olib kelardi. Endi bunday xato FIZIK JIHATDAN mumkin
  // emas — ball qat'iy ravishda savol turiga qarab belgilanadi.
  const POINTS_BY_TYPE = { type: 2000, match: 3000 };

  function buildQuestion(type, raw, slotIndex) {
    const q = raw ? QT.normalize(Object.assign({}, raw, { type: type })) : QT.blank(type);
    q.time = TIME_BY_TYPE[type] || q.time;
    q.points = POINTS_BY_TYPE[type] != null ? POINTS_BY_TYPE[type] : QT.MAX_POINTS;
    return q;
  }

  // Bir xil turdagi savollar (masalan 1-8-slot, hammasi "buttons") o'zaro
  // qaysi BOSQICHDA (index) kelishini har o'quvchi uchun mustaqil
  // aralashtiradi — vaqt/ball turga bog'liq bo'lgani uchun (TIME_BY_TYPE,
  // POINTS_BY_TYPE allaqachon har savolning o'zida qotib qolgan) bu xavfsiz:
  // faqat "kim qaysi bosqichda qaysi savolni ko'rishi" farqlanadi, shuning
  // uchun qo'shni partadagi ikkovi bir vaqtda turli savolda bo'ladi.
  // "type"/"match" (9-, 10-slot) yagona bo'lgani uchun bu ularga tegmaydi.
  function shufflePlayerOrder(list) {
    const out = list.slice();
    const groups = new Map();
    list.forEach((q, i) => {
      if (!groups.has(q.type)) groups.set(q.type, []);
      groups.get(q.type).push(i);
    });
    groups.forEach((idxs) => {
      if (idxs.length < 2) return;
      const order = shuffleIdx(idxs.length);
      const items = idxs.map((pos) => list[pos]);
      idxs.forEach((pos, k) => (out[pos] = items[order[k]]));
    });
    return out;
  }

  // Bitta o'quvchiga tegishli to'plam: savollar mazmuni bazaviy to'plamdan
  // (barcha o'quvchida bir xil), lekin variantlar tartibi shu yerda HAR
  // BIR o'quvchi uchun mustaqil qayta aralashtiriladi — nusxa o'ziga xos
  // bo'lsin (javoblari/vaqti alohida yoziladi).
  function buildPlayerSet(deck, seq) {
    if (deck && deck.variants && deck.variants.length) {
      const i = Math.abs(parseInt(seq, 10) || 0) % deck.variants.length;
      return shufflePlayerOrder(deck.variants[i]).map((q) => shuffleClonedOptions(cloneQ(q)));
    }
    return deck.template.map((type, i) => shuffleClonedOptions(buildQuestion(type, nextFromDeck(deck, type), i)));
  }

  // Variant nomi (host ekranida ko'rsatish uchun, tarixiy sabablarga ko'ra
  // saqlangan — kontent bitta bo'lgani uchun endi doim "A").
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
