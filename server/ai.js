'use strict';
/* =========================================================================
   AI orqali savol yaratish.
   Uch manba: mavzu (topic), matn (text), PDF hujjat.
   Matn/PDF bo'lsa — model FAQAT o'sha manbadagi ma'lumotdan foydalanadi.
   ========================================================================= */

const config = require('./config');
const QT = require('../js/qtypes');

const LANGS = {
  uz: "o'zbek tilida (lotin yozuvida)",
  ru: 'на русском языке',
  en: 'in English'
};

const TYPE_HELP = `
Savol turlari (har biri uchun maydonlar):
- "buttons"     : 4 ta variant, bitta to'g'ri. -> options: string[4], correct: 0..3
- "checkboxes"  : 4 ta variant, 2 yoki 3 tasi to'g'ri. -> options: string[4], correctSet: number[]
- "reorder"     : 4 element, TO'G'RI TARTIBDA. -> items: string[4]
- "range"       : son taxmin qilish. -> min, max, answer, tolerance (answer manbadagi aniq son bo'lsin)
- "type"        : javobni yozish. Javob AYNAN BITTA SO'Z bo'lishi shart: bo'shliqsiz, tire (-) belgisisiz,
                  ikki so'zli yoki qo'shma so'z bo'lmasin (masalan "audio-video" emas, "audio" yoki "video").
                  -> answerText: bitta so'z, accept: string[] (shu bitta so'zning sinonim/imlo variantlari, ular ham bitta so'z)
- "info"        : savol emas, qisqa ma'lumot slaydi. -> note
`;

const SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: ['buttons', 'checkboxes', 'reorder', 'range', 'type', 'info']
          },
          text: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          correct: { type: 'integer' },
          correctSet: { type: 'array', items: { type: 'integer' } },
          items: { type: 'array', items: { type: 'string' } },
          min: { type: 'number' },
          max: { type: 'number' },
          answer: { type: 'number' },
          tolerance: { type: 'number' },
          answerText: { type: 'string' },
          accept: { type: 'array', items: { type: 'string' } },
          note: { type: 'string' },
          explain: { type: 'string' }
        },
        required: ['type', 'text']
      }
    },
    final: {
      type: 'object',
      properties: {
        text: { type: 'string' },
        pairs: {
          type: 'array',
          items: {
            type: 'object',
            properties: { left: { type: 'string' }, right: { type: 'string' } },
            required: ['left', 'right']
          }
        }
      },
      required: ['text', 'pairs']
    }
  },
  required: ['title', 'questions', 'final']
};

function buildPrompt(opts) {
  const lang = LANGS[opts.lang] || LANGS.uz;
  const count = opts.count;
  const types = (opts.types && opts.types.length ? opts.types : ['buttons', 'checkboxes', 'reorder', 'type'])
    .filter((t) => ['buttons', 'checkboxes', 'reorder', 'range', 'type', 'info'].indexOf(t) >= 0);

  const grounding =
    opts.mode === 'topic'
      ? `Mavzu: "${opts.topic}". Shu mavzu bo'yicha aniq, tekshirilgan faktlarga asoslangan savollar tuz.`
      : `QAT'IY QOIDA: savollarni FAQAT quyida berilgan manba matnidan tuz.
Manbada YO'Q bo'lgan hech qanday fakt, son, ism yoki sanani ishlatma va o'zingdan to'qima.
Har bir savolning javobi manba matnida so'zma-so'z yoki bevosita mavjud bo'lishi shart.
So'ralgan sonni to'ldirish uchun manbani MAYDA bo'laklarga bo'lib chiq: har bir ta'rif,
atama, raqam, ism, sana, sabab-natija va misol alohida savolga aylanishi mumkin — bitta
faktdan turli tomondan (nima? qaysi? nima uchun?) so'rasang ham bo'ladi. Faqat manbada
BUTUNLAY yo'q narsani o'ylab topma. Manba juda qisqa bo'lsagina kam savol qaytar.

MUHIM: manba ichida "1-mashg'ulot", "2.1-mashg'ulot", "1-amaliy mashg'ulot", "Mashq",
"Topshiriq" kabi amaliy/mashq bo'limlari uchrasa — ularni butunlay E'TIBORSIZ qoldir:
ularning sarlavhasi ham, topshiriq matni ham, ichidagi qadamlar ham savolga aylanmasin
(masalan "2.1-mashg'ulot nima haqida?" degan savol yaratma). Bular haqiqiy bilim savoli
emas, mustaqil bajarish uchun topshiriqlar.
Faqat NAZARIY/tushuntirish qismidagi faktlar, ta'riflar va tushunchalar asosida,
o'zing yozgan haqiqiy savol matni bilan savol tuz.
Har bir savolni yuborishdan oldin o'zingga savol ber: "buni bilmagan o'quvchi bilganidan
ajralib turadimi?" — javob "yo'q" bo'lsa, o'sha savolni tashlab yubor. Manbada faqat
topshiriqlar bo'lib, nazariy qism bo'lmasa — savol tuzmagan ma'qul, kam savol qaytar.`;

  return `Sen tajribali o'qituvchi va quiz muallifisan. Interaktiv jonli quiz uchun savollar tayyorlaysan.

${grounding}

Til: barcha matnlar ${lang} bo'lsin.
Savollar soni: aniq ${count} ta (final savol bundan tashqari).
Ruxsat etilgan turlar: ${types.join(', ')}. Turlarni aralashtir, lekin ${types.join('/')} doirasidan chiqma.
${TYPE_HELP}
${opts.variantNote ? opts.variantNote + '\n' : ''}Qo'shimcha talablar:
- Savol matni qisqa va tushunarli (120 belgidan oshmasin), haqiqiy savol shaklida (nima? qachon? qaysi? kabi) —
  manbadagi bo'lim sarlavhasi yoki topshiriq matnini aynan ko'chirib yozma.
- Bitta savol ichidagi barcha variantlar (options) bir-biriga YAQIN UZUNLIKDA bo'lsin — to'g'ri javob
  boshqalardan sezilarli uzun yoki qisqa bo'lib, o'zini fosh qilmasin. "hammasi to'g'ri" kabi variantlar bo'lmasin.
- Noto'g'ri variantlar ham ishonarli bo'lsin.
- "explain" maydoniga to'g'ri javob nega to'g'riligini bir jumlada yoz.
- Oxirida MAJBURIY: "final" obyekti — aynan 4 ta juftlik (pairs) bo'lgan moslashtirish savoli.
  Juftliklar ham ${opts.mode === 'topic' ? 'mavzuga' : 'manba matniga'} asoslangan bo'lsin (masalan: atama -> ta'rif, sana -> voqea).

Javobni FAQAT JSON obyekt sifatida qaytar, hech qanday izoh yoki markdown bo'lmasin.`;
}

/* ------------------------------------------------------------- provayderlar */

async function callGemini(prompt, source, temperature) {
  const { key, model } = config.ai.gemini;
  const parts = [{ text: prompt }];
  if (source && source.text) parts.push({ text: '\n\n--- MANBA MATN BOSHI ---\n' + source.text + '\n--- MANBA MATN OXIRI ---' });
  if (source && source.pdf) {
    parts.push({ inlineData: { mimeType: 'application/pdf', data: source.pdf } });
    parts.push({ text: '\nYuqoridagi PDF hujjat — yagona manba. Faqat undagi ma\'lumotdan foydalan.' });
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: parts }],
        generationConfig: {
          temperature: temperature != null ? temperature : (source ? 0.35 : 0.8),
          responseMimeType: 'application/json',
          responseSchema: SCHEMA
        }
      })
    }
  );
  if (!res.ok) throw new Error('gemini_' + res.status + '_' + (await res.text()).slice(0, 300));
  const data = await res.json();
  const cand = data.candidates && data.candidates[0];
  const text = ((cand && cand.content && cand.content.parts) || [])
    .map((p) => p.text || '')
    .join('');
  if (!text) throw new Error('gemini_empty');
  return text;
}

function parseJson(raw) {
  let s = String(raw || '').trim();
  s = s.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try {
    return JSON.parse(s);
  } catch (e) {}
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a >= 0 && b > a) {
    try {
      return JSON.parse(s.slice(a, b + 1));
    } catch (e) {}
  }
  throw new Error('bad_json');
}

/* ------------------------------------------------------- natijani moslashtirish */
// "type" (yozma javob) turi uchun javob doim bitta so'z bo'lishi kerak —
// model bir necha so'z qaytarsa, birinchi so'zni olamiz.
function oneWord(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  // Bo'shliq/vergul/qiyshiq chiziq bilan ajratilgan bo'lsa — birinchi so'z olinadi,
  // tire (-) esa so'z ichida ham qoldirilmaydi (masalan "audio-video" -> "audio").
  return s.split(/[\s,;/-]+/)[0].slice(0, 60);
}

// Model ko'pincha to'g'ri javobni doim birinchi (A) variantga qo'yadi —
// bu taxmin qilishni osonlashtirib, testni buzadi. Variantlar aralashtirib,
// to'g'ri javob indeksi (correct/correctSet) shunga mos yangilanadi.
function shuffleOptions(q) {
  const idx = q.options.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = idx[i];
    idx[i] = idx[j];
    idx[j] = t;
  }
  const newOptions = idx.map((i) => q.options[i]);
  if (q.type === 'buttons') {
    q.correct = idx.indexOf(q.correct);
  } else if (q.type === 'checkboxes') {
    q.correctSet = q.correctSet.map((c) => idx.indexOf(c));
  }
  q.options = newOptions;
}

/* AI ba'zida bo'lim sarlavhasini savol qilib yuboradi ("2.1-mashg'ulot nima?").
   Bunday savollar bilimni o'lchamaydi — qabul qilinmaydi. */
const PRACTICE_Q_RE = /mashg.{0,2}ulot|topshiriq|amaliy\s+ko.{0,2}nikma|amaliy\s+ish|\bmashq\b/i;

function toQuestions(data, opts) {
  const out = [];
  const list = Array.isArray(data.questions) ? data.questions : [];
  list.slice(0, 30).forEach((r) => {
    if (PRACTICE_Q_RE.test(String(r.text || ''))) return;
    const type = ['buttons', 'checkboxes', 'reorder', 'range', 'type', 'info'].indexOf(r.type) >= 0 ? r.type : 'buttons';
    const q = QT.blank(type, opts.lang);
    q.text = String(r.text || '').slice(0, 300);
    q.time = opts.time || 20;
    q.explain = String(r.explain || '').slice(0, 240);
    if (type === 'buttons') {
      q.options = (r.options || []).map(String).slice(0, 4);
      while (q.options.length < 4) q.options.push('—');
      q.correct = Math.max(0, Math.min(3, parseInt(r.correct, 10) || 0));
      shuffleOptions(q);
    } else if (type === 'checkboxes') {
      q.options = (r.options || []).map(String).slice(0, 4);
      while (q.options.length < 4) q.options.push('—');
      const set = (r.correctSet || []).map((n) => parseInt(n, 10)).filter((n) => n >= 0 && n < q.options.length);
      q.correctSet = set.length ? Array.from(new Set(set)) : [0];
      shuffleOptions(q);
    } else if (type === 'reorder') {
      q.items = (r.items || []).map(String).slice(0, 5);
      while (q.items.length < 3) q.items.push('—');
    } else if (type === 'range') {
      const min = Number(r.min);
      const max = Number(r.max);
      const ans = Number(r.answer);
      const lo = Number.isFinite(min) ? min : 0;
      const hi = Number.isFinite(max) && max > lo ? max : lo + 100;
      q.range = {
        min: lo,
        max: hi,
        step: (hi - lo) > 50 ? 1 : 0.5,
        answer: Number.isFinite(ans) ? ans : (lo + hi) / 2,
        tolerance: Number.isFinite(Number(r.tolerance)) ? Number(r.tolerance) : (hi - lo) * 0.05
      };
    } else if (type === 'type') {
      q.answer = oneWord(r.answerText);
      q.accept = (r.accept || []).map(oneWord).filter(Boolean).slice(0, 6);
      if (!q.answer) return;
    } else if (type === 'info') {
      q.note = String(r.note || r.text || '').slice(0, 800);
    }
    if (QT.isComplete(QT.normalize(q))) out.push(QT.normalize(q));
  });

  // Final — moslashtirish (4 juftlik)
  let final = null;
  const f = data.final;
  if (f && Array.isArray(f.pairs) && f.pairs.length >= 2) {
    final = QT.blank('match', opts.lang);
    final.text = String(f.text || final.text).slice(0, 300);
    final.pairs = f.pairs
      .slice(0, 4)
      .map((p) => ({ left: String(p.left || '').slice(0, 120), right: String(p.right || '').slice(0, 120) }))
      .filter((p) => p.left && p.right);
    final.time = 40;
    final = QT.normalize(final);
    if (!QT.isComplete(final)) final = null;
  }

  return { title: String(data.title || '').slice(0, 120), questions: out, final: final };
}

/* -------------------------------------------------------------------- API */
/**
 * @param {{mode:'topic'|'text'|'pdf', topic?:string, text?:string, pdf?:string,
 *          count:number, lang:string, types:string[], time:number}} opts
 */
async function generate(opts) {
  if (!config.ai.enabled) throw new Error('ai_not_configured');
  const prompt = buildPrompt(opts);
  const source =
    opts.mode === 'topic'
      ? null
      : { text: opts.text ? String(opts.text).slice(0, 120000) : '', pdf: opts.mode === 'pdf' ? opts.pdf : '' };

  let raw;
  if (config.ai.provider !== 'gemini') throw new Error('ai_not_configured');
  // Gemini ba'zan vaqtinchalik xato qaytaradi (429 = tezlik chegarasi,
  // 500/503 = server band). Bu holatda foydalanuvchiga xato ko'rsatmasdan,
  // bir necha soniya kutib qayta urinamiz — "Generatsiya bo'lmadi" xabari
  // asosan shu sababdan chiqardi.
  raw = await withRetry(() => callGemini(prompt, source, opts.temperature));

  return toQuestions(parseJson(raw), opts);
}

const RETRY_CODES = ['gemini_429', 'gemini_500', 'gemini_503', 'gemini_504'];
function isTransient(e) {
  const m = String((e && e.message) || '');
  return RETRY_CODES.some((c) => m.indexOf(c) === 0);
}
async function withRetry(fn) {
  const waits = [1200, 3500];
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= waits.length || !isTransient(e)) throw e;
      await delay(waits[i] + Math.random() * 400);
    }
  }
}

/**
 * `generate`, lekin model so'ralgandan sezilarli kam savol qaytarsa (masalan
 * 10 so'raganda 2 ta) — yetmagan qismini ikkinchi so'rov bilan to'ldiradi.
 * Ikkinchi so'rovda birinchi to'plamdagi savol matnlari "takrorlama" deb
 * beriladi, keyin mazmun bo'yicha dedup qilinadi.
 */
async function generateFilled(opts) {
  const out = await generate(opts);
  const want = opts.count || 0;
  if (out.questions.length >= want) return out;

  const missing = want - out.questions.length;
  const asked = out.questions.map((q) => '- ' + q.text).join('\n');
  let extra = null;
  try {
    extra = await generate(Object.assign({}, opts, {
      count: missing,
      temperature: 0.6,
      variantNote:
        'Quyidagi savollar allaqachon tuzilgan — ularni TAKRORLAMA, manbaning boshqa ' +
        'joylaridan va boshqa faktlardan yana ' + missing + ' ta savol tuz:\n' + asked
    }));
  } catch (e) {
    return out; // to'ldirish imkoni bo'lmadi — bori bilan davom etamiz
  }

  const seen = new Set(out.questions.map((q) => normQ(q.text)));
  extra.questions.forEach((q) => {
    const k = normQ(q.text);
    if (seen.has(k) || out.questions.length >= want) return;
    seen.add(k);
    out.questions.push(q);
  });
  if (!out.final && extra.final) out.final = extra.final;
  return out;
}

/* --------------------------------------------- individual rejim uchun bank */
// Individual (har o'quvchiga har xil) test uchun bitta kitob matnidan
// bir nechta AI so'rovi orqali savollar banki yig'iladi — har turdan
// (buttons/checkboxes/type) va bir nechta moslashtirish (match)
// varianti bo'lishi uchun. "reorder" (ketma-ketlik) ishlatilmaydi.
// 10 talik shablonda 7 slot "buttons" bo'lgani uchun (qolgani 1 checkbox,
// 1 type, 1 match), sinfda ~20 ta har xil test bo'lishi uchun "buttons"
// turidan kamida ~10-15 ta noyob savol kerak. Shuning uchun bank yig'ish
// uchun bir nechta so'rov yuboriladi, har biriga alohida "burchak" berilib
// (bir-biridan bexabar bo'lgani uchun), keyin bir xil/o'xshash savollar
// filtrlanadi.
// 5 ta so'rov tezlik chegarasiga (rate limit) tez-tez tegib, bank butunlay
// bo'sh chiqib ketishiga (yoki juda sekinlashishiga) sabab bo'lgan edi.
// 3 ta ham sekin edi — endi 2 ta so'rov yuboriladi, lekin har biri 12 savol
// so'raydi: dedupdan keyin bitta mavzuda ~20 savollik bank qoladi va bu
// 2 variantga bo'linadi (qarang js/qbank.js — VARIANT_COUNT).
const BANK_CALLS = 2;
const BANK_COUNT = 12;
const BANK_ANGLES = [
  'Manbaning boshi va o\'rtasidagi asosiy faktlarga e\'tibor ber.',
  'Manbaning oxiri, undagi raqamlar, atamalar va aniq misollarga e\'tibor ber.'
];
function normQ(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9а-яёʻʼ']+/gi, ' ')
    .trim();
}
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
// Bitta bank so'rovi.
// Vaqtinchalik xatolar (429/503) endi `generate` ichida withRetry orqali
// qayta urinilyapti, shuning uchun bu yerda qo'shimcha takrorlash yo'q —
// aks holda kutish vaqti bir necha barobar cho'zilib ketardi.
async function generateBankCall(opts) {
  return generate(opts);
}
// `source` — { mode: 'text', text } (kitob/matn — faqat shu matndan) yoki
// { mode: 'topic', topic } (erkin mavzu — model o'z bilimidan foydalanadi).
async function generateIndividualBank(source, lang) {
  const src = typeof source === 'string' ? { mode: 'text', text: source } : source || {};
  const calls = BANK_ANGLES.slice(0, BANK_CALLS).map((angle, i) => {
    const opts = {
      mode: src.mode,
      text: src.text,
      topic: src.topic,
      count: BANK_COUNT,
      lang: lang || 'uz',
      types: ['buttons', 'checkboxes', 'type'],
      time: 20,
      temperature: 0.75,
      variantNote:
        `Bu ${i + 1}-so'rov (${BANK_CALLS} tadan) — bitta mavzudan 2 xil variant tuzish uchun ` +
        'savollar banki yig\'ilyapti, shuning uchun boshqa so\'rov bilan bir xil yoki juda ' +
        'o\'xshash savol yozma. ' + angle +
        ' Savol turlari aralash bo\'lsin: kamida yarmi "buttons", qolganida "checkboxes" va "type" bo\'lsin.'
    };
    // Bir vaqtda hammasi yuborilsa API tezlik chegarasiga tegib qolishi
    // mumkin — so'rovlar bir oz siljitib yuboriladi.
    return delay(i * 250).then(() => generateBankCall(opts));
  });
  const results = await Promise.allSettled(calls);
  const bank = { buttons: [], checkboxes: [], type: [], match: [] };
  const seen = new Set();
  // Model bir xil faktni har xil so'z bilan qayta so'rasa ham (masalan
  // "Atamalarni moslashtiring" / "Atamalar va ta'riflarini moslashtiring")
  // savol matni farq qilib, oddiy matn taqqoslash buni ushlab qololmaydi —
  // shuning uchun asosiy MAZMUN (javob/juftliklar) bo'yicha taqqoslanadi.
  function dedupeKey(q) {
    if (q.type === 'match') {
      const pairs = (q.pairs || [])
        .map((p) => normQ(p.left) + '=' + normQ(p.right))
        .sort()
        .join(',');
      return 'match|' + pairs;
    }
    if (q.type === 'type') return 'type|' + normQ(q.answer);
    if (q.type === 'buttons') return 'buttons|' + normQ((q.options || [])[q.correct]);
    if (q.type === 'checkboxes')
      return 'checkboxes|' + (q.correctSet || []).map((i) => normQ((q.options || [])[i])).sort().join(',');
    return q.type + '|' + normQ(q.text);
  }
  results.forEach((r) => {
    if (r.status !== 'fulfilled') return;
    r.value.questions.forEach((q) => {
      const key = dedupeKey(q);
      if (seen.has(key)) return;
      seen.add(key);
      if (bank[q.type]) bank[q.type].push(q);
    });
    if (r.value.final) {
      const key = dedupeKey(r.value.final);
      if (!seen.has(key)) {
        seen.add(key);
        bank.match.push(r.value.final);
      }
    }
  });
  const hasContent = Object.keys(bank).some((k) => bank[k].length);
  if (!hasContent) throw new Error('bank_empty');
  return bank;
}

module.exports = {
  generate,
  generateFilled,
  generateIndividualBank,
  providerInfo: () => ({ provider: config.ai.provider, enabled: config.ai.enabled, pdfNative: config.ai.supportsPdfNative })
};
