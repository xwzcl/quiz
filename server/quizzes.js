'use strict';
/* =========================================================================
   Testlarni doimiy saqlash va havola orqali ulashish.

   Saqlash joyi:
     вЂў Supabase sozlangan bo'lsa (SUPABASE_URL + kalit) вЂ” Supabase REST API;
     вЂў sozlanmagan bo'lsa вЂ” serverning o'z diski (server/localdb.js).
   Ikkalasida ham qatorlar bir xil ko'rinishda bo'ladi, shuning uchun
   qolgan kod qayerda saqlanganini bilishi shart emas.

   Individual (har o'quvchiga har xil savol) rejimida AI generatsiya qilgan
   savollar banki ham saqlanadi: `questions` ustunida { bank: {...} } shaklida.
   Shu sababli havola bo'yicha ochilgan test AI'ni qaytadan chaqirmaydi вЂ”
   aynan saqlangan savollar bilan boshlanadi.
   ========================================================================= */

const crypto = require('crypto');
const config = require('./config');
const local = require('./localdb');
const QT = require('../js/qtypes');
const QB = require('../js/qbank');

const TABLE = 'saved_quizzes';

function headers(extra) {
  return Object.assign(
    {
      apikey: config.supabase.serviceKey,
      Authorization: 'Bearer ' + config.supabase.serviceKey,
      'Content-Type': 'application/json'
    },
    extra || {}
  );
}

function restUrl(path) {
  return config.supabase.url + '/rest/v1/' + path;
}

/* -------------------------------------------------------------- slug (havola)
   Havola o'qiladigan bo'lsin: sinf, fan va mavzu nomidan yasaladi, oxiriga
   qisqa tasodifiy qism qo'shiladi (bir xil mavzudan ikki test saqlansa
   to'qnashmasligi uchun). Masalan:
     7-sinf-informatika-rasm-tahrirlash-k3n8p
   Faqat a-z, 0-9 va "-" ishlatiladi — manzilda muammo bo'lmasin. */

// Uzbek lotin va kirill harflarini manzilga yaroqli ko'rinishga o'tkazadi.
const TRANSLIT = {
  'ʻ': '', 'ʼ': '', '‘': '', '’': '', '`': '', "'": '',
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh',
  ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h'
};

function slugify(text, maxLen) {
  const s = String(text || '')
    .toLowerCase()
    .replace(/[\s\S]/g, (ch) => (TRANSLIT[ch] != null ? TRANSLIT[ch] : ch))
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!maxLen || s.length <= maxLen) return s;
  // So'zning o'rtasidan kesmaymiz — oxirgi to'liq so'zgacha qirqamiz.
  const cut = s.slice(0, maxLen);
  const last = cut.lastIndexOf('-');
  return (last > 8 ? cut.slice(0, last) : cut).replace(/-+$/, '');
}

function randomTail() {
  return crypto.randomBytes(4).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'q1';
}

/** @param {{grade?:number, subject?:string, topic?:string, title?:string}} data */
function newSlug(data) {
  const d = data || {};
  const parts = [];
  if (Number.isFinite(d.grade)) parts.push(d.grade + '-sinf');
  const subject = slugify(d.subject, 24);
  if (subject) parts.push(subject);
  const topic = slugify(d.topic || d.title, 40);
  if (topic) parts.push(topic);
  parts.push(randomTail());
  const slug = parts.join('-').slice(0, 90).replace(/-+$/, '');
  // Hamma maydon bo'sh bo'lsa ham bo'sh slug qaytmasin.
  return slug || randomTail() + randomTail();
}

/** Manzildan kelgan slugni tozalaydi (harf, raqam va "-" qoldiriladi). */
function safeSlug(slug) {
  return String(slug || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 90);
}

/* Bankni tozalash: faqat mavjud turlar, faqat to'liq savollar.
   Kelgan ma'lumot brauzerdan bo'lishi mumkin вЂ” shuning uchun ishonmaymiz. */
function sanitizeBank(bank) {
  if (!bank || typeof bank !== 'object') return null;
  const out = {};
  let total = 0;
  QB.TYPES_WITH_BANK.forEach((type) => {
    const pool = Array.isArray(bank[type]) ? bank[type] : [];
    const clean = pool
      .slice(0, 40)
      .map((raw) => QT.normalize(Object.assign({}, raw, { type: type })))
      .filter(QT.isComplete);
    if (clean.length) {
      out[type] = clean;
      total += clean.length;
    }
  });
  return total ? out : null;
}

// Saqlangan qatordan bankni ajratib olish (individual rejim uchun).
function bankOf(row) {
  if (!row || !row.questions || Array.isArray(row.questions)) return null;
  return sanitizeBank(row.questions.bank);
}

const SOURCES = ['topic', 'text', 'pdf', 'book', 'yillik', 'togarak'];

async function saveQuiz(data) {
  const individual = data.mode === 'individual';

  const row = {
    mode: individual ? 'individual' : 'fixed',
    title: String(data.title || '').slice(0, 80) || 'Quiz',
    grade: Number.isFinite(data.grade) ? data.grade : null,
    // Kichik harfga o'tkaziladi: sayt o'zi "Yillik reja"da fan nomlarini
    // repo JSON kalitlaridek (kichik harf, masalan "informatika") ishlatadi,
    // tashqi API esa (Navoiy) katta harf bilan yuborishi mumkin (masalan
    // "Informatika"). Agar bu yerda saqlanmasdan tekislab qo'yilmasa,
    // "Saqlangan testlar" ro'yxatidagi fan bo'yicha filtr (eq., katta-kichik
    // harfga SEZGIR) tashqi API orqali saqlangan testlarni topolmay, ⚡
    // belgisi ko'rinmay qolardi.
    subject: data.subject ? String(data.subject).slice(0, 60).toLowerCase() : null,
    topic: data.topic ? String(data.topic).slice(0, 200) : null,
    book_title: data.bookTitle ? String(data.bookTitle).slice(0, 200) : null,
    // Kitobdan/Yillik reja orqali saqlangan bo'lsa — band aynan qaysi kitob
    // fayli va bet oralig'iga tegishli ekani ("Kitoblar"/"Yillik reja"
    // ro'yxatida ⚡ belgisini shu band uchun ko'rsatish uchun kerak).
    book_file: data.bookFile ? String(data.bookFile).slice(0, 120) : null,
    page_from: Number.isFinite(parseInt(data.pageFrom, 10)) ? parseInt(data.pageFrom, 10) : null,
    page_to: Number.isFinite(parseInt(data.pageTo, 10)) ? parseInt(data.pageTo, 10) : null,
    // Qaysi "Test yaratish" bo'limidan saqlangani (Mavzu/Matn/PDF/Kitobdan/
    // Yillik reja/To'garak) — "Saqlangan testlar" sahifasida shu bo'yicha
    // filtrlash uchun.
    source: SOURCES.indexOf(data.source) >= 0 ? data.source : null,
    teacher_email: data.teacherEmail ? String(data.teacherEmail).slice(0, 160) : null
  };
  // Havola sinf/fan/mavzu nomidan yasaladi — o'qituvchi havolaga qarab
  // qaysi test ekanini darhol tushunadi.
  row.slug = newSlug({ grade: row.grade, subject: row.subject, topic: row.topic, title: row.title });

  if (individual) {
    // Yoki eski (demo) statik mavzu, yoki kitobdan/matndan AI banki.
    if (data.topicId) {
      if (!QB.TOPICS[data.topicId]) throw new Error('bad_topic');
      row.topic_id = data.topicId;
      row.slot_template = QB.normalizeTemplate(data.topicId, data.slotTemplate);
      row.questions = null;
    } else {
      row.topic_id = null;
      // AI generatsiya qilgan bank вЂ” havola qayta ishlatilsin uchun saqlanadi.
      const bank = sanitizeBank(data.bank);
      if (!bank) throw new Error('no_questions');
      row.slot_template = QB.normalizeTemplateForBank(bank, data.slotTemplate);
      row.questions = { bank: bank };
    }
  } else {
    const questions = (Array.isArray(data.questions) ? data.questions : [])
      .map(QT.normalize)
      .filter(QT.isComplete)
      .slice(0, 60);
    if (!questions.length) throw new Error('no_questions');
    row.questions = questions;
  }

  if (!config.supabase.enabled) return local.insert(row);

  // book_file/page_from/page_to — 002_book_topic_link.sql migratsiyasi
  // ishga tushirilmagan bo'lsa Supabase'da bu ustunlar mavjud emas va
  // POST 400 (PGRST204/"column not found") qaytaradi. Migratsiya
  // o'tkazilmagan bo'lsa ham testni saqlash BUTUNLAY to'xtab qolmasin —
  // shu holatda bir marta shu 3 maydonsiz qayta uriniladi (⚡ belgisi
  // ishlamaydi, lekin saqlash ishlayveradi).
  let droppedBookLink = false;
  // Bir xil slug (juda kam ehtimol) bo'lsa — oxirini yangilab qayta uriniladi.
  try {
    for (let attempt = 0; ; attempt++) {
      const r = await fetch(restUrl(TABLE), {
        method: 'POST',
        headers: headers({ Prefer: 'return=representation' }),
        body: JSON.stringify(row)
      });
      if (r.ok) {
        const out = await r.json();
        const saved = out[0];
        if (saved) {
          try { local.insert(saved); } catch (_) {}
        }
        return saved;
      }
      if (r.status === 409 && attempt < 3) {
        row.slug = newSlug({ grade: row.grade, subject: row.subject, topic: row.topic, title: row.title });
        continue;
      }
      if (
        r.status === 400 && !droppedBookLink &&
        ('book_file' in row || 'page_from' in row || 'page_to' in row || 'source' in row)
      ) {
        const detail = await r.text().catch(() => '');
        if (/book_file|page_from|page_to|source|column/i.test(detail)) {
          droppedBookLink = true;
          delete row.book_file;
          delete row.page_from;
          delete row.page_to;
          delete row.source;
          console.error('[quizzes.save] book_file/page_from/page_to/source ustunlari topilmadi — migratsiya (002/003) ishga tushirilmagan. Shularsiz saqlanmoqda.');
          continue;
        }
      }
      console.warn('[quizzes.save] Supabase insert status:', r.status, 'fallback to localdb');
      return local.insert(row);
    }
  } catch (err) {
    console.warn('[quizzes.save] Supabase error:', err.message, 'fallback to localdb');
    return local.insert(row);
  }
}

// Tashqi API (/api/external/create-quiz) bir xil kitob bet oralig'i
// (yoki bir xil mavzu) uchun QAYTA so'rov yuborsa — har safar YANGI
// nusxa saqlamasdan (bir xil dars ko'p marta so'ralishi mumkin, masalan
// Navoiy videoni qayta ishlaganda), avvalgi saqlangan testni topib
// qaytaramiz. Faqat shu API orqali (`teacherEmail`) saqlanganlar orasidan
// qidiradi — o'qituvchi qo'lda saqlagan boshqa testga tasodifan
// bog'lanib qolmasin.
async function findExisting(f) {
  const mode = f.mode === 'individual' ? 'individual' : 'fixed';
  // Kitob bet oralig'i bo'yicha qidirilganda (`bookFile` berilgan) — kim
  // saqlagani (o'qituvchi saytdan yoki API) farqi yo'q, chunki bir xil
  // kitob+bet+rejim aynan bir xil mavzuni bildiradi. Agar o'qituvchi
  // savollarni qo'lda tuzatgan bo'lsa, o'sha TUZATILGAN versiya qaytadi —
  // bu foydali (Navoiy'ga eskirmagan/tuzatilgan test boradi). Mavzu nomi
  // bo'yicha (matnli) qidiruvda esa faqat shu API o'zi saqlagan testlar
  // orasidan izlanadi — chunki mavzu nomi umumiyroq, o'qituvchining
  // aloqasiz shaxsiy testiga tasodifan bog'lanib qolmasin.
  function findLocal() {
    return local.find((r) => {
      if (r.mode !== mode) return false;
      if (f.bookFile) return r.book_file === f.bookFile && r.page_from === f.pageFrom && (r.page_to || null) === (f.pageTo || null);
      return r.teacher_email === f.teacherEmail && (r.subject || '') === (f.subject || '') && (r.topic || '') === (f.topic || '');
    });
  }
  if (!config.supabase.enabled) return findLocal();
  const params = ['select=*', 'limit=1', 'mode=eq.' + mode];
  if (f.bookFile) {
    params.push('book_file=eq.' + encodeURIComponent(f.bookFile));
    params.push('page_from=eq.' + f.pageFrom);
    params.push(f.pageTo != null ? 'page_to=eq.' + f.pageTo : 'page_to=is.null');
  } else {
    params.push('teacher_email=eq.' + encodeURIComponent(f.teacherEmail));
    params.push('subject=eq.' + encodeURIComponent(f.subject || ''));
    params.push('topic=eq.' + encodeURIComponent(f.topic || ''));
  }
  try {
    const r = await fetch(restUrl(TABLE) + '?' + params.join('&'), { headers: headers() });
    if (!r.ok) return findLocal();
    const rows = await r.json();
    return (rows && rows[0]) || findLocal();
  } catch (e) {
    return findLocal();
  }
}

async function getBySlug(slug) {
  const safe = safeSlug(slug);
  if (!safe) throw new Error('bad_slug');

  if (!config.supabase.enabled) return local.getBySlug(safe);

  try {
    const r = await fetch(restUrl(TABLE) + '?slug=eq.' + encodeURIComponent(safe) + '&select=*&limit=1', { headers: headers() });
    if (!r.ok) {
      console.warn('[quizzes.getBySlug] Supabase status:', r.status, 'fallback to localdb');
      return local.getBySlug(safe);
    }
    const rows = await r.json();
    return (rows && rows[0]) || local.getBySlug(safe);
  } catch (err) {
    console.warn('[quizzes.getBySlug] Supabase error:', err.message, 'fallback to localdb');
    return local.getBySlug(safe);
  }
}

const LIST_SELECT = 'id,slug,mode,title,grade,subject,topic,book_title,book_file,page_from,page_to,source,teacher_email,created_at';
// Migratsiyalar (002/003) ishga tushirilmagan bo'lsa book_file/page_from/
// page_to/source ustunlari yo'q — shu holatda ham "Saqlangan testlar"
// ro'yxati butunlay ishlamay qolmasin (⚡ belgisi/manba filtri shunchaki
// ishlamaydi, frontend bo'sh qiymatni "yo'q" deb hisoblaydi).
const LIST_SELECT_NO_SOURCE = 'id,slug,mode,title,grade,subject,topic,book_title,book_file,page_from,page_to,teacher_email,created_at';
const LIST_SELECT_FALLBACK = 'id,slug,mode,title,grade,subject,topic,book_title,teacher_email,created_at';

let lastListDebug = {};

function getListDebug() {
  let role = null;
  try {
    const parts = (config.supabase.serviceKey || '').split('.');
    if (parts.length === 3) {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString('utf8'));
      role = payload.role;
    }
  } catch (_) {}
  return Object.assign({}, lastListDebug, {
    keyRole: role,
    url: config.supabase.url ? config.supabase.url.slice(0, 35) + '...' : null
  });
}

async function listQuizzes(filter) {
  lastListDebug = { enabled: config.supabase.enabled, filter: filter };
  if (!config.supabase.enabled) {
    const res = local.list(filter);
    lastListDebug.source = 'localdb';
    lastListDebug.count = res.length;
    return res;
  }

  const common = [];
  if (filter && Number.isFinite(filter.grade)) common.push('grade=eq.' + filter.grade);
  if (filter && filter.subject) common.push('subject=eq.' + encodeURIComponent(String(filter.subject).toLowerCase()));

  async function run(select) {
    const params = ['select=' + select, 'order=created_at.desc', 'limit=100'].concat(common);
    return fetch(restUrl(TABLE) + '?' + params.join('&'), { headers: headers() });
  }

  try {
    let r = await run(LIST_SELECT);
    lastListDebug.lastStatus = r.status;
    if (!r.ok && r.status === 400) r = await run(LIST_SELECT_NO_SOURCE);
    if (!r.ok && r.status === 400) r = await run(LIST_SELECT_FALLBACK);
    if (!r.ok) {
      const errTxt = await r.text();
      console.warn('[quizzes.list] Supabase status:', r.status, errTxt, 'fallback to localdb');
      const localRows = local.list(filter);
      return localRows.length ? localRows : { list: localRows, dbPaused: true, status: r.status };
    }
    const data = await r.json();
    return Array.isArray(data) ? data : local.list(filter);
  } catch (err) {
    console.warn('[quizzes.list] Supabase error:', err.message, 'fallback to localdb');
    const localRows = local.list(filter);
    return localRows.length ? localRows : { list: localRows, dbPaused: true, error: err.message };
  }
}

async function removeQuiz(slug) {
  const safe = safeSlug(slug);
  if (!safe) throw new Error('bad_slug');
  if (!config.supabase.enabled) return local.remove(safe);
  try {
    const r = await fetch(restUrl(TABLE) + '?slug=eq.' + encodeURIComponent(safe), { method: 'DELETE', headers: headers({ Prefer: 'return=minimal' }) });
    if (!r.ok) {
      console.warn('[quizzes.removeQuiz] Supabase status:', r.status, 'fallback to localdb');
      return local.remove(safe);
    }
  } catch (e) {
    console.warn('[quizzes.removeQuiz] Supabase error:', e.message, 'fallback to localdb');
    return local.remove(safe);
  }
  try { local.remove(safe); } catch (_) {}
  return true;
}

/* -------------------------------------------------- ko'p testni birdan o'chirish
   `ownerEmail` berilsa (admin bo'lmagan o'qituvchi) o'chirish so'rovining
   O'ZIGA egalik sharti qo'shiladi — shunda birov boshqaning testini ro'yxatga
   qo'shib yuborsa ham server tomonda o'chmaydi. Admin uchun `ownerEmail`
   bo'sh: hammasi o'chadi. Qaytadi: aslida nechta qator o'chgani. */
async function removeQuizzes(slugs, ownerEmail) {
  const list = Array.from(new Set((Array.isArray(slugs) ? slugs : []).map(safeSlug).filter(Boolean))).slice(0, 100);
  if (!list.length) return 0;
  const owner = ownerEmail ? String(ownerEmail).toLowerCase() : null;

  function removeLocalList() {
    let n = 0;
    list.forEach((slug) => {
      const row = local.getBySlug(slug);
      if (!row) return;
      if (owner && String(row.teacher_email || '').toLowerCase() !== owner) return;
      if (local.remove(slug)) n++;
    });
    return n;
  }

  if (!config.supabase.enabled) return removeLocalList();

  // slug'lar safeSlug'dan o'tgani uchun faqat a-z0-9- dan iborat — `in.(...)`
  // ichida qo'shtirnoq/qavs muammosi bo'lmaydi.
  const q = ['slug=in.(' + list.join(',') + ')'];
  if (owner) q.push('teacher_email=eq.' + encodeURIComponent(owner));
  try {
    const r = await fetch(restUrl(TABLE) + '?' + q.join('&'), {
      method: 'DELETE',
      headers: headers({ Prefer: 'return=representation' })
    });
    if (!r.ok) {
      console.warn('[quizzes.removeQuizzes] Supabase status:', r.status, 'fallback to localdb');
      return removeLocalList();
    }
    const gone = await r.json();
    try { removeLocalList(); } catch (_) {}
    return Array.isArray(gone) ? gone.length : 0;
  } catch (e) {
    console.warn('[quizzes.removeQuizzes] Supabase error:', e.message, 'fallback to localdb');
    return removeLocalList();
  }
}

/* ------------------------------------------------------------- tahrirlash
   Saqlangan testning nomi/sinfi/fani/mavzusi va (oddiy rejimda) savollari
   o'zgartiriladi. SLUG ATAYLAB O'ZGARMAYDI: o'qituvchi tarqatgan /t/... havola
   ishlab turishi kerak, shuning uchun nom o'zgarsa ham manzil eskisi qoladi.
   Faqat berilgan maydonlar yangilanadi (qolganiga tegilmaydi). */
function metaPatch(data) {
  const patch = {};
  if (data.title !== undefined) {
    const title = String(data.title || '').trim().slice(0, 80);
    if (!title) throw new Error('bad_title');
    patch.title = title;
  }
  if (data.grade !== undefined) {
    const g = parseInt(data.grade, 10);
    patch.grade = Number.isFinite(g) && g >= 1 && g <= 11 ? g : null;
  }
  if (data.subject !== undefined) {
    const s = String(data.subject || '').trim().slice(0, 60);
    patch.subject = s || null;
  }
  if (data.topic !== undefined) {
    const tp = String(data.topic || '').trim().slice(0, 200);
    patch.topic = tp || null;
  }
  return patch;
}

async function updateQuiz(slug, data) {
  const safe = safeSlug(slug);
  if (!safe) throw new Error('bad_slug');
  const row = await getBySlug(safe);
  if (!row) throw new Error('not_found');

  const patch = metaPatch(data || {});

  if (data && Array.isArray(data.questions)) {
    // Individual rejimdagi test AI banki bilan ishlaydi — uning savollari
    // tahrirlagichda ro'yxat sifatida turmaydi, shuning uchun bu yerda
    // almashtirilmaydi (aks holda test buzilib qolardi).
    if (row.mode === 'individual') throw new Error('individual_no_edit');
    const questions = data.questions.map(QT.normalize).filter(QT.isComplete).slice(0, 60);
    if (!questions.length) throw new Error('no_questions');
    patch.questions = questions;
  }

  // Individual (AI banki) test — xonada savol o'chirilgan/AI'dan qo'shilgan
  // bo'lishi mumkin (faqat xotirada) — shu o'zgarishlarni BAZADAGI yozuvga
  // qayta yozish uchun (havola/slug o'zgarmaydi).
  if (data && data.bank) {
    if (row.mode !== 'individual') throw new Error('fixed_no_bank');
    const bank = sanitizeBank(data.bank);
    if (!bank) throw new Error('no_questions');
    patch.questions = { bank: bank };
    if (data.slotTemplate) patch.slot_template = QB.normalizeTemplateForBank(bank, data.slotTemplate);
  }

  if (!Object.keys(patch).length) throw new Error('nothing_to_update');

  if (!config.supabase.enabled) return local.update(safe, patch);

  try {
    const r = await fetch(restUrl(TABLE) + '?slug=eq.' + encodeURIComponent(safe), {
      method: 'PATCH',
      headers: headers({ Prefer: 'return=representation' }),
      body: JSON.stringify(patch)
    });
    if (!r.ok) {
      console.warn('[quizzes.updateQuiz] Supabase status:', r.status, 'fallback to localdb');
      return local.update(safe, patch);
    }
    const out = await r.json();
    const updated = out && out[0];
    if (updated) {
      try { local.insert(updated); } catch (_) {}
      return updated;
    }
    // Supabase'da bo'lmasa lokalda yangilab ko'ramiz
    return local.update(safe, patch);
  } catch (e) {
    console.warn('[quizzes.updateQuiz] Supabase error:', e.message, 'fallback to localdb');
    return local.update(safe, patch);
  }
}

// Bir martalik texnik xizmat: eski qatorlarda "subject" katta harf bilan
// saqlangan bo'lishi mumkin (masalan tashqi API "Informatika" yuborgan,
// bu esa saqlashda kichik harfga tekislash tuzatilishidan OLDIN sodir
// bo'lgan). Natijada "Saqlangan testlar" fan filtrida bitta fan ikkita
// alohida band ("Informatika" va "informatika") bo'lib ko'rinib qoladi.
// Bu funksiya BARCHA mavjud qatorlarni bir martalik kichik harfga
// tekislaydi — admin panelidan bir marta chaqiriladi.
async function normalizeSubjectCase() {
  let checked = 0;
  let fixed = 0;
  if (!config.supabase.enabled) {
    const rows = local.list({});
    for (const row of rows) {
      checked++;
      if (row.subject && row.subject !== row.subject.toLowerCase()) {
        local.update(row.slug, { subject: row.subject.toLowerCase() });
        fixed++;
      }
    }
    return { checked, fixed };
  }
  const PAGE = 500;
  let offset = 0;
  for (;;) {
    const r = await fetch(
      restUrl(TABLE) + '?select=slug,subject&order=created_at.asc&limit=' + PAGE + '&offset=' + offset,
      { headers: headers() }
    );
    if (!r.ok) throw new Error('supabase_list_failed_' + r.status);
    const rows = await r.json();
    if (!rows.length) break;
    for (const row of rows) {
      checked++;
      if (row.subject && row.subject !== row.subject.toLowerCase()) {
        const pr = await fetch(restUrl(TABLE) + '?slug=eq.' + encodeURIComponent(row.slug), {
          method: 'PATCH',
          headers: headers({ Prefer: 'return=minimal' }),
          body: JSON.stringify({ subject: row.subject.toLowerCase() })
        });
        if (pr.ok) fixed++;
      }
    }
    if (rows.length < PAGE) break;
    offset += PAGE;
  }
  return { checked, fixed };
}

/**
 * Supabase'dagi barcha saqlangan testlarni o'qib, `data/quizzes/<slug>.json` va
 * GitHub repozitoriyasiga sinxronlaydi (zaxira nusxa).
 */
async function syncAllToGithub() {
  if (!config.supabase.enabled) return { ok: false, reason: 'supabase_disabled', count: 0 };
  const PAGE = 200;
  let offset = 0;
  let count = 0;
  for (;;) {
    const r = await fetch(
      restUrl(TABLE) + '?select=*&order=created_at.asc&limit=' + PAGE + '&offset=' + offset,
      { headers: headers() }
    );
    if (!r.ok) throw new Error('supabase_list_failed_' + r.status);
    const rows = await r.json();
    if (!Array.isArray(rows) || !rows.length) break;
    for (const row of rows) {
      if (!row || !row.slug) continue;
      local.insert(row);
      count++;
    }
    if (rows.length < PAGE) break;
    offset += PAGE;
  }
  return { ok: true, count };
}

module.exports = {
  getListDebug,
  saveQuiz,
  findExisting,
  getBySlug,
  listQuizzes,
  removeQuiz,
  removeQuizzes,
  updateQuiz,
  sanitizeBank,
  bankOf,
  normalizeSubjectCase,
  syncAllToGithub
};

