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
SO'RALGAN SONNI TO'LIQ TUZISH SHART — buni kam qaytarish oson yo'l, lekin noto'g'ri.
Manbani MAYDA bo'laklarga bo'lib chiq: har bir ta'rif, atama, raqam, ism, sana,
sabab-natija, misol, jadval/ro'yxat elementi — barchasi alohida savolga aylanadi;
bitta faktdan turli tomondan (nima? qaysi? nima uchun? qanday?) bir necha savol
tuzish ham to'liq ruxsat etilgan va kutiladi. "Manba qisqa" degan bahona bilan
so'ralgandan kamroq qaytarma — sinab ko'rmasdan kam deb hukm qilma. Faqat manbada
BUTUNLAY yo'q narsani o'ylab topma.

${practiceRule} Manbada chindan ham FAQAT topshiriqlar bo'lib (nazariy qism sira
yo'q) va yuqoridagi usul bilan ham son to'lmasa — shundagina kamroq qaytar, aks
holda bu oxirgi chora, birinchi tanlov emas.`;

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
// Individual (har o'quvchiga har xil) test uchun bitta kitob matnidan AI
// so'rovi orqali FAQAT "buttons" turidagi savollar banki yig'iladi.
// "checkboxes"/"type"/"match" (8/9/10-slot) AI'dan SO'RALMAYDI — ular shu
// bankdagi "buttons" savollaridan MAHALLIY (kodda, qarang deriveCheckbox/
// deriveType/deriveMatchFromButtons) yasaladi. Barcha o'quvchiga BIR XIL
// savollar beriladi (qarang js/qbank.js — VARIANT_COUNT=1), faqat javob
// joylashuvi har biriga alohida aralashtiriladi — shuning uchun bankda
// bitta 10 talik to'plamga yetarli "buttons" savoli bo'lsa kifoya.
// Oldin har xil tur uchun bir necha alohida AI so'rovi yuborilardi (2 ta
// kontent-variant + checkbox/type uchun majburiy qo'shimcha so'rovlar) —
// bu sekin va ko'pincha muvaffaqiyatsiz edi. Endi BITTA oddiy so'rov yetarli.
const BANK_CALLS = 1;
const BANK_COUNT = 12;
// Individual testda 10 talik shablonning 7 sloti "buttons" — bankda shundan
// kamida shuncha noyob savol bo'lmasa qo'shimcha so'rov yuboriladi.
const MIN_BUTTONS = 7;
const BANK_ANGLES = ['Manbadagi asosiy faktlar, atamalar va aniq misollarga e\'tibor ber.'];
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

// 8-slot (checkboxes): 2 ta "buttons" savolining to'g'ri javoblarini bitta
// "qaysilari to'g'ri?" savoliga birlashtiradi — ikkalasi ham to'g'ri
// belgilanadi, qolgan 2 variant esa o'sha ikki savolning noto'g'ri
// javoblaridan olinadi. bank.checkboxes bo'sh bo'lsagina ishlaydi.
function deriveCheckboxFromButtons(bank) {
  if (bank.checkboxes.length || bank.buttons.length < 2) return;
  const a = bank.buttons[0];
  const b = bank.buttons[1];
  const correctA = a.options[a.correct];
  const correctB = b.options[b.correct];
  const wrongA = a.options.filter((_, i) => i !== a.correct)[0];
  const wrongB = b.options.filter((_, i) => i !== b.correct)[0];
  const options = [correctA, correctB, wrongA, wrongB].filter((s) => s && s !== '—');
  if (options.length < 3) return;
  bank.checkboxes.push({
    type: 'checkboxes',
    text: "Quyidagilardan qaysilari to'g'ri javob?",
    options: options,
    correctSet: [0, 1],
    explain: ''
  });
}

// 9-slot (type/yozib javob berish): "buttons" savollari orasidan to'g'ri
// javobi TABIIY ravishda bitta so'z bo'lganini tanlab, xuddi shu savolni
// "yozib javob berish"ga aylantiradi (variantlarsiz, javobi o'sha so'z).
// Bunday nomzod topilmasa hech narsa qo'shmaydi — qbank.js bo'sh slotni
// avtomatik "buttons"ga almashtiradi.
function deriveTypeFromButtons(bank) {
  if (bank.type.length) return;
  const cand = bank.buttons.find((q) => {
    const correct = String(q.options[q.correct] || '').trim();
    return correct && oneWord(correct) === correct;
  });
  if (!cand) return;
  bank.type.push({
    type: 'type',
    text: cand.text,
    answer: cand.options[cand.correct],
    accept: [],
    explain: cand.explain || ''
  });
}

// 10-slot (match/moslashtirish): "buttons" savollarining o'zini (savol
// matni) to'g'ri javobi bilan juftlab, "savolni javobiga bog'lang"
// moslashtirish yasaydi — takrorlash/mustahkamlash roli o'ynaydi.
function deriveMatchFromButtons(bank) {
  if (bank.match.length || bank.buttons.length < 2) return;
  const pairs = bank.buttons
    .slice(0, 4)
    .map((q) => ({ left: q.text, right: q.options[q.correct] }))
    .filter((p) => p.left && p.right);
  if (pairs.length < 2) return;
  bank.match.push({ type: 'match', text: "Savollarni to'g'ri javoblari bilan moslang", pairs: pairs });
}

// `source` — { mode: 'text', text } (kitob/matn — faqat shu matndan) yoki
// { mode: 'topic', topic } (erkin mavzu — model o'z bilimidan foydalanadi).
async function generateIndividualBank(source, lang) {
  const src = typeof source === 'string' ? { mode: 'text', text: source } : source || {};
  function bankOpts(i, extra) {
    return Object.assign(
      {
        mode: src.mode,
        text: src.text,
        topic: src.topic,
        count: BANK_COUNT,
        lang: lang || 'uz',
        // FAQAT "buttons" so'raladi — bu eng sodda va AI eng ishonchli
        // bajaradigan tur. "checkboxes"/"type"/"match" endi AI'dan emas,
        // shu bankdan MAHALLIY (deriveChecklist/deriveType/deriveMatch)
        // yasaladi — natijada bitta oddiy so'rov yetarli bo'ladi.
        types: ['buttons'],
        time: 20,
        temperature: 0.75,
        // Individual testda (fixed testdan farqli) foydalanuvchi bilan
        // kelishilgan: manba yetmasa AI shu mavzu doirasida o'z bilimidan
        // to'ldirishi mumkin — shuning uchun BIRINCHI so'rovdanoq ruxsat
        // berilgan (oldin faqat "qisqa" matnda yoqilardi, boshqalarida
        // qat'iy rejimda kam savol qaytib, 2-3 ta qo'shimcha ketma-ket
        // so'rovga majbur qilardi — bu 100+ soniyagacha kutishga olib
        // kelardi). Bir so'rovda ko'proq ehtimol bilan yetarli son chiqishi
        // uchun umuman butun bank shu tarzda so'raladi.
        allowBeyond: true,
        variantNote: 'Bitta mavzudan individual test uchun savollar banki yig\'ilyapti. ' + (BANK_ANGLES[0] || '')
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
  if (bank.buttons.length < MIN_BUTTONS) {
    const asked = bank.buttons.map((q) => '- ' + q.text).join('\n');
    try {
      const more = await generateBankCall(
        bankOpts(0, {
          count: BANK_COUNT,
          temperature: 0.8,
          allowBeyond: true,
          variantNote:
            'Savollar banki to\'ldirilyapti. Quyidagi savollar allaqachon bor — ularni ' +
            'TAKRORLAMA:\n' + asked +
            '\nAvval manbadagi qolgan faktlardan, keyin shu mavzu doirasida (darslik ' +
            'darajasida) yana savol tuz.'
        })
      );
      collect(more);
    } catch (e) {
      errors.push(String(e.message || 'xato').slice(0, 120));
    }
  }

  // Hamon yetmasa (masalan Yillik reja'dagi qisqa bet oralig'i — manbada
  // atigi 2-3 ta faktdan savol chiqadi): endi manba bilan cheklanmasdan,
  // shu MAVZU haqida AI o'z bilimidan ORIGINAL, sifatli savollar tuzadi
  // (darslik darajasida, manbadagi faktlarga zid bo'lmasin). Bank hech
  // qachon "juda kam" holda qolib ketmasligi uchun oxirgi zaxira bosqichi.
  if (bank.buttons.length < MIN_BUTTONS) {
    const asked2 = bank.buttons.map((q) => '- ' + q.text).join('\n');
    // "topic" rejimida mavzu nomi bor; "text" rejimida (Yillik reja/Kitobdan/
    // Matn) odatda dars nomi (src.title) beriladi — bo'lmasa matnning o'zidan
    // qisqa mavzu taxmin qilinadi (birinchi gap), aks holda umuman savol
    // tuzib bo'lmaydi.
    const topic =
      src.mode === 'topic'
        ? src.topic
        : src.title || String(src.text || '').trim().split(/[.!?\n]/)[0].slice(0, 80) || 'mavzu';
    try {
      const more2 = await generateBankCall(
        Object.assign(bankOpts(0), {
          mode: 'topic',
          topic: topic,
          count: BANK_COUNT,
          temperature: 0.85,
          allowBeyond: true,
          variantNote:
            'Manbada yetarli fakt yo\'q edi, shuning uchun endi shu MAVZU bo\'yicha o\'z bilimingdan ' +
            'ORIGINAL, sifatli, aniq va tekshirilgan savollar tuz (darslik darajasida). Quyidagilarni ' +
            'TAKRORLAMA:\n' + asked2
        })
      );
      collect(more2);
    } catch (e) {
      errors.push(String(e.message || 'xato').slice(0, 120));
    }
  }

  // 8/9/10-slotlar (checkboxes/type/match) endi AI'dan ALOHIDA so'ralmaydi —
  // shu "buttons" bankidan MAHALLIY (kodda) yasaladi. Sabab: bu turlar uchun
  // alohida "majburiy" AI so'rovlari ko'pincha muvaffaqiyatsiz yoki juda sekin
  // bo'lardi (foydalanuvchi 100+ soniya kutib, baribir bo'sh qolardi). Endi
  // faqat "buttons" so'raladi (eng sodda, eng ishonchli tur) — 8/9/10 o'sha
  // savollardan qayta ishlanadi. Bu bir xil savol/javobning boshqa shaklda
  // qaytarilishi — o'quvchi uchun takror, ya'ni mustahkamlash bo'ladi.
  deriveCheckboxFromButtons(bank);
  deriveTypeFromButtons(bank);
  deriveMatchFromButtons(bank);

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
