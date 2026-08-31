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
  // Adminlar .env dagi ro'yxatdan olinadi. Birinchi ishga tushishda loyiha
  // egasi admin bo'lib turadi; keyinchalik ADMIN_EMAILS ga boshqalarni ham
  // vergul bilan qo'shish mumkin.
  admins: list(env.ADMIN_EMAILS || 'obidbekqobilov@gmail.com'),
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
      model: (env.GEMINI_MODEL || 'gemini-3.6-flash').trim()
    },
    anthropic: {
      key: (env.ANTHROPIC_API_KEY || '').trim(),
      model: (env.ANTHROPIC_MODEL || 'claude-sonnet-5').trim()
    },
    openai: {
      key: (env.OPENAI_API_KEY || '').trim(),
      model: (env.OPENAI_MODEL || 'gpt-4o-mini').trim(),
      baseUrl: (env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '')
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

config.ai.enabled = (function () {
  const p = config.ai.provider;
  if (p === 'gemini') return !!config.ai.gemini.key;
  if (p === 'anthropic') return !!config.ai.anthropic.key;
  if (p === 'openai') return !!config.ai.openai.key;
  return false;
})();

config.ai.supportsPdfNative = config.ai.provider === 'gemini' || config.ai.provider === 'anthropic';

config.supabase.enabled = !!(config.supabase.url && config.supabase.serviceKey);

config.tts.enabled = (function () {
  if (config.tts.provider === 'azure') return !!config.tts.azure.key;
  if (config.tts.provider === 'navoiy') return !!config.tts.navoiy.url;
  return false;
})();

module.exports = config;

