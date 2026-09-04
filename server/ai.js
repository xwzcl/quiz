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
- "checkboxes"  : 4 ta variant, MAJBURIY: kamida 2 tasi (2 yoki 3 tasi) to'g'ri bo'lishi shart —
                  bitta to'g'ri javobli savolni "checkboxes" qilib yubormang, uni "buttons" qiling.
                  -> options: string[4], correctSet: number[] (uzunligi >= 2)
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

  // Manba matnida uchraydigan amaliy/mashq bo'limlari haqidagi qoida — ikkala
  // rejimda ham (qat'iy va "kengaytirilgan") bir xil amal qiladi.
  const practiceRule = `MUHIM: manba ichida "1-mashg'ulot", "2.1-mashg'ulot", "1-amaliy mashg'ulot", "Mashq",
"Topshiriq" kabi amaliy/mashq bo'limlari uchrasa — ularni butunlay E'TIBORSIZ qoldir:
ularning sarlavhasi ham, topshiriq matni ham, ichidagi qadamlar ham savolga aylanmasin
(masalan "2.1-mashg'ulot nima haqida?" degan savol yaratma). Bular haqiqiy bilim savoli
emas, mustaqil bajarish uchun topshiriqlar.
Faqat NAZARIY/tushuntirish qismidagi faktlar, ta'riflar va tushunchalar asosida,
o'zing yozgan haqiqiy savol matni bilan savol tuz.
Har bir savolni yuborishdan oldin o'zingga savol ber: "buni bilmagan o'quvchi bilganidan
ajralib turadimi?" — javob "yo'q" bo'lsa, o'sha savolni tashlab yubor.`;

  // opts.allowBeyond — manba juda qisqa bo'lib, so'ralgan son undan chiqmasa:
  // matn ASOSIY manba bo'lib qoladi, lekin yetmagan qismini shu matn mavzusi
  // doirasida (darslik darajasida) to'ldirishga ruxsat beriladi. Aks holda
  // qisqa bo'limda test butunlay tuzilmay qolardi.
  const grounding =
    opts.mode === 'topic'
      ? `Mavzu: "${opts.topic}". Shu mavzu bo'yicha aniq, tekshirilgan faktlarga asoslangan savollar tuz.
Mavzu tor bo'lsa ham (masalan bitta amaliy dars yoki bitta vosita nomi) so'ralgan sonni to'ldirish uchun
QAMROVNI KENGAYTIR: mavzudagi asosiy tushuncha/atamalarning ta'riflari, ular bilan bog'liq vositalar/usullar,
qo'llanilish sohalari, afzallik-kamchiliklari, o'xshash tushunchalar bilan taqqoslash haqida ham savol tuz —
faqat mavzu doirasidan (shu fan/dars mavzusidan) chetga chiqma.`
      : opts.allowBeyond
        ? `ASOSIY MANBA — pastda berilgan matn. Tartib qat'iy:
1) Avval manbadan MAKSIMAL darajada savol tuz: har bir ta'rif, atama, raqam, ism, sana,
   sabab-natija va misol alohida savol bo'lishi mumkin. Manbadan chiqadigan savollar
   ro'yxatning boshida turishi kerak.
2) Shundan keyin ham so'ralgan son to'lmasa — SHU matnning mavzusi va undagi atamalar
   doirasida, maktab darsligi darajasidagi qo'shimcha savollar tuzishga ruxsat.
   Mavzudan chetga chiqma, manbadagi ma'lumotga qarama-qarshi hech narsa yozma,
   o'ylab topilgan raqam/ism/sana ishlatma.

${practiceRule}`
        : `QAT'IY QOIDA: savollarni FAQAT quyida berilgan manba matnidan tuz.
Manbada YO'Q bo'lgan hech qanday fakt, son, ism yoki sanani ishlatma va o'zingdan to'qima.
Har bir savolning javobi manba matnida so'zma-so'z yoki bevosita mavjud bo'lishi shart.
So'ralgan sonni to'ldirish uchun manbani MAYDA bo'laklarga bo'lib chiq: har bir ta'rif,
atama, raqam, ism, sana, sabab-natija va misol alohida savolga aylanishi mumkin — bitta
faktdan turli tomondan (nima? qaysi? nima uchun?) so'rasang ham bo'ladi. Faqat manbada
BUTUNLAY yo'q narsani o'ylab topma. Manba juda qisqa bo'lsagina kam savol qaytar.

${practiceRule} Manbada faqat topshiriqlar bo'lib, nazariy qism bo'lmasa — savol
tuzmagan ma'qul, kam savol qaytar.`;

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

function normQ(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9а-яёʻʼ']+/gi, ' ')
    .trim();
}
// Model bir xil faktni har xil so'z bilan qayta so'rasa ham (masalan
// "Atamalarni moslashtiring" / "Atamalar va ta'riflarini moslashtiring")
// savol matni farq qilib, oddiy matn taqqoslash buni ushlab qololmaydi —
// shuning uchun asosiy MAZMUN (javob/juftliklar) bo'yicha taqqoslanadi. Bitta
// AI javobi ICHIDA ham (bir so'rovda bir xil savol bir necha marta) va turli
// so'rovlar orasida ham shu funksiya bilan dedup qilinadi.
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

function toQuestions(data, opts) {
  const out = [];
  const seenKeys = new Set();
  const list = Array.isArray(data.questions) ? data.questions : [];
  list.slice(0, 30).forEach((row) => {
    let r = row;
    if (PRACTICE_Q_RE.test(String(r.text || ''))) return;
    // Bitta so'rov ichida model ba'zan xuddi shu savolni (yoki bir xil
    // mazmundagi savolni) bir necha marta qaytaradi — shuni oldindan
    // filtrlaymiz, aks holda "generateFilled" ham yetarli son bor deb
    // to'ldirishga urinmay qolardi.
    const dupKey = dedupeKey(
      Object.assign({}, r, {
        type: ['buttons', 'checkboxes', 'reorder', 'range', 'type', 'info'].indexOf(r.type) >= 0 ? r.type : 'buttons'
      })
    );
    if (seenKeys.has(dupKey)) return;
    seenKeys.add(dupKey);
    let type = ['buttons', 'checkboxes', 'reorder', 'range', 'type', 'info'].indexOf(r.type) >= 0 ? r.type : 'buttons';
    // Tasdiqlash katakchasida (checkboxes) KAMIDA IKKI to'g'ri javob bo'lishi
    // shart. AI bittasini belgilagan bo'lsa yolg'on ikkinchi javob o'ylab
    // topmaymiz — bu aslida oddiy bir javobli savol, turini "buttons" ga
    // o'giramiz (o'quvchi chalg'imaydi, ball ham to'g'ri hisoblanadi).
    if (type === 'checkboxes') {
      const pre = Array.from(
        new Set((r.correctSet || []).map((n) => parseInt(n, 10)).filter((n) => n >= 0 && n < 4))
      );
      if (pre.length < 2) {
        type = 'buttons';
        r = Object.assign({}, r, { correct: pre.length ? pre[0] : 0 });
      }
    }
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
      // Bu yerga faqat kamida 2 ta to'g'ri javobi bor savol keladi (yuqorida
      // filtrlangan), lekin himoya sifatida yana tekshiramiz.
      q.correctSet = Array.from(new Set(set)).slice(0, q.options.length - 1);
      if (q.correctSet.length < 2) q.correctSet = [0, 1];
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
 * 10 so'raganda 2 ta) — yetmagan qismini qo'shimcha so'rov bilan to'ldiradi.
 * Ikkinchi so'rovda birinchi to'plamdagi savol matnlari "takrorlama" deb
 * beriladi, keyin mazmun bo'yicha dedup qilinadi.
 * Manba matn qisqa bo'lib, undan ko'proq savol chiqmasa — uchinchi so'rov
 * `allowBeyond` bilan yuboriladi: matn asos bo'lib qoladi, yetmagan qismi
 * shu mavzu doirasida to'ldiriladi (aks holda 10 ta so'ralganda 3 ta savollik
 * test chiqib qolardi).
 */
async function generateFilled(opts) {
  const out = await generate(opts);
  const want = opts.count || 0;
  if (out.questions.length >= want) return out;

  const merge = (extra) => {
    const seen = new Set(out.questions.map((q) => dedupeKey(q)));
    (extra.questions || []).forEach((q) => {
      const k = dedupeKey(q);
      if (seen.has(k) || out.questions.length >= want) return;
      seen.add(k);
      out.questions.push(q);
    });
    if (!out.final && extra.final) out.final = extra.final;
  };

  // 1-urinish: yana manbadan (qat'iy rejim), boshqa joylaridan.
  try {
    merge(
      await generate(
        Object.assign({}, opts, {
          count: want - out.questions.length,
          temperature: 0.6,
          variantNote:
            'Quyidagi savollar allaqachon tuzilgan — ularni TAKRORLAMA, manbaning boshqa ' +
            'joylaridan va boshqa faktlardan yana savol tuz:\n' +
            out.questions.map((q) => '- ' + q.text).join('\n')
        })
      )
    );
  } catch (e) {}

  // 2-urinish: manba tugagan bo'lsa — mavzu doirasida to'ldirish.
  // ("topic" rejimida — masalan kitobsiz "AI mavzu asosida" band — manba
  // umuman yo'q, shuning uchun "allowBeyond" ma'nosiz, lekin bu urinishning
  // O'ZINI o'tkazib yubormaymiz: aks holda birinchi so'rov kam savol
  // qaytarganda son butunlay to'ldirilmay qolardi.)
  if (out.questions.length < want) {
    try {
      merge(
        await generate(
          Object.assign({}, opts, {
            count: want - out.questions.length,
            temperature: 0.7,
            allowBeyond: true,
            variantNote:
              'Manbadan chiqadigan savollar allaqachon tuzilgan (pastda). Ularni TAKRORLAMA. ' +
              'Yetmagan savollarni shu manba MAVZUSI doirasida, darslik darajasida tuz:\n' +
              out.questions.map((q) => '- ' + q.text).join('\n')
          })
        )
      );
    } catch (e) {}
  }

  // 3-urinish: FAQAT "topic" rejimida (manba matni yo'q — "AI mavzu asosida"
  // band) va hamon yetmasa — mavzu odatda juda tor (bitta amaliy dars nomi)
  // bo'lgani uchun shu bosqichda model ANIQ QAMROVNI KENGAYTIRISHGA
  // undaladi (atamalar ta'rifi, taqqoslash, qo'llanilishi) — aks holda 2
  // urinishdan keyin ham 4-5 tadan narida savol chiqmay qolardi.
  if (out.questions.length < want && opts.mode === 'topic') {
    try {
      merge(
        await generate(
          Object.assign({}, opts, {
            count: want - out.questions.length,
            temperature: 0.85,
            variantNote:
              'Hali ham savol soni yetmayapti. Quyidagilar allaqachon tuzilgan — TAKRORLAMA:\n' +
              out.questions.map((q) => '- ' + q.text).join('\n') +
              '\nMavzudagi asosiy atama/tushunchalarning ANIQ TA\'RIFLARI, ular bilan bog\'liq ' +
              'boshqa vosita/usullar, qo\'llanilish sohalari va oddiy taqqoslashlar haqida ham ' +
              'savol tuz — mavzu doirasidan chiqmasdan, lekin savol shakllarini xilma-xil qil.'
          })
        )
      );
    } catch (e) {}
  }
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
// Individual testda 10 talik shablonning 7 sloti "buttons" — bankda shundan
// kamida shuncha noyob savol bo'lmasa qo'shimcha so'rov yuboriladi.
const MIN_BUTTONS = 8;
const BANK_ANGLES = [
  'Manbaning boshi va o\'rtasidagi asosiy faktlarga e\'tibor ber.',
  'Manbaning oxiri, undagi raqamlar, atamalar va aniq misollarga e\'tibor ber.'
];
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
  // Matn qisqa bo'lsa (masalan bir bandda 2-3 paragraf) 24 ta boshqa-boshqa
  // savol faqat undan chiqmaydi. Shunday holda birinchi so'rovdan boshlab
  // `allowBeyond` yoqiladi: matn ASOS bo'lib qoladi, undan maksimal savol
  // olinadi, yetmagani shu mavzu doirasida to'ldiriladi.
  const srcLen = src.mode === 'topic' ? 0 : String(src.text || '').trim().length;
  const shortSrc = src.mode !== 'topic' && srcLen < 1500;
  function bankOpts(i, extra) {
    return Object.assign(
      {
        mode: src.mode,
        text: src.text,
        topic: src.topic,
        count: BANK_COUNT,
        lang: lang || 'uz',
        types: ['buttons', 'checkboxes', 'type'],
        time: 20,
        temperature: 0.75,
        allowBeyond: shortSrc,
        variantNote:
          `Bu ${i + 1}-so'rov (${BANK_CALLS} tadan) — bitta mavzudan 2 xil variant tuzish uchun ` +
          'savollar banki yig\'ilyapti, shuning uchun boshqa so\'rov bilan bir xil yoki juda ' +
          'o\'xshash savol yozma. ' + (BANK_ANGLES[i] || '') +
          ' Savol turlari aralash bo\'lsin: kamida yarmi "buttons", qolganida "checkboxes" va "type" bo\'lsin.'
      },
      extra || {}
    );
  }
  const calls = BANK_ANGLES.slice(0, BANK_CALLS).map((angle, i) =>
    // Bir vaqtda hammasi yuborilsa API tezlik chegarasiga tegib qolishi
    // mumkin — so'rovlar bir oz siljitib yuboriladi.
    delay(i * 250).then(() => generateBankCall(bankOpts(i)))
  );
  const results = await Promise.allSettled(calls);
  const bank = { buttons: [], checkboxes: [], type: [], match: [] };
  const seen = new Set();
  const errors = [];
  function collect(value) {
    let added = 0;
    (value.questions || []).forEach((q) => {
      const key = dedupeKey(q);
      if (seen.has(key)) return;
      seen.add(key);
      if (bank[q.type]) {
        bank[q.type].push(q);
        added++;
      }
    });
    if (value.final) {
      const key = dedupeKey(value.final);
      if (!seen.has(key)) {
        seen.add(key);
        bank.match.push(value.final);
        added++;
      }
    }
    return added;
  }
  results.forEach((r) => {
    if (r.status !== 'fulfilled') {
      errors.push(String((r.reason && r.reason.message) || 'xato').slice(0, 120));
      return;
    }
    collect(r.value);
  });

  // Manba qisqa bo'lsa (yoki AI kam savol qaytarsa) bank individual test uchun
  // yetmaydi: 10 talik shablonda 7 slot "buttons". Bunday holda testni bekor
  // qilmaymiz — matnni ASOS qilib, yetmagan savollarni shu mavzu doirasida
  // to'ldiramiz (allowBeyond). Manbadan chiqqan savollar bankda qoladi.
  const asked = []
    .concat(bank.buttons, bank.checkboxes, bank.type)
    .map((q) => '- ' + q.text)
    .join('\n');
  if (bank.buttons.length < MIN_BUTTONS || !bank.type.length || !bank.checkboxes.length) {
    try {
      const more = await generateBankCall(
        bankOpts(0, {
          count: BANK_COUNT,
          temperature: 0.8,
          allowBeyond: src.mode !== 'topic',
          variantNote:
            'Savollar banki to\'ldirilyapti. Quyidagi savollar allaqachon bor — ularni ' +
            'TAKRORLAMA:\n' + asked +
            '\nAvval manbadagi qolgan faktlardan, keyin shu mavzu doirasida (darslik ' +
            'darajasida) yana savol tuz. Kamida yarmi "buttons", qolganida "checkboxes" va "type".'
        })
      );
      collect(more);
    } catch (e) {
      errors.push(String(e.message || 'xato').slice(0, 120));
    }
  }

  // Aralash so'rovda AI ko'pincha faqat "buttons" qaytaradi (ayniqsa kitobsiz
  // "mavzu" rejimida, tor mavzularda) — natijada "checkboxes"/"type" bo'sh
  // qolib, individual test shablonidan o'sha slot butunlay TUSHIB QOLADI
  // (10 ta so'ralganda 9 yoki kamroq savol chiqishi shundan). Shuning uchun
  // hamon bo'sh bo'lgan turlar uchun MAJBURIY, faqat o'sha turdan so'rov
  // yuboriladi — aralash so'rovga qaraganda ancha ishonchli.
  //
  // "checkboxes" uchun alohida qiyinchilik bor: tor/faktik mavzularda AI
  // "kamida 2 ta to'g'ri" talabini bajarolmay, faqat 1 tasini to'g'ri
  // belgilab yuboradi (shunda toQuestions() uni "buttons"ga tushiradi va
  // bank baribir bo'sh qolaveradi). Shuning uchun bu turga ANIQ NAMUNA
  // (ro'yxatlash/toifalash savoli — bunda tabiiy ravishda bir nechta
  // to'g'ri javob bo'ladi) beriladi va, hamon bo'sh qolsa, yana bir marta
  // (boshqacha so'z bilan) qayta so'raladi.
  const CHECKBOX_HINT =
    'MUHIM NAMUNA: "checkboxes" uchun RO\'YXATLASH/TOIFALASH shaklidagi savol tuz — masalan ' +
    '"Quyidagilardan qaysilari [shu mavzuga oid narsa/tushuncha/vosita] hisoblanadi?" kabi, va 4 ' +
    'variantdan ANIQ 2 yoki 3 tasi to\'g\'ri (haqiqatan shu toifaga tegishli), qolgani esa aniq ' +
    'boshqa toifadan bo\'lsin. Bitta to\'g\'ri javobli savol YUBORMA — bu shart.';

  // MUHIM: bu so'rovlar KETMA-KET emas, PARALLEL yuboriladi — aks holda
  // (avvalgi versiyada bo'lgani kabi) har biri alohida AI chaqiruvi bo'lgani
  // uchun umumiy kutish vaqti bir necha barobar cho'zilib, foydalanuvchi
  // 100+ soniya kutishga majbur bo'lgan edi. Faqat BITTA urinish — hamon
  // bo'sh qolsa, qbank.js'dagi zaxira mexanizmi (bo'sh slotni "buttons"ga
  // almashtirish) baribir savollar sonini to'g'ri saqlab qoladi.
  const missingTypes = ['checkboxes', 'type'].filter((t) => !bank[t].length);
  if (missingTypes.length) {
    const asked2 = [].concat(bank.buttons, bank.checkboxes, bank.type).map((q) => '- ' + q.text).join('\n');
    const forceResults = await Promise.allSettled(
      missingTypes.map((t, i) =>
        delay(i * 200).then(() =>
          generateBankCall(
            bankOpts(0, {
              count: 6,
              types: [t],
              temperature: 0.85,
              allowBeyond: true,
              variantNote:
                'Faqat "' + t + '" turidagi savollar kerak (boshqa tur emas). ' +
                (t === 'checkboxes' ? CHECKBOX_HINT + ' ' : '') +
                'Quyidagilarni TAKRORLAMA:\n' + asked2
            })
          )
        )
      )
    );
    forceResults.forEach((r) => {
      if (r.status === 'fulfilled') collect(r.value);
      else errors.push(String((r.reason && r.reason.message) || 'xato').slice(0, 120));
    });
  }

  const hasContent = Object.keys(bank).some((k) => bank[k].length);
  if (!hasContent) {
    const err = new Error('bank_empty');
    err.detail = errors.length ? errors.join(' | ') : 'AI savol qaytarmadi';
    throw err;
  }
  return bank;
}

module.exports = {
  generate,
  generateFilled,
  generateIndividualBank,
  providerInfo: () => ({ provider: config.ai.provider, enabled: config.ai.enabled, pdfNative: config.ai.supportsPdfNative })
};
