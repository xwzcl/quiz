'use strict';
/* =========================================================================
   AI orqali savol yaratish.
   Uch manba: mavzu (topic), matn (text), PDF hujjat.
   Matn/PDF bo'lsa — model FAQAT o'sha manbadagi ma'lumotdan foydalanadi.
   ========================================================================= */

const config = require('./config');
const QT = require('../js/qtypes');
const QB = require('../js/qbank');
const { GoogleGenAI } = require('@google/genai');

const LANGS = {
  uz: "o'zbek tilida (lotin yozuvida)",
  ru: 'на русском языке',
  en: 'in English'
};

const TYPE_HELP = `
Savol turlari (har biri uchun maydonlar):
- "buttons"     : 4 ta variant, bitta to'g'ri. -> options: string[4], correct: 0..3,
                  correctText: to'g'ri variantning ANIQ matni (options ichidan so'zma-so'z ko'chirilgan,
                  "correct" indeksi bilan ZID bo'lmasin — ikkalasi bir xil variantga ishora qilsin).
- "checkboxes"  : 4 ta variant, MAJBURIY: kamida 2 tasi (2 yoki 3 tasi) to'g'ri bo'lishi shart —
                  bitta to'g'ri javobli savolni "checkboxes" qilib yubormang, uni "buttons" qiling.
                  -> options: string[4], correctSet: number[] (uzunligi >= 2),
                  correctSetText: to'g'ri variantlarning ANIQ matnlari (options ichidan so'zma-so'z,
                  "correctSet" bilan bir xil variantlarga ishora qilsin).
- "reorder"     : 4 element, TO'G'RI TARTIBDA. -> items: string[4]
- "range"       : son taxmin qilish. -> min, max, answer, tolerance (answer manbadagi aniq son bo'lsin)
- "type"        : javobni yozish. Javob AYNAN BITTA SO'Z bo'lishi shart: bo'shliqsiz, tire (-) belgisisiz,
                  ikki so'zli yoki qo'shma so'z bo'lmasin. Mavzuga oid inglizcha sohaviy termin bo'lsa
                  (masalan "Sharpen", "Timeline", "Crop", "Cloning", "Render"), javob aynan shu inglizcha termin bo'lsin.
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
          correctText: { type: 'string' },
          correctSet: { type: 'array', items: { type: 'integer' } },
          correctSetText: { type: 'array', items: { type: 'string' } },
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

  // Kitob sahifasi matnida ko'pincha bob/bo'lim nomi HAR BETDA qaytariladigan
  // "yugurik sarlavha" (running header) sifatida chiqib turadi (masalan
  // "1 Maqsadli dasturlash" — bu butun bobning umumiy nomi, aynan shu dars
  // mavzusi emas). AI'ga aniq dars nomi (title/topic) berilgan bo'lsa, shuni
  // ta'kidlab qo'yamiz — aks holda AI matn boshidagi umumiy bob sarlavhasiga
  // chalg'ib, dars mavzusiga aloqasi kam umumiy savollar tuzib qo'yishi mumkin
  // (masalan aniq "To'qnashuvlar" dars matnidan "Maqsadli dasturlash" haqida
  // umumiy savol tuzib yuborish).
  const lessonTitle = opts.mode !== 'topic' ? String(opts.title || '').trim() : '';
  const topicAnchor = lessonTitle
    ? `MUHIM: bu matn ANIQ "${lessonTitle}" darsiga tegishli. Matn boshida yoki ichida bobning UMUMIY
nomi (masalan fan/bob sarlavhasi, har sahifada qaytarilishi mumkin) uchrasa — bunga chalg'ima,
savollarni FAQAT "${lessonTitle}" mavzusining o'ziga (matndagi tegishli qism) qattiq bog'la.\n\n`
    : '';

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
        ? `${topicAnchor}ASOSIY MANBA — pastda berilgan matn. Tartib qat'iy:
1) Avval manbadan MAKSIMAL darajada savol tuz: har bir ta'rif, atama, raqam, ism, sana,
   sabab-natija va misol alohida savol bo'lishi mumkin. Manbadan chiqadigan savollar
   ro'yxatning boshida turishi kerak.
2) Shundan keyin ham so'ralgan son to'lmasa — SHU matnning mavzusi va undagi atamalar
   doirasida, maktab darsligi darajasidagi qo'shimcha savollar tuzishga ruxsat.
   Mavzudan chetga chiqma, manbadagi ma'lumotga qarama-qarshi hech narsa yozma,
   o'ylab topilgan raqam/ism/sana ishlatma.

${practiceRule}`
        : `${topicAnchor}QAT'IY QOIDA: savollarni FAQAT quyida berilgan manba matnidan tuz.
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
- SAVOL MATNI: qisqa, aniq va lo'nda — AYNAN 1 TA SAVOL GAPI (100 belgidan oshmasin).
  Haqiqiy mazmunli test savoli shaklida (nima? qaysi? qanday? kabi) — bo'lim sarlavhasini shunchaki ko'chirib yozma.
  Agar savolda dasturiy ta'minot yoki soha atamasi inglizcha bo'lsa (masalan "Sharpen", "Timeline", "Crop", "Layer"),
  uni savol ichida tabiiy 1 marta ishlat — HECH QACHON atamani o'ziga o'zi qavsda takrorlama
  ("Sharpen (Sharpen)" kabi xatoga aslo yo'l qo'yilmasin).
- JAVOB VARIANTLARI (options):
  1) QISQA VA LO'NDA: har bir variant 1 tadan 3 tagacha so'z (maksimum 4 so'z) bo'lsin, toki o'quvchi
     20 soniyalik vaqt ichida barcha 4 variantni oson va tez o'qib, o'ylab ulgursin.
  2) MA'NOLI VA ANIQ: qisqa bo'lsin deb ma'nosiz so'zga aylanmasin — haqiqiy test varianti kabi aniq ma'no bersin.
  3) ENG MUHIM QOIDA — JAVOBNI FOSh QILMASLIK:
     - Variantlar ichiga (ayniqsa to'g'ri javobga) savol matnidagi so'zni yoki mavzu atamasini qavsda
       qo'shib yozish (masalan "... (Kinoposter)", "... (Sharpen)", "... (Titr)") MUTLAQO TAQIQLANADI!
     - 4 ta variantning hammasi bir xil uslubda va yaqin uzunlikda bo'lsin.
     - To'g'ri javob uzunligi, qavslari yoki tuzilishi bilan boshqa variantlardan ajralib turib,
       o'zini sira fosh qilmasin! "hammasi to'g'ri" kabi variantlar bo'lmasin.
  4) Noto'g'ri variantlar ham ishonarli va mavzuga mos bo'lsin.
- SOHAVIY VA INGLIZCHA ATAMALAR (MAJBURIY):
  IT, dasturlash, kompyuter grafikasi, ma'lumotlar bazasi, sun'iy intellekt, tarmoq va texnik mavzularda
  (masalan Data Mining, Big Data, Photoshop, Python, Scratch, Web, Algoritm va h.k.) mavzuning
  asosiy xalqaro INGLIZCHA ATAMALARI (masalan "Dataset", "Clustering", "Storage", "Volume", "Mining", "Layer", "Render", "Keyframe", "Filter")
  savol matnida yoki javob variantlarida MAJBURIY ISHTIROK ETISHI SHART!
  O'quvchi bu atamalarni bilishi kerak. Masalan:
  * Savolda inglizcha atama berilib, vazifasi so'ralishi mumkin ("Big Data tushunchasidagi 3V modeliga nimalar kiradi?", "Data Mining jarayonida Clustering qanday vazifa bajaradi?").
  * Yoki savolda vazifa berilib, variantlarda toza inglizcha atamalar bo'lishi mumkin ("Katta ma'lumotlar to'plami nima deyiladi?" -> Dataset).
- JAVOB YOZISH ("type" turi):
  Agar ruxsat etilgan turlar orasida "type" bo'lsa (yoki mavzuda inglizcha terminlar bo'lsa),
  kamida bitta savol "type" shaklida bo'lib, uning to'g'ri javobi (answerText) AYNAN BITTA INGLIZCHA ATAMA
  (masalan: "Dataset", "Clustering", "Storage", "Volume", "Mining", "Layer") bo'lishi shart!
- Har bir savolni yozgandan keyin to'g'ri javobni O'ZING IKKI MARTA TEKSHIR — xato yoki noaniq
  savol/javob qo'ymaslikka alohida e'tibor ber. Bu maktab o'quvchilari uchun, xato ma'lumot
  berish mumkin emas.
- "buttons"/"checkboxes" uchun "correct"/"correctSet" (INDEKS) va "correctText"/"correctSetText"
  (MATN) albatta BIR XIL variant(lar)ga ishora qilishi shart — indeksni yozib bo'lgach, o'sha
  indeksdagi "options" elementi haqiqatan ham to'g'ri javob ekanini yana bir bor o'qib tekshir
  (masalan "kompyuterning asosiy ICHKI qurilmasi" kabi savolda tashqi qurilmani, yoki "TASHQI
  qurilma" so'ralganda ichki qurilmani to'g'ri deb belgilash — KECHIRILMAYDIGAN XATO).
- JUFT/QARAMA-QARSHI TUSHUNCHALARNI ALMASHTIRIB YUBORISH — ALOHIDA keng tarqalgan xato turi:
  ko'p sohaviy atamalar juft-juft (bir-biriga yaqin, lekin farqli) keladi — masalan jadval
  QATORI vs USTUNI (Yozuv/Record vs Maydon/Field), tarmoqda LOKAL qurilmalarni ulovchi vosita
  vs turli tarmoqlarni ulovchi vosita (Kommutator/Switch vs Marshrutizator/Router), ovozni
  ASTA-SEKIN o'tkazish effekti vs ovoz balandligini oddiy pasaytirish (Fade/Krossfeyd vs shunchaki
  "pasaytirish"). Bunday juftlik uchraganda ikkalasini ALOHIDA-ALOHIDA aniq ta'riflab, savol aynan
  QAYSI biriga tegishli ekanini so'zma-so'z o'qib, ADASHTIRMAY to'g'ri javobni belgila — bu turdagi
  almashtirib yuborish xatosi boshqalarga qaraganda ko'proq uchraydi, shuning uchun alohida ehtiyot bo'l.
- "explain" maydoniga to'g'ri javob nega to'g'riligini bir jumlada yoz.
- Raqam, sana va ism/atama ANIQLIGI: manbada aniq son, sana yoki nom uchrasa (masalan "128 MB", "1995-yil",
  "Blez Paskal"), savol/javobda ANIQ SHU qiymatni so'zma-so'z ishlat — yaxlitlama, taxminiy yozma va
  o'zingdan boshqa son/sana/ism to'qima.
- Qiyinlik balansi: savollar orasida juda oddiy (bir so'zga qarab topiladigan) va biroz o'ylashni talab
  qiladigan savollarni aralashtir — lekin "chalg'ituvchi"lik hech qachon noaniqlik yoki noto'g'rilik
  hisobiga bo'lmasin (variant hamon aniq to'g'ri yoki aniq noto'g'ri bo'lishi shart).
- Savollarni yozishdan oldin, ICHINGDA (javobga chiqarmasdan) matndagi asosiy atama/tushunchalarning
  har biriga BITTA aniq ta'rif/xossa belgilab ol — keyingi barcha savol va "final" juftliklarni FAQAT
  shu bitta ta'rifga tayanib yoz (bu quyidagi ICHKI IZCHILLIK qoidasini amalda ta'minlash usuli).
- Oxirida MAJBURIY: "final" obyekti — aynan 4 ta juftlik (pairs) bo'lgan moslashtirish savoli.
  Juftliklar ham ${opts.mode === 'topic' ? 'mavzuga' : 'manba matniga'} asoslangan bo'lsin (masalan: atama -> ta'rif, sana -> voqea).
  "final" tayyor bo'lgach, HAR BIR juftlikni alohida savol sifatida o'qib chiq: "left" va "right" haqiqatan
  ham bir-biriga mos keladimi va boshqa savollardagi faktlarga ZID emasmi — shu qism aynan eng ko'p xato
  chiqargan joy, shuning uchun alohida diqqat talab qiladi.

ICHKI IZCHILLIK (MUHIM, tez-tez uchraydigan xato): butun testda (barcha "questions" + "final" birga) bitta
atama/tushuncha FAQAT BITTA ma'noda ishlatilishi shart. Barcha savollarni yozib bo'lgach, oxirida o'zingga
tekshiruv o'tkaz: "Agar shu testdagi ikkita savol bitta atama haqida gapirsa, ular BIR-BIRIGA ZID
JAVOB BERMAYAPTIMI?" — masalan bitta savolda "X klip sokin boshlanib balandlashadi" deb yozib, keyingi
savolda yoki "final" moslashtirishda xuddi shu "X klip" ni "baland boshlanib pasayadi" deb yozish —
KECHIRILMAYDIGAN XATO (ikkalasi bir vaqtda to'g'ri bo'la olmaydi). Xuddi shunday: bitta savolda biror
amalning maqsadini bir xil tushuntirib, boshqa savolda (yoki moslashtirishda) TESKARI maqsad yozish ham
shu xatoning bir turi. Har bir atama/tushunchaning ta'rifi/xossasi test davomida FAQAT bitta, o'zaro mos
keladigan tarzda takrorlanishi kerak.

Javobni FAQAT JSON obyekt sifatida qaytar, hech qanday izoh yoki markdown bo'lmasin.`;
}

/* ------------------------------------------------------------- provayderlar */

// Savol soniga qarab chiqish tokeni chegarasi — navoiy-ai.uz'dagi shu
// formuladan olingan (300-2200 oralig'i). Bu ikki narsani ta'minlaydi:
// (1) model javobni o'rtada "kesib" qo'ymaydi (juda kam maxOutputTokens
// bilan uzun JSON massiv yozib ulgurmay qolishi mumkin edi), (2) xarajat
// nazoratda qoladi (cheksiz emas).
// THINKING_BUFFER — "thinkingLevel: medium" bilan model javobni yozishdan
// oldin ancha token sarflab "o'ylaydi", va bu tokenlar ham xuddi shu
// "maxOutputTokens" chegarasidan joy egallaydi. Bu buferni qo'shmasak,
// fikrlash asosiy JSON javobning joyini yeb, javob o'rtada kesilib
// qolardi ("bad_json" xatosi — aynan shu sabab bilan bir marta chiqqan edi).
const THINKING_BUFFER = 3000;

function maxTokensFor(count) {
  const n = Math.max(1, Math.min(20, parseInt(count, 10) || 6));
  return Math.max(300, Math.min(2200, n * 180 + 300)) + THINKING_BUFFER;
}

// Rasmiy Google GenAI SDK mijozlari ro'yxati (barcha kalitlar bilan)
function getGeminiClients() {
  const raw = process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || (config.ai && config.ai.gemini && config.ai.gemini.key) || '';
  const keys = raw.split(',').map((k) => k.trim()).filter(Boolean);
  return keys.map((key) => new GoogleGenAI({ apiKey: key }));
}

// SDK orqali navbatma-navbat (ko'p kalitli) so'rov yuborish
async function requestGeminiSDK(contents, genConfig) {
  const clients = getGeminiClients();
  if (!clients.length) throw new Error('ai_not_configured');
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

  const n = clients.length;
  const start = Math.floor(Math.random() * n);
  let lastErr = null;

  for (let step = 0; step < n; step++) {
    const idx = (start + step) % n;
    const ai = clients[idx];

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model: model,
          contents: contents,
          config: genConfig
        });

        const text = response.text || '';
        if (!text) throw new Error('gemini_empty');
        return text;
      } catch (err) {
        lastErr = err;
        const msg = String(err.message || '').toLowerCase();
        console.warn(`GEMINI SDK: kalit #${idx + 1}/${n} xato berdi (${err.message}). Keyingisiga o'tilmoqda...`);
        if (msg.includes('429') || msg.includes('503') || msg.includes('500') || msg.includes('resource_exhausted') || msg.includes('unavailable')) {
          await delay(1200);
          continue;
        }
        break;
      }
    }
  }
  throw lastErr || new Error('gemini_failed');
}

async function callGemini(prompt, source, temperature, count) {
  const parts = [{ text: prompt }];
  if (source && source.text) parts.push({ text: '\n\n--- MANBA MATN BOSHI ---\n' + source.text + '\n--- MANBA MATN OXIRI ---' });
  if (source && source.pdf) {
    parts.push({ inlineData: { mimeType: 'application/pdf', data: source.pdf } });
    parts.push({ text: '\nYuqoridagi PDF hujjat — yagona manba. Faqat undagi ma\'lumotdan foydalan.' });
  }

  return await requestGeminiSDK(
    [{ role: 'user', parts: parts }],
    {
      temperature: temperature != null ? temperature : (source ? 0.35 : 0.8),
      responseMimeType: 'application/json',
      responseSchema: SCHEMA,
      maxOutputTokens: maxTokensFor(count),
      thinkingConfig: { thinkingLevel: 'medium' }
    }
  );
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

/* Manba juda tor/qisqa bo'lsa (masalan nazariyasi kam "amaliy mashg'ulot"
   mavzusi) AI ba'zan mazmunsiz NAMUNA matn qaytaradi — "Atama 1", "Ta'rif 2",
   "Termin 3" kabi bitta so'z + raqamdan iborat, hech qanday haqiqiy bilim
   bermaydigan savol/variant. Bunday matndan yasalgan "moslashtirish" ham
   "Atama 1 → Ta'rif 1" kabi ma'nosiz chiqib qolardi — shuning uchun bunday
   matn (savol matni ham, to'g'ri javob varianti ham) butunlay rad etiladi. */
const GENERIC_PLACEHOLDER_RE = /^[\p{L}ʼ'`ʻ]{2,20}\s*\d{1,3}\.?$/u;
function looksGenericPlaceholder(s) {
  return GENERIC_PLACEHOLDER_RE.test(String(s || '').trim());
}

function normQ(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9а-яёʻʼ']+/gi, ' ')
    .trim();
}

// Savol matnini tozalash: "Sharpen (Sharpen)" kabi o'z-o'zini qavsda takrorlashni tozalaydi
function cleanQuestionText(text) {
  let s = String(text || '').trim().slice(0, 300);
  // O'z-o'zini qavsda takrorlash: "Sharpen (Sharpen)" -> "Sharpen"
  s = s.replace(/\b([\p{L}0-9ʼ'ʻ]+)\s*\(\1\)/gui, '$1');
  return s;
}

// Variant matnini tozalash: fosh qiluvchi "(Kinoposter)", "(Sharpen)" kabi qavslarni yo'qotadi
function cleanOptionText(opt, qText) {
  let s = String(opt || '').trim();
  // Variant oxirida qavs ichida so'z bo'lsa: masalan "Kompozitsiya... (Kinoposter)"
  s = s.replace(/\s*\(([\p{L}0-9ʼ'ʻ\s]{2,30})\)\s*$/u, (match, inside) => {
    const insideNorm = inside.toLowerCase().trim();
    const qNorm = (qText || '').toLowerCase();
    // Agar qavs ichidagi so'z savolda uchrasa yoki qisqa atama bo'lsa, qavsni olib tashlaymiz
    if (qNorm.includes(insideNorm) || insideNorm.length <= 15) {
      return '';
    }
    return match;
  });
  return s.trim();
}
// MUHIM: avval bu yerda FAQAT javob (masalan "buttons" uchun to'g'ri
// variant matni) solishtirilardi, savol matni umuman hisobga olinmasdi.
// Bu tor/atama-asosli mavzularda (masalan bir nechta savolning to'g'ri
// javobi bir xil "Titr"/"Subtitr" kabi atama bo'lsa) butunlay TURLI,
// haqiqiy savollarni "bir xil" deb hisoblab, birinchisidan boshqasini
// o'chirib tashlardi — savol banki 7-10 ta bo'lishi kerak bo'lsa ham,
// dedup o'zi 2-3 taga tushirib qo'yardi. Shuning uchun endi savol MATNI
// ham kalitga qo'shiladi — faqat savol matni HAM, javobi HAM bir xil
// bo'lsagina dublikat hisoblanadi (masalan model bitta savolni bir necha
// marta aynan takrorlasa).
function dedupeKey(q) {
  const qtext = normQ(q.text);
  if (q.type === 'match') {
    const pairs = (q.pairs || [])
      .map((p) => normQ(p.left) + '=' + normQ(p.right))
      .sort()
      .join(',');
    return 'match|' + pairs;
  }
  if (q.type === 'type') return 'type|' + qtext + '=' + normQ(q.answer);
  if (q.type === 'buttons') return 'buttons|' + qtext + '=' + normQ((q.options || [])[q.correct]);
  if (q.type === 'checkboxes')
    return 'checkboxes|' + qtext + '=' + (q.correctSet || []).map((i) => normQ((q.options || [])[i])).sort().join(',');
  return q.type + '|' + qtext;
}

function toQuestions(data, opts) {
  const out = [];
  const seenKeys = new Set();
  const list = Array.isArray(data.questions) ? data.questions : [];
  list.slice(0, 30).forEach((row) => {
    let r = row;
    if (PRACTICE_Q_RE.test(String(r.text || ''))) return;
    if (looksGenericPlaceholder(r.text)) return;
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
    q.text = cleanQuestionText(r.text);
    q.time = opts.time || 20;
    q.explain = String(r.explain || '').slice(0, 240);
    if (type === 'buttons') {
      const rawOptions = (r.options || []).map(String).slice(0, 4);
      let correctIdx = Math.max(0, Math.min(3, parseInt(r.correct, 10) || 0));
      // Model ba'zan to'g'ri javobni "bilib turib" ham indeksini
      // chalkashtirib yuborishi mumkin — shuning uchun alohida so'ralgan
      // "correctText" bilan tekshiramiz.
      if (r.correctText) {
        const wanted = normQ(r.correctText);
        const foundIdx = rawOptions.findIndex((o) => normQ(o) === wanted);
        if (foundIdx >= 0) correctIdx = foundIdx;
      }
      q.options = rawOptions.map((o) => cleanOptionText(o, q.text));
      while (q.options.length < 4) q.options.push('—');
      q.correct = correctIdx;
      shuffleOptions(q);
    } else if (type === 'checkboxes') {
      const rawOptions = (r.options || []).map(String).slice(0, 4);
      let set = (r.correctSet || []).map((n) => parseInt(n, 10)).filter((n) => n >= 0 && n < rawOptions.length);
      if (Array.isArray(r.correctSetText) && r.correctSetText.length) {
        const wantedIdxs = r.correctSetText
          .map((s) => rawOptions.findIndex((o) => normQ(o) === normQ(s)))
          .filter((i) => i >= 0);
        if (wantedIdxs.length >= 2) set = wantedIdxs;
      }
      q.options = rawOptions.map((o) => cleanOptionText(o, q.text));
      while (q.options.length < 4) q.options.push('—');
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
    // To'g'ri javob(lar)ning o'zi ham mazmunsiz namuna bo'lishi mumkin
    // (masalan savol matni normal, lekin to'g'ri variant "Ta'rif 2" kabi) —
    // shundan yasaladigan "moslashtirish" ham ma'nosiz chiqmasligi uchun.
    if (type === 'buttons' && looksGenericPlaceholder(q.options[q.correct])) return;
    if (type === 'checkboxes' && (q.correctSet || []).some((i) => looksGenericPlaceholder(q.options[i]))) return;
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
      .filter((p) => p.left && p.right && !looksGenericPlaceholder(p.left) && !looksGenericPlaceholder(p.right));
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
  raw = await withRetry(() => callGemini(prompt, source, opts.temperature, opts.count));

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

// Sarlavha (title) berilmagan bo'lsa (masalan oddiy "Matn" bo'limi), matnning
// birinchi gapidan qisqa mavzu taxmin qilinadi — AI'ning o'z bilimidan
// qo'shimcha savol so'rashda "qaysi mavzu" ekanini bilishi kerak.
function guessTopic(opts) {
  if (opts.title) return opts.title;
  if (opts.mode === 'topic') return opts.topic;
  return String(opts.text || '').trim().split(/[.!?\n]/)[0].slice(0, 80) || 'mavzu';
}

/**
 * Manba (matn/PDF) asosida savol tuzganda ANIQ BO'LINGAN ikki qismli
 * strategiya: so'ralgan sonning ~70%i (masalan 10 tadan 7 ta) manbaning
 * o'zidan (qat'iy rejim), qolgan ~30%i (3 ta) shu mavzu bo'yicha AI'ning
 * o'z bilimidan — ALOHIDA, lekin PARALLEL so'raladi. Bu eski "urinib ko'r,
 * kam bo'lsa yana so'ra" usuliga qaraganda ikki jihatdan yaxshi: (1) son
 * DOIM to'liq chiqadi — manba naqadar qisqa bo'lishidan qat'i nazar 3 ta
 * har doim AI o'zidan qo'shadi; (2) ikkala so'rov PARALLEL ketgani uchun
 * umumiy kutish vaqti bitta so'rovnikiga yaqin, ketma-ket 2-3 qayta
 * urinishga qaraganda bir necha barobar tezroq.
 * "topic" rejimida (manba yo'q — "AI mavzu asosida" band) bo'linish shart
 * emas, oddiy urinish + bitta zaxira bosqichi yetarli.
 */
async function generateFilled(opts) {
  const want = opts.count || 0;
  if (!want) return generate(opts);

  const out = { title: '', questions: [], final: null };
  const seen = new Set();
  function collect(value) {
    if (!value) return;
    if (!out.title && value.title) out.title = value.title;
    (value.questions || []).forEach((q) => {
      const k = dedupeKey(q);
      if (seen.has(k) || out.questions.length >= want) return;
      seen.add(k);
      out.questions.push(q);
    });
    if (!out.final && value.final) {
      const k = dedupeKey(value.final);
      if (!seen.has(k)) {
        seen.add(k);
        out.final = value.final;
      }
    }
  }
  function settled(r) {
    return r.status === 'fulfilled' ? r.value : null;
  }

  if (opts.mode === 'topic') {
    collect(await generate(opts));
    for (let i = 0; i < 3 && out.questions.length < want; i++) {
      try {
        collect(
          await generate(
            Object.assign({}, opts, {
              count: want - out.questions.length,
              temperature: 0.85 + i * 0.05,
              variantNote:
                'Quyidagilar allaqachon tuzilgan — TAKRORLAMA:\n' +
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

  const aiCount = Math.max(1, Math.round(want * 0.3));
  const srcCount = Math.max(1, want - aiCount);
  const topic = guessTopic(opts);

  const [srcRes, aiRes] = await Promise.allSettled([
    generate(Object.assign({}, opts, { count: srcCount, allowBeyond: false })),
    generate(
      Object.assign({}, opts, {
        mode: 'topic',
        topic: topic,
        count: aiCount,
        temperature: 0.8,
        allowBeyond: true,
        variantNote: 'Bu savollar manbadan emas, shu mavzu bo\'yicha o\'z bilimingdan, original va sifatli bo\'lsin.'
      })
    )
  ]);
  collect(settled(srcRes));
  collect(settled(aiRes));

  // Hamon yetmasa (manba qismi kam qaytardi, so'rov xato berdi va h.k.) —
  // bir necha marta (cheklangan, tez) qo'shimcha so'rov bilan farqni AI
  // o'z bilimidan to'ldiradi — bitta urinish har doim ham yetarli emas.
  for (let i = 0; i < 3 && out.questions.length < want; i++) {
    try {
      collect(
        await generate(
          Object.assign({}, opts, {
            mode: 'topic',
            topic: topic,
            count: want - out.questions.length,
            temperature: 0.85 + i * 0.05,
            allowBeyond: true,
            variantNote:
              'Quyidagilar allaqachon bor — TAKRORLAMA:\n' + out.questions.map((q) => '- ' + q.text).join('\n')
          })
        )
      );
    } catch (e) {}
  }
  return out;
}

// Nechta qo'shimcha (hech qayerda ko'rsatilmaydigan) "buttons" savoli kerak —
// shundan checkbox/type mahalliy yasaladi. Match esa KO'RINADIGAN (visible)
// buttons'lardan olinadi — bu "yakuniy takrorlash" bo'lib, tabiiy va
// qo'shimcha AI so'rovi talab qilmaydi.
function extraForTemplate(template) {
  return (template.indexOf('checkboxes') >= 0 ? 2 : 0) + (template.indexOf('type') >= 0 ? 1 : 0);
}

/**
 * Kitobdan/Yillik reja/To'garak/Matn'dan FIXED test tuzganda ishlatiladi —
 * individual testdagi bilan bir xil g'oya: AI'dan FAQAT "buttons" so'raladi
 * (eng tez, eng ishonchli), checkbox/type/match esa MAHALLIY (kodda) shu
 * savollardan yasaladi. `slotTemplate` — har slot uchun tur (odatda
 * QBANK.SLOT_TEMPLATE: 7 buttons + checkboxes + type + match), o'qituvchi
 * "Savol turlari tartibini o'zgartirish" panelida o'zgartirishi mumkin.
 */
async function generateFilledTemplated(opts, slotTemplate) {
  const template = Array.isArray(slotTemplate) && slotTemplate.length ? slotTemplate : QB.SLOT_TEMPLATE;
  const buttonSlots = template.filter((t) => t === 'buttons').length;
  const needCheckbox = template.indexOf('checkboxes') >= 0;
  const needType = template.indexOf('type') >= 0;
  const needMatch = template.indexOf('match') >= 0;
  const buttonsWant = Math.max(1, buttonSlots + extraForTemplate(template));

  const btnOut = await generateFilled(Object.assign({}, opts, { count: buttonsWant, types: ['buttons'] }));
  // Mustaqil ikkinchi bosqichda tekshiruv (qarang verifyButtons) — match/type
  // shu ro'yxatdan so'zma-so'z olingani uchun tuzatish ularga ham o'tadi.
  const pool = await verifyButtons(btnOut.questions.filter((q) => q.type === 'buttons'), opts.lang || 'uz');
  const visible = pool.slice(0, buttonSlots);
  const spare = pool.slice(buttonSlots);

  const bank = { buttons: spare, checkboxes: [], type: [], match: [] };
  if (needCheckbox) deriveCheckboxFromButtons(bank);
  if (needType) deriveTypeFromButtons(bank);
  if (needMatch) {
    const matchBank = { buttons: visible, checkboxes: [], type: [], match: [] };
    deriveMatchFromButtons(matchBank);
    bank.match = matchBank.match;
  }

  // Shablon tartibida yig'ish — har slot o'z turidan navbat bilan oladi;
  // kerakli tur tugab qolsa (masalan spare yetmagan bo'lsa) "buttons"ga
  // almashtiriladi, shunda savollar SONI har doim shablon uzunligiga teng.
  const queues = {
    buttons: visible.slice(),
    checkboxes: bank.checkboxes.slice(),
    type: bank.type.slice(),
    match: bank.match.slice()
  };
  const questions = template
    .map((t) => (queues[t] && queues[t].length ? queues[t].shift() : queues.buttons.length ? queues.buttons.shift() : null))
    .filter(Boolean);

  return { title: btnOut.title, questions: questions, final: null };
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
// 10 talik shablonning 8 sloti "buttons" — shuncha noyob savol bo'lmasa
// qo'shimcha so'rov yuboriladi. (checkboxes slot olib tashlandi — 2 ta
// bog'liqsiz savolning javoblarini birlashtirish tez-tez chalkash/noto'g'ri
// savol yasab qo'yardi, shuning uchun endi 8-slot ham oddiy "buttons".)
const MIN_BUTTONS = 8;
// FIXED test bilan bir xil aniq bo'linish: 6 ta manbaning o'zidan (qat'iy),
// 2 ta shu mavzu bo'yicha AI'ning o'z bilimidan — ikkalasi PARALLEL so'raladi.
const SRC_BUTTONS = 6;
const AI_BUTTONS = 2;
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

// 9-slot (type/yozib javob berish): "buttons" savollari orasidan mavzuga
// oid xalqaro INGLIZCHA terminni tanlab oladi. Javob QAT'IY ravishda AYNAN
// 1 DONA INGLIZCHA SO'Z bo'lishi shart (masalan "Dataset", "Clustering", "Layer", "Crop").
// O'zbekcha so'z javob bo'lib qolmasligi uchun faqat haqiqiy inglizcha atamalar olinadi.

const KNOWN_ENGLISH_IT_TERMS = new Set([
  'crop', 'resize', 'rotate', 'flip', 'filter', 'brush', 'eraser', 'zoom', 'fill',
  'stamp', 'lasso', 'wand', 'layer', 'layers', 'mask', 'timeline', 'keyframe',
  'render', 'pixel', 'pixels', 'resolution', 'vector', 'bitmap', 'format',
  'dataset', 'clustering', 'classification', 'mining', 'storage', 'volume',
  'velocity', 'variety', 'variable', 'variables', 'loop', 'loops', 'array',
  'arrays', 'function', 'functions', 'condition', 'boolean', 'integer', 'string',
  'float', 'code', 'command', 'script', 'scripts', 'sprite', 'sprites', 'costume',
  'stage', 'backdrop', 'scratch', 'python', 'compiler', 'interpreter', 'debug',
  'debugging', 'algorithm', 'algorithms', 'database', 'table', 'query', 'sql',
  'server', 'servers', 'client', 'clients', 'browser', 'browsers', 'network',
  'protocol', 'router', 'switch', 'modem', 'ip', 'tcp', 'udp', 'dns', 'http',
  'https', 'cloud', 'backup', 'cache', 'cookie', 'cookies', 'firewall',
  'security', 'cybersecurity', 'malware', 'phishing', 'token', 'blockchain',
  'model', 'models', 'prompt', 'prompts', 'training', 'neural', 'inference',
  'hardware', 'software', 'device', 'devices', 'cpu', 'gpu', 'ram', 'rom',
  'memory', 'disk', 'ssd', 'hdd', 'monitor', 'keyboard', 'mouse', 'scanner',
  'printer', 'sensor', 'input', 'output', 'file', 'files', 'folder', 'folders',
  'link', 'links', 'web', 'internet', 'site', 'page', 'online', 'offline',
  'download', 'upload', 'stream', 'audio', 'video', 'image', 'images', 'graphic',
  'graphics', 'animation', 'design', 'template', 'tool', 'tools', 'window',
  'button', 'menu', 'icon', 'dialog', 'cursor', 'desktop', 'tag', 'element',
  'attribute', 'style', 'css', 'html', 'js', 'json', 'xml', 'clone', 'cloning',
  'copy', 'paste', 'cut', 'delete', 'undo', 'redo', 'save', 'open', 'new', 'edit',
  'view', 'insert', 'control', 'motion', 'event', 'message', 'broadcast',
  'operator', 'operators', 'sensing', 'score', 'level', 'game', 'play', 'start',
  'stop', 'pause', 'resume', 'exit', 'import', 'export', 'publish', 'share',
  'user', 'admin', 'profile', 'avatar', 'chat', 'bot', 'data', 'text', 'program'
]);

const UZ_TO_EN_TERMS = {
  'klonlash': 'Cloning',
  'nusxalash': 'Copy',
  'qatlam': 'Layer',
  'qatlamlar': 'Layers',
  'qirqish': 'Crop',
  'kesish': 'Crop',
  'qirqib': 'Crop',
  'kesib': 'Crop',
  'o‘lcham': 'Resize',
  'olcham': 'Resize',
  'kattalashtirish': 'Zoom',
  'kichiklashtirish': 'Zoom',
  'yaqinlashtirish': 'Zoom',
  'aylantirish': 'Rotate',
  'burish': 'Rotate',
  'massiv': 'Array',
  'o‘zgaruvchi': 'Variable',
  'ozgaruvchi': 'Variable',
  'o‘zgaruvchilar': 'Variables',
  'shart': 'Condition',
  'takrorlash': 'Loop',
  'takrorlanish': 'Loop',
  'tsikl': 'Loop',
  'sikl': 'Loop',
  'funksiya': 'Function',
  'baza': 'Database',
  'ma’lumotlar bazasi': 'Database',
  'malumotlar bazasi': 'Database',
  'malumot': 'Data',
  'ma’lumot': 'Data',
  'toplam': 'Dataset',
  'to‘plam': 'Dataset',
  'ma’lumotlar to‘plami': 'Dataset',
  'malumotlar toplami': 'Dataset',
  'katta ma’lumotlar': 'BigData',
  'katta malumotlar': 'BigData',
  'saqlash': 'Storage',
  'xotira': 'Memory',
  'tarmoq': 'Network',
  'qidiruv': 'Search',
  'algoritm': 'Algorithm',
  'xavfsizlik': 'Security',
  'kiberxavfsizlik': 'Cybersecurity',
  'server': 'Server',
  'mijoz': 'Client',
  'brauzer': 'Browser',
  'fayl': 'File',
  'dastur': 'Program',
  'dasturiy': 'Software',
  'qurilma': 'Device',
  'filtr': 'Filter',
  'animatsiya': 'Animation',
  'loyihalash': 'Design',
  'model': 'Model',
  'klasterlash': 'Clustering',
  'guruhlash': 'Clustering',
  'tasniflash': 'Classification',
  'piksellar': 'Pixels',
  'piksel': 'Pixel',
  'kadr': 'Frame',
  'xronologiya': 'Timeline',
  'vaqt': 'Timeline',
  'vosita': 'Tool',
  'asbob': 'Tool',
  'shablon': 'Template',
  'bulut': 'Cloud',
  'blokcheyn': 'Blockchain',
  'protokol': 'Protocol',
  'buyruq': 'Command',
  'kod': 'Code',
  'qahramon': 'Sprite',
  'sahna': 'Stage',
  'fon': 'Backdrop',
  'libos': 'Costume',
  'tahrirlash': 'Edit',
  'chizish': 'Brush',
  'o‘chirish': 'Eraser',
  'ochirish': 'Eraser',
  'to‘ldirish': 'Fill',
  'toldirish': 'Fill',
  'shtamp': 'Stamp',
  'tanlash': 'Select',
  'bog‘lanish': 'Link',
  'sahifa': 'Page',
  'oyna': 'Window',
  'tugma': 'Button'
};

function isEnglishTerm(w) {
  if (!w || typeof w !== 'string') return false;
  const clean = w.toLowerCase().replace(/[^a-z]/g, '');
  if (clean.length < 2 || clean.length > 25) return false;
  return KNOWN_ENGLISH_IT_TERMS.has(clean);
}

function deriveTypeFromButtons(bank) {
  if (bank.type.length) return;
  let cand = null;
  let answer = '';
  let accept = [];

  // 1-ustuvorlik: To'g'ri variant ichida qavsda haqiqiy inglizcha termin bo'lsa
  // masalan: "Klonlash (Cloning)" -> "Cloning", "Kesish (Crop)" -> "Crop"
  for (const q of bank.buttons) {
    const correct = String(q.options[q.correct] || '').trim();
    if (!correct) continue;

    const paren = correct.match(/\(([a-zA-Z]{2,25})\)/);
    if (paren && (isEnglishTerm(paren[1]) || /^[A-Z][a-z]+$/.test(paren[1]))) {
      cand = q;
      answer = paren[1];
      break;
    }
  }

  // 2-ustuvorlik: To'g'ri variantning o'zi bevosita xalqaro inglizcha atama bo'lsa
  // masalan: "Dataset", "Clustering", "Storage", "Layer", "Crop", "Variable", "Loop"
  if (!cand) {
    for (const q of bank.buttons) {
      const correct = String(q.options[q.correct] || '').trim();
      if (!correct) continue;

      if (isEnglishTerm(correct)) {
        cand = q;
        answer = correct;
        break;
      }

      // Variant ichidagi toza inglizcha atama (masalan "Dataset modeli")
      const words = correct.split(/[\s,.:;()]+/);
      for (const w of words) {
        if (isEnglishTerm(w)) {
          cand = q;
          answer = w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
          break;
        }
      }
      if (cand) break;
    }
  }

  // 3-ustuvorlik: To'g'ri variant o'zbekcha bo'lsa, uni xalqaro inglizcha atamaga o'girish
  // masalan: "Qatlam" -> "Layer", "Klonlash" -> "Cloning", "To'plam" -> "Dataset"
  if (!cand) {
    for (const q of bank.buttons) {
      const correct = String(q.options[q.correct] || '').trim();
      if (!correct) continue;
      const normWord = correct.toLowerCase().replace(/[^a-zʻʼ'a-яё0-9]+/gi, '').trim();
      if (UZ_TO_EN_TERMS[normWord]) {
        cand = q;
        answer = UZ_TO_EN_TERMS[normWord];
        break;
      }
    }
  }

  // 4-ustuvorlik: Barcha 8 ta savol matni yoki variantlari ichidan mavzuga oid
  // xalqaro inglizcha atamani qidirib topish (savollar ichida inglizcha so'z albatta bor)
  if (!cand) {
    for (const q of bank.buttons) {
      // Savol matnidagi inglizcha so'z
      const qWords = (q.text || '').split(/[\s,.:;()?!'"`]+/);
      for (const w of qWords) {
        if (isEnglishTerm(w)) {
          cand = q;
          answer = w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
          break;
        }
      }
      if (cand) break;

      // Variantlardagi inglizcha so'z
      for (const opt of q.options || []) {
        const optWords = String(opt).split(/[\s,.:;()?!'"`]+/);
        for (const w of optWords) {
          if (isEnglishTerm(w)) {
            cand = q;
            answer = w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
            break;
          }
        }
        if (cand) break;
      }
      if (cand) break;
    }
  }

  // 5-ustuvorlik: Savollardagi o'zbekcha kalit tushunchalarni inglizcha atamaga bog'lash
  if (!cand) {
    for (const q of bank.buttons) {
      const fullText = ((q.text || '') + ' ' + (q.options || []).join(' ')).toLowerCase();
      for (const [uzTerm, enTerm] of Object.entries(UZ_TO_EN_TERMS)) {
        if (fullText.includes(uzTerm)) {
          cand = q;
          answer = enTerm;
          break;
        }
      }
      if (cand) break;
    }
  }

  // Agar umuman hech narsa topilmasa, zaxira sifatida mavzuning eng asosiy
  // xalqaro kompyuter atamasi tanlanadi (hech qachon o'zbekcha so'z javob bo'lmaydi!)
  if (!cand || !answer) {
    if (bank.buttons.length) {
      cand = bank.buttons[0];
      answer = 'Program';
    } else {
      return;
    }
  }

  // Qat'iy tekshiruv: javob faqat bitta inglizcha so'z bo'lishi shart
  answer = answer.replace(/[^a-zA-Z]/g, '');
  if (!answer) answer = 'Data';

  // Javob va qabul qilinadigan variantlar (kichik, bosh harf, kirillcha o'xshashlik)
  accept = [
    answer.toLowerCase(),
    answer.toUpperCase(),
    answer
  ];

  // Savol matnini toza shakllantirish: oxiriga (Javobni bitta inglizcha so‘z bilan yozing) qo'shiladi
  let qText = cand.text.trim().replace(/\s*\([^)]*inglizcha[^)]*\)\s*$/i, '');
  qText = qText.replace(/[:.?!]+$/, '') + '? (Javobni bitta inglizcha so‘z bilan yozing)';

  bank.type.push({
    id: QT.uid(),
    type: 'type',
    text: qText,
    answer: answer,
    accept: accept,
    explain: cand.explain || '',
    verified: !!cand.verified
  });
}

// 10-slot (match/moslashtirish): "buttons" savollarining o'zini (savol
// matni) to'g'ri javobi bilan juftlab, "savolni javobiga bog'lang"
// moslashtirish yasaydi — takrorlash/mustahkamlash roli o'ynaydi.
function deriveMatchFromButtons(bank) {
  if (bank.match.length || bank.buttons.length < 2) return;
  const source = bank.buttons.slice(0, 4);
  const pairs = source
    .map((q) => ({ left: q.text, right: q.options[q.correct] }))
    .filter((p) => p.left && p.right);
  if (pairs.length < 2) return;
  bank.match.push({
    id: QT.uid(),
    type: 'match',
    text: "Savollarni to'g'ri javoblari bilan moslang",
    pairs: pairs,
    verified: source.every((q) => q.verified)
  });
}

// IKKINCHI, MUSTAQIL tekshiruv bosqichi: bitta so'rovda savol yozib TURIB
// o'zini tekshirish (promptdagi "ikki marta tekshir" qoidasi) amalda ko'p
// hollarda yetarli emas ekan — real testlarda TAKROR uchragan xato turi:
// JUFT/QARAMA-QARSHI atamalarni almashtirib yuborish (masalan "Fade"
// o'rniga "Trim", yoki "Crossfade" o'rniga "Fade" belgilash). Shuning
// uchun savollar tayyor bo'lgach, ULARNI BUTUNLAY ALOHIDA, YANGI so'rovda
// (o'ziga xos "sinov o'quvchisi" nuqtai nazaridan) qayta tekshirtiramiz —
// birinchi so'rov qay tartibda javob yozgani bu ikkinchisiga UMUMAN
// ta'sir qilmaydi, shuning uchun birinchi so'rovda qilingan xatoni
// ko'rmasdan, faqat savol+variantlarning o'ziga qarab baholaydi.
// Faqat 100% ANIQ xato deb topilgan savollarning "correct" INDEKSI
// tuzatiladi — savol/variant MATNI o'zgarmaydi (xavfsiz, kam ta'sirli).
// Tekshiruv o'zi ishlamasa (tarmoq xatosi va h.k.) — asl ro'yxat
// o'zgarishsiz qaytadi, bank generatsiyasi UMUMAN buzilmaydi.
const VERIFY_SCHEMA = {
  type: 'object',
  properties: {
    fixes: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, correct: { type: 'integer' } },
        required: ['id', 'correct']
      }
    },
    // Ba'zan xato "to'g'ri javob indeksi noto'g'ri" emas, balki "barcha 4
    // variant ham savol mavzusiga aloqasi yo'q" turida bo'ladi (masalan
    // audio-tahrir savoliga video/rasm effektlari variant qilib berilishi)
    // — bunday holatda hech qanday indeks tuzatish yordam bermaydi, savol
    // BUTUNLAY olib tashlanishi kerak. FAQAT shu (indeks bilan tuzatib
    // bo'lmaydigan) holatlar uchun ishlatiladi — oddiy xato javob "fixes"
    // orqali tuzatiladi, bu yerga tushmaydi.
    remove: { type: 'array', items: { type: 'string' } }
  },
  required: ['fixes', 'remove']
};

async function verifyButtons(list, lang) {
  if (!Array.isArray(list) || list.length < 2) return list;
  const language = LANGS[lang] || LANGS.uz;
  const payload = list.map((q) => ({
    id: q.id,
    text: q.text,
    options: q.options,
    markedCorrect: q.options[q.correct]
  }));
  const prompt = `Sen tajribali fan o'qituvchisi va testologsan — vazifang: tayyor test savollarini NAZORAT
qilish (savollarni O'ZING TUZMAGANSAN, faqat tekshirasan). Har bir savolda "markedCorrect" maydonida
avval BOSHQA birov (ehtimol xato qilgan) belgilagan javob ko'rsatilgan — buni HAQIQATdan ham to'g'ri
ekanini shubha bilan qayta tekshir.

ALOHIDA DIQQAT: eng ko'p uchraydigan xato — JUFT/QARAMA-QARSHI, bir-biriga YAQIN lekin FARQLI
atamalarni almashtirib yuborish. Masalan (audio/video tahrirda): "Fade" — BITTA klipning boshi/oxirida
ovozni asta-sekin pasaytirish/kuchaytirish; "Crossfade" — IKKITA klipni bir-biriga o'tkazib ulash;
"Trim/Kesish" — ortiqcha qismni shunchaki kesib tashlash — bularning har biri BOSHQA-BOSHQA amal,
almashtirib bo'lmaydi. Xuddi shunday: jadval qatori (Yozuv) vs ustuni (Maydon), Kommutator (lokal
ulash) vs Marshrutizator (tarmoqlararo ulash) kabi juftliklarga ham shu xil ehtiyotkorlik bilan qara.

Til: ${language}.

Savollar (JSON massiv):
${JSON.stringify(payload)}

Har bir savolni ALOHIDA-ALOHIDA tahlil qil, ikki xil holatni farqla:
1) "markedCorrect" NOTO'G'RI, lekin variantlar ORASIDA haqiqiy to'g'ri javob BOR — shunda "options"
   ichidan HAQIQIY to'g'ri variantning INDEKSINI (0 dan boshlab) "fixes" ro'yxatiga qo'sh.
2) Savolning O'ZI yoki BARCHA 4 varianti savol mavzusiga umuman ALOQASI YO'Q (masalan audio-tahrir
   savoliga video/rasm effektlari variant qilib berilgan, yoki variantlar orasida haqiqiy to'g'ri
   javob umuman yo'q) — bunday holatda indeks tuzatish yordam bermaydi, savol IDsini "remove"
   ro'yxatiga qo'sh (fixes'ga emas).
"markedCorrect" to'g'ri bo'lsa yoki shubhang bo'lsa — o'sha savolni ikkalasiga ham QO'SHMA
(aralashma, savolni tegmasdan qoldir). "remove"ni FAQAT chindan ham tuzatib bo'lmaydigan, aniq
buzuq savollar uchun ishlat — bu OXIRGI chora, birinchi tanlov emas.

Javobni FAQAT JSON obyekt sifatida qaytar: {"fixes": [...], "remove": [...]} — xato topilmasa
ikkalasi ham bo'sh massiv bo'lsin.`;

  try {
    const text = await requestGeminiSDK(
      [{ role: 'user', parts: [{ text: prompt }] }],
      {
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema: VERIFY_SCHEMA,
        maxOutputTokens: Math.min(4000, 400 + list.length * 150),
        thinkingConfig: { thinkingLevel: 'medium' }
      }
    );
    if (!text) return list;
    const parsed = parseJson(text);
    const fixes = Array.isArray(parsed.fixes) ? parsed.fixes : [];
    const byId = new Map(list.map((q) => [q.id, q]));
    fixes.forEach((f) => {
      const q = byId.get(String(f.id));
      const idx = parseInt(f.correct, 10);
      if (q && Number.isFinite(idx) && idx >= 0 && idx < q.options.length && idx !== q.correct) {
        q.correct = idx;
      }
    });
    // Tekshiruv HAQIQATDA muvaffaqiyatli o'tgan bo'lsa (bu qatorgacha
    // yetgan bo'lsa) — har bir savolni "tekshirildi" deb belgilaymiz,
    // review panelida o'qituvchiga kichik belgi ko'rsatish uchun.
    list.forEach((q) => {
      q.verified = true;
    });
    // "remove" — indeks bilan tuzatib bo'lmaydigan (butunlay buzuq) savollar.
    // XAVFSIZLIK CHEGARASI: bitta tekshiruv butun ro'yxatni "buzuq" deb
    // e'lon qilib, hammasini olib tashlab qo'ymasligi uchun — ko'pi bilan
    // ro'yxatning UCHDAN BIR qismigacha olib tashlanadi (qolganlari, agar
    // bo'lsa, e'tiborsiz qoldiriladi). Bu real xatoni tuzatish bilan
    // AI'ning haddan tashqari qattiqqo'l bo'lib ketishi orasidagi muvozanat.
    const removeIds = Array.isArray(parsed.remove) ? parsed.remove.map(String) : [];
    const maxRemove = Math.floor(list.length / 3);
    const removeSet = new Set(removeIds.slice(0, maxRemove));
    return removeSet.size ? list.filter((q) => !removeSet.has(q.id)) : list;
  } catch (e) {
    return list;
  }
}

// `source` — { mode: 'text', text } (kitob/matn — faqat shu matndan) yoki
// { mode: 'topic', topic } (erkin mavzu — model o'z bilimidan foydalanadi).
async function generateIndividualBank(source, lang) {
  const src = typeof source === 'string' ? { mode: 'text', text: source } : source || {};
  function bankOpts(extra) {
    return Object.assign(
      {
        mode: src.mode,
        text: src.text,
        topic: src.topic,
        title: src.title,
        lang: lang || 'uz',
        // FAQAT "buttons" so'raladi — bu eng sodda va AI eng ishonchli
        // bajaradigan tur. "checkboxes"/"type"/"match" endi AI'dan emas,
        // shu bankdan MAHALLIY (deriveChecklist/deriveType/deriveMatch)
        // yasaladi — natijada oddiy so'rovlar yetarli bo'ladi.
        types: ['buttons'],
        time: 20,
        temperature: 0.75
      },
      extra || {}
    );
  }
  const bank = { buttons: [], checkboxes: [], type: [], match: [] };
  const seen = new Set();
  const errors = [];
  function collect(value) {
    if (!value) return 0;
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
  function settled(r) {
    return r.status === 'fulfilled' ? r.value : null;
  }
  function trackErr(r) {
    if (r.status !== 'fulfilled') errors.push(String((r.reason && r.reason.message) || 'xato').slice(0, 120));
  }
  // Bitta so'rov ham (qisqa bo'lsa) yetarli son qaytarmasligi, ham xato
  // qaytarishi (tarmoq/parse) mumkin — shu ikkala holatda ham darhol
  // taslim bo'lmasdan, bir necha MARTA (lekin cheklangan, tez) qayta
  // so'raladi. Har biri kichik `count` so'raydi, shuning uchun umumiy
  // vaqt baribir nazoratda qoladi.
  async function topUpButtons(topic, maxRounds) {
    for (let i = 0; i < maxRounds && bank.buttons.length < MIN_BUTTONS; i++) {
      const asked = bank.buttons.map((q) => '- ' + q.text).join('\n');
      try {
        const value = await generateBankCall(
          bankOpts({
            mode: 'topic',
            topic: topic,
            count: MIN_BUTTONS - bank.buttons.length + 2,
            temperature: 0.8 + i * 0.05,
            allowBeyond: true,
            variantNote:
              'Quyidagilar allaqachon bor — TAKRORLAMA:\n' + asked +
              '\nMavzudagi asosiy atama/tushunchalarning ta\'riflari, taqqoslashlar va qo\'llanilishi ' +
              'haqida ham savol tuz.'
          })
        );
        collect(value);
      } catch (e) {
        errors.push(String(e.message || 'xato').slice(0, 120));
      }
    }
  }

  if (src.mode === 'topic') {
    // Manba yo'q — bo'lish shart emas, bitta so'rov + kerak bo'lsa zaxira.
    const r = await Promise.allSettled([generateBankCall(bankOpts({ count: SRC_BUTTONS + AI_BUTTONS, allowBeyond: true }))]);
    trackErr(r[0]);
    collect(settled(r[0]));
    await topUpButtons(src.topic, 3);
  } else {
    // FIXED test bilan bir xil aniq bo'linish, PARALLEL: 7 ta manbaning
    // o'zidan (qat'iy), 3 ta shu mavzu bo'yicha AI'ning o'z bilimidan.
    // Ikkalasi bir vaqtda ketgani uchun umumiy kutish vaqti bitta so'rovga
    // yaqin — oldin ketma-ket 2-3 qo'shimcha so'rovga (100+ soniya) olib
    // kelayotgan asosiy sabab shu edi.
    const topic = guessTopic(src);
    const results = await Promise.allSettled([
      generateBankCall(bankOpts({ count: SRC_BUTTONS, allowBeyond: false })),
      generateBankCall(
        bankOpts({
          mode: 'topic',
          topic: topic,
          count: AI_BUTTONS,
          temperature: 0.8,
          allowBeyond: true,
          variantNote: 'Bu savollar manbadan emas, shu mavzu bo\'yicha o\'z bilimingdan, original va sifatli bo\'lsin.'
        })
      )
    ]);
    results.forEach(trackErr);
    collect(settled(results[0]));
    collect(settled(results[1]));

    // Hamon yetmasa (manba qismi kam qaytardi, so'rov xato berdi va h.k.) —
    // bir necha marta (cheklangan) qo'shimcha so'rov bilan farqni AI
    // o'z bilimidan to'ldiradi.
    await topUpButtons(topic, 3);
  }

  // Type/match yasashdan OLDIN — barcha "buttons" javoblarini mustaqil
  // ikkinchi bosqichda tekshirtiramiz (qarang verifyButtons yuqorida).
  // Match/type shu savollardan so'zma-so'z olingani uchun bu yerdagi
  // tuzatish ularga ham avtomatik o'tadi.
  bank.buttons = await verifyButtons(bank.buttons, lang || 'uz');
  // verifyButtons butunlay buzuq savol(lar)ni olib tashlagan bo'lishi
  // mumkin — son kamayib qolgan bo'lsa, farqni to'ldiramiz (bu yangi
  // savollar VERIFY qilinmaydi, lekin ozchilik va ehtimoli kam xato).
  if (bank.buttons.length < MIN_BUTTONS) await topUpButtons(guessTopic(src), 2);

  // 9/10-slotlar (type/match) endi AI'dan ALOHIDA so'ralmaydi — shu
  // "buttons" bankidan MAHALLIY (kodda) yasaladi. Sabab: bu turlar uchun
  // alohida "majburiy" AI so'rovlari ko'pincha muvaffaqiyatsiz yoki juda sekin
  // bo'lardi (foydalanuvchi 100+ soniya kutib, baribir bo'sh qolardi). Endi
  // faqat "buttons" so'raladi (eng sodda, eng ishonchli tur) — 9/10 o'sha
  // savollardan qayta ishlanadi. Bu bir xil savol/javobning boshqa shaklda
  // qaytarilishi — o'quvchi uchun takror, ya'ni mustahkamlash bo'ladi.
  // (checkboxes 8-slot sifatida olib tashlandi — deriveCheckboxFromButtons
  // 2 ta bog'liqsiz "buttons" savolining javoblarini birlashtirib, ba'zan
  // chalkash/mantiqsiz savol yasab qo'yardi. Endi 8-slot ham oddiy "buttons".)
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

// Lobbi bosqichida host "Yana savol qo'shish" tugmasini bossa: xuddi shu
// manbadan (yoki mavzudan) qo'shimcha "buttons" savollari so'raladi va
// bankka qo'shiladi — takrorlanmasligi uchun bankdagi BARCHA mavjud
// savollar (bank.buttons/checkboxes/type/match) AI'ga "bular allaqachon
// bor" deb ko'rsatiladi VA natija yana dedupeKey bilan tekshiriladi.
// Qo'shilgandan keyin type/match yetishmasa (masalan hali hosil
// bo'lmagan yoki host o'chirib yuborgan bo'lsa) — kengaygan buttons
// to'plamidan qayta hosil qilinadi.
async function addMoreButtons(source, lang, bank) {
  const src = typeof source === 'string' ? { mode: 'text', text: source } : source || {};
  const topic = guessTopic(src);
  const seen = new Set();
  ['buttons', 'checkboxes', 'type', 'match'].forEach((ty) => {
    (bank[ty] || []).forEach((q) => seen.add(dedupeKey(q)));
  });
  const asked = (bank.buttons || []).map((q) => '- ' + q.text).join('\n');
  const opts = {
    mode: 'topic',
    topic: topic,
    text: src.text,
    lang: lang || 'uz',
    types: ['buttons'],
    time: 20,
    count: 3,
    temperature: 0.85,
    allowBeyond: true,
    variantNote:
      'Quyidagilar allaqachon bor — imkon qadar boshqa (yangi) savol tuz:\n' + asked +
      '\nAgar mavzu doirasida chindan ham boshqa savol topa olmasang, yuqoridagilardan biriga ' +
      "o'xshash/deyarli bir xil savol qaytarish ham mumkin — bo'sh javob qaytarma."
  };
  let added = 0;
  let returned = [];
  try {
    const value = await generateBankCall(opts);
    returned = value.questions || [];
    returned.forEach((q) => {
      const key = dedupeKey(q);
      if (seen.has(key)) return;
      seen.add(key);
      if (q.type === 'buttons') {
        bank.buttons.push(q);
        added++;
      }
    });
  } catch (e) {
    const err = new Error('ai_failed');
    err.detail = e.message;
    throw err;
  }
  // Hammasi allaqachon bankda bor ekan (dublikat) — o'qituvchi "yangisi
  // topilmasa ham eskisi bo'laveradi" deb so'raganidek, testni butunlay
  // to'xtatib qo'yishdan ko'ra, AI qaytargan savollarni (takror bo'lsa ham)
  // baribir qo'shamiz.
  if (!added && returned.length) {
    returned.forEach((q) => {
      if (q.type === 'buttons') {
        bank.buttons.push(q);
        added++;
      }
    });
  }
  deriveTypeFromButtons(bank);
  deriveMatchFromButtons(bank);
  if (!added) {
    const err = new Error('no_new_questions');
    throw err;
  }
  return bank;
}

// Alohida "Tekshirish" tugmasi uchun: MAVJUD bankni (qayta tuzmasdan,
// faqat) qayta tekshiradi — verifyButtons orqali xato javoblarni tuzatadi,
// tuzatib bo'lmaydigan (butunlay buzuq) savollarni olib tashlaydi va
// o'rniga xuddi shu manbadan yangi savol(lar) bilan to'ldiradi. Type/match
// buttons'dan qaytadan yasaladi (yangilangan/almashtirilgan savollarga
// mos bo'lishi uchun).
async function verifyAndFixBank(bank, source, lang) {
  const before = bank.buttons.length;
  bank.buttons = await verifyButtons(bank.buttons, lang || 'uz');

  if (bank.buttons.length < before) {
    const src = typeof source === 'string' ? { mode: 'text', text: source } : source || {};
    const topic = guessTopic(src);
    for (let i = 0; i < 2 && bank.buttons.length < before; i++) {
      try {
        const asked = bank.buttons.map((q) => '- ' + q.text).join('\n');
        const value = await generate({
          mode: 'topic',
          topic: topic,
          lang: lang || 'uz',
          types: ['buttons'],
          time: 20,
          count: before - bank.buttons.length + 1,
          temperature: 0.8 + i * 0.05,
          allowBeyond: true,
          variantNote: "Quyidagilar allaqachon bor — TAKRORLAMA:\n" + asked
        });
        (value.questions || []).forEach((q) => {
          if (q.type === 'buttons' && bank.buttons.length < before) bank.buttons.push(q);
        });
      } catch (e) {}
    }
  }

  // Type/match eski (endi almashtirilgan/olib tashlangan) savollarga
  // bog'lanib qolmasligi uchun qaytadan, yangilangan buttons'dan yasaladi.
  bank.type = [];
  bank.match = [];
  deriveTypeFromButtons(bank);
  deriveMatchFromButtons(bank);
  return bank;
}

module.exports = {
  generate,
  generateFilled,
  generateFilledTemplated,
  addMoreButtons,
  generateIndividualBank,
  verifyAndFixBank,
  providerInfo: () => ({ provider: config.ai.provider, enabled: config.ai.enabled, pdfNative: config.ai.supportsPdfNative })
};
