'use strict';
/* Minimal .env loader вЂ” hech qanday tashqi kutubxona kerak emas. */

const fs = require('fs');
const path = require('path');

function loadEnvFile(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    return;
  }
  raw.split(/\r?\n/).forEach((line) => {
    const s = line.trim();
    if (!s || s.startsWith('#')) return;
    const eq = s.indexOf('=');
    if (eq < 1) return;
    const key = s.slice(0, eq).trim();
    let val = s.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  });
}

loadEnvFile(path.join(__dirname, '.env'));

const env = process.env;
const bool = (v) => v === '1' || v === 'true' || v === 'yes';
// Qiymatni tozalash: bo'shliq va tasodifiy qo'shtirnoqlarni olib tashlaydi
// (Render panelida qiymat "eastus" ko'rinishida yozilib qolsa ham ishlaydi).
const envStr = (v) =>
  String(v == null ? '' : v)
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
const list = (v) =>
  String(v || '')
    .split(/[,\s]+/)
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);

const config = {
  port: parseInt(env.PORT, 10) || 8000,
  root: path.resolve(__dirname, '..'),

  google: {
    clientId: (env.GOOGLE_CLIENT_ID || '').trim(),
    allowlist: list(env.HOST_ALLOWLIST)
  },
  // Telegram Login Widget orqali kirish (Google'ga qo'shimcha, ixtiyoriy) —
  // bot @BotFather orqali yaratiladi, domen /setdomain bilan bog'lanadi.
  // Username maxfiy emas (ochiq @nom), shuning uchun standart qiymat sifatida
  // yozib qo'yildi — token esa MAXFIY, faqat .env/Render orqali beriladi.
  telegram: {
    botToken: envStr(env.TELEGRAM_BOT_TOKEN),
    botUsername: (envStr(env.TELEGRAM_BOT_USERNAME) || 'quizaiuzbot').replace(/^@/, ''),
    // Bot orqali kelgan to'lov cheklari shu chat ID'ga yuboriladi (admin
    // Obidbek Qobilov, @obidbek1988 — @userinfobot orqali olingan ID,
    // maxfiy emas). Boshqa/qo'shimcha admin kerak bo'lsa TELEGRAM_ADMIN_CHAT_ID
    // bilan ustidan yoziladi.
    adminChatId: envStr(env.TELEGRAM_ADMIN_CHAT_ID) || '6580113791',
    // "To'lov qildim" bosilganda ko'rsatiladigan karta/rekvizit matni —
    // hali berilmagan, shuning uchun standart matn admin bilan bog'lanishni
    // so'raydi. TELEGRAM_PAYMENT_INFO orqali o'zgartiring.
    paymentInfo:
      envStr(env.TELEGRAM_PAYMENT_INFO) ||
      "To'lov rekvizitlari hali sozlanmagan — admin bilan bog'laning: @obidbek1988"
  },
  // Bot javoblaridagi havolalar (masalan tayyor test linki) shu domenga
  // qurilib beriladi. MUHIM: Render avtomatik RENDER_EXTERNAL_URL'ni
  // o'zining ichki onrender.com manziliga o'rnatadi — buni ustun qilib
  // olsak, havolalar quizai.uz o'rniga shu ichki manzilga chiqib qolardi.
  // Shuning uchun faqat SITE_URL (aniq belgilangan bo'lsa) yoki standart
  // quizai.uz ishlatiladi, RENDER_EXTERNAL_URL'ga qaralmaydi.
  siteUrl: (envStr(env.SITE_URL) || 'https://quizai.uz').replace(/\/+$/, ''),
  // Shaxsiy (faqat o'zi uchun, boshqalarga tarqatilmaydi) tashqi API kaliti —
  // boshqa saytdan kvota/login talab qilmasdan test yaratish uchun (qarang
  // server/server.js /api/external/create-quiz). Bo'sh bo'lsa bu endpoint
  // butunlay o'chirilgan bo'ladi.
  externalApiKey: envStr(env.EXTERNAL_API_KEY),
  // Adminlar .env dagi ro'yxatdan olinadi. Birinchi ishga tushishda loyiha
  // egasi admin bo'lib turadi; keyinchalik ADMIN_EMAILS ga boshqalarni ham
  // vergul bilan qo'shish mumkin. Admin Obidbek Qobilovning Telegram orqali
  // ("@obidbek1988") kirishi ham avtomatik admin bo'lishi uchun, shu
  // username'dan yasaladigan soxta email (qarang server/auth.js
  // verifyTelegramAuth) ham standart ro'yxatga qo'shib qo'yilgan.
  admins: list(env.ADMIN_EMAILS || 'obidbekqobilov@gmail.com,obidbek1988@telegram.quizai.uz'),
  allowDevLogin: bool(env.ALLOW_DEV_LOGIN),

  supabase: {
    url: (env.SUPABASE_URL || '').trim().replace(/\/+$/, ''),
    serviceKey: (env.SUPABASE_SERVICE_KEY || '').trim()
  },

  github: {
    // navoiy-ai kitoblar repo'si shaxsiy (private) bo'lgani uchun
    // raw.githubusercontent.com'dan o'qish uchun token kerak
    // (fine-grained PAT, faqat shu repo uchun, "Contents: Read-only")
    token: (env.GITHUB_TOKEN || '').trim()
  },

  session: {
    // Login tokenlarini imzolash uchun maxfiy kalit. .env'da SESSION_SECRET
    // o'rnatilmasa, server har qayta ishga tushganda hammani chiqarib
    // yuboradigan tasodifiy kalitdan foydalanmaslik uchun barqaror
    // (lekin ishlab chiqarish uchun yetarlicha xavfsiz bo'lmagan) standart
    // qiymat ishlatiladi вЂ” production'da albatta o'z SESSION_SECRET'ingizni
    // o'rnating.
    secret: (env.SESSION_SECRET || '').trim() || 'quizzy-live-dev-secret-oвЂzgartiring'
  },

  ai: {
    provider: (env.AI_PROVIDER || 'gemini').trim().toLowerCase(),
    gemini: {
      key: (env.GEMINI_API_KEY || '').trim(),
      // navoiy-ai.uz shu modelni ishlatadi va yaxshi natija berayapti —
      // bizniki (3.5-flash-lite) esa savol sonini kam qaytarish
      // muammosi bilan kurashib turibdi. Moslashtirib ko'ramiz.
      model: (env.GEMINI_MODEL || 'gemini-3.1-flash-lite').trim()
    }
  },

  // Ovoz (TTS) вЂ” natijalarni ovoz chiqarib e'lon qilish uchun.
  // TTS_PROVIDER=azure  -> Azure Speech (o'zbekcha talaffuzi eng yaxshisi)
  // TTS_PROVIDER=navoiy -> navoiy-ai.uz yoki boshqa mos endpoint
  tts: {
    provider: (env.TTS_PROVIDER || 'azure').trim().toLowerCase(),
    azure: {
      // Nom bir necha xil yozilishi mumkin вЂ” hammasini qabul qilamiz,
      // qiymat atrofidagi qo'shtirnoq/bo'shliq ham tozalanadi.
      key: envStr(env.AZURE_SPEECH_KEY || env.AZURE_KEY || env.SPEECH_KEY),
      region: envStr(env.AZURE_SPEECH_REGION || env.AZURE_REGION || env.SPEECH_REGION) || 'westeurope',
      voice: envStr(env.AZURE_TTS_VOICE || env.AZURE_SPEECH_VOICE || env.AZURE_VOICE) || 'uz-UZ-SardorNeural'
    },
    navoiy: {
      url: (env.NAVOIY_TTS_URL || '').trim(),
      key: (env.NAVOIY_TTS_KEY || '').trim(),
      voice: (env.NAVOIY_TTS_VOICE || 'Sardornurali').trim()
    }
  }
};

config.ai.enabled = config.ai.provider === 'gemini' && !!config.ai.gemini.key;

config.ai.supportsPdfNative = config.ai.provider === 'gemini';

config.supabase.enabled = !!(config.supabase.url && config.supabase.serviceKey);

config.telegram.enabled = !!(config.telegram.botToken && config.telegram.botUsername);

config.tts.enabled = (function () {
  if (config.tts.provider === 'azure') return !!config.tts.azure.key;
  if (config.tts.provider === 'navoiy') return !!config.tts.navoiy.url;
  return false;
})();

module.exports = config;

