'use strict';
/* =========================================================================
   Quizai.uz — Avatar boshqaruvi (Telegram Bot va Admin Panel uchun)
   - Rasmni kvadrat 1024x1024 HD va 2 KB li 96x96 thumb formatiga o'tkazish
   - Pastiga oltin rangli chiroyli ism bannerini joylashtirish
   - Oldindan ko'rish (Preview/Draft) tizimi: Tasdiqlash, o'zgartirish, bekor qilish
   - Mahalliy diskka saqlash va GitHub'ga doimiy sinxronlash
   ========================================================================= */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');
const avatarFiles = require('./avatars');

let sharp = null;
try {
  sharp = require('sharp');
} catch (e) {
  console.warn('[avatarManager] sharp kutubxonasi hali yuklanmagan, zaxira rejim ishlatiladi:', e.message);
}

const GITHUB_REPO = 'xwzcl/quiz';

// Qoralama (Draft) avatarlar xotirasi: draftId -> { draftId, buffer, label, mode, prompt, fullBuffer, thumbBuffer, previewFilename, createdAt }
const drafts = new Map();

function getNextAvatarFilename() {
  const dir = path.join(config.root, 'avatar');
  let maxNum = 0;
  try {
    const list = fs.readdirSync(dir);
    list.forEach((f) => {
      const m = f.match(/^(\d+)\.(webp|jpe?g|png)$/i);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });
  } catch (e) {}
  const nextNum = (maxNum + 1).toString().padStart(2, '0');
  return nextNum + '.webp';
}

function escXml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function processImage(inputBuffer, label, mode, prompt) {
  const cleanLabel = escXml((label || '').trim().toUpperCase());
  const pLower = String(prompt || '').toLowerCase();

  if (!sharp) {
    return { full: inputBuffer, thumb: inputBuffer };
  }

  // 1. Asosiy 1024x1024 kvadrat rasmni kalla va yuz kesilmasdan tayyorlash
  let cropPosition = 'center';
  try {
    const meta = await sharp(inputBuffer).metadata();
    const w = meta.width || 1024;
    const h = meta.height || 1024;
    if (sharp.strategy && sharp.strategy.attention) {
      // Yuz va muhim ob'yektlarni avtomatik aniqlab markazga oladi
      cropPosition = sharp.strategy.attention;
    } else if (h > w) {
      // Vertikal telefon/selfi rasmlarida bosh doim tepada bo'ladi — 'top' kallani to'liq saqlaydi
      cropPosition = 'top';
    }
  } catch (e) {
    cropPosition = 'center';
  }

  let pipeline = sharp(inputBuffer).resize(1024, 1024, { fit: 'cover', position: cropPosition });

  let svgOverlay = '';

  if (mode === 'ai') {
    // "AI uslubi" — yuz 100% buzilmasdan tiniqlashtiriladi va orqa fon promtga moslanadi
    pipeline = pipeline.modulate({ saturation: 1.15, brightness: 1.05 }).sharpen({ sigma: 1.2 });

    // Promtga qarab rang va uslubni tanlash
    let auraColor = '#6366f1'; // standart indigo studiya aulasi
    let auraSecondary = '#8b5cf6';
    let borderColor = '#ffd700';
    let subtitle = '★ QUIZAI YULDUZI ★';

    if (pLower.includes('kiber') || pLower.includes('cyber') || pLower.includes('neon') || pLower.includes('yashil')) {
      auraColor = '#10b981';
      auraSecondary = '#06b6d4';
      subtitle = '★ CYBER CHAMPION ★';
    } else if (pLower.includes('kosmos') || pLower.includes('space') || pLower.includes('yulduz')) {
      auraColor = '#3b82f6';
      auraSecondary = '#ec4899';
      subtitle = '★ COSMIC STAR ★';
    } else if (pLower.includes('qizil') || pLower.includes('olov') || pLower.includes('fire')) {
      auraColor = '#ef4444';
      auraSecondary = '#f97316';
      subtitle = '★ QUIZAI CHEMPIONI ★';
    } else if (pLower.includes('bilimdon') || pLower.includes('maktab') || pLower.includes('alochi') || pLower.includes("a'lochi")) {
      subtitle = "★ A'LOCHI O'QUVCHI ★";
    }

    svgOverlay = `
      <svg width="1024" height="1024" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <!-- Markaziy studiya nuri va chetki zamonaviy fon vinetkasi -->
          <radialGradient id="studio" cx="50%" cy="38%" r="68%">
            <stop offset="30%" stop-color="#ffffff" stop-opacity="0.06"/>
            <stop offset="60%" stop-color="#0f172a" stop-opacity="0.3"/>
            <stop offset="85%" stop-color="#020617" stop-opacity="0.75"/>
            <stop offset="100%" stop-color="#000000" stop-opacity="0.94"/>
          </radialGradient>

          <!-- Yuqori orqa neon studiya nuri -->
          <radialGradient id="topGlow" cx="50%" cy="0%" r="55%">
            <stop offset="0%" stop-color="${auraColor}" stop-opacity="0.45"/>
            <stop offset="50%" stop-color="${auraSecondary}" stop-opacity="0.18"/>
            <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
          </radialGradient>

          <!-- Oltin metallik gradient -->
          <linearGradient id="gold" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#ffd700"/>
            <stop offset="50%" stop-color="#fff3b0"/>
            <stop offset="100%" stop-color="#f59e0b"/>
          </linearGradient>

          <!-- Pastki VIP karta foni -->
          <linearGradient id="badgeBg" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#0f172a" stop-opacity="0.85"/>
            <stop offset="100%" stop-color="#020617" stop-opacity="0.98"/>
          </linearGradient>
        </defs>

        <!-- Studiya foni va nurlari -->
        <rect width="1024" height="1024" fill="url(#studio)"/>
        <rect width="1024" height="550" fill="url(#topGlow)"/>

        <!-- Hashamatli oltin ramka -->
        <rect x="14" y="14" width="996" height="996" rx="28" fill="none" stroke="url(#gold)" stroke-width="4" stroke-opacity="0.9"/>
        <rect x="22" y="22" width="980" height="980" rx="22" fill="none" stroke="${auraColor}" stroke-width="1.5" stroke-opacity="0.45"/>

        <!-- Pastki zamonaviy VIP ism kartasi -->
        <rect x="64" y="855" width="896" height="118" rx="24" fill="url(#badgeBg)" stroke="url(#gold)" stroke-width="2.5"/>
        <text x="512" y="915" text-anchor="middle" font-family="'Segoe UI', Roboto, Arial, sans-serif" font-weight="900" font-size="38" fill="url(#gold)" letter-spacing="2">${cleanLabel}</text>
        <text x="512" y="948" text-anchor="middle" font-family="'Segoe UI', Roboto, Arial, sans-serif" font-weight="700" font-size="16" fill="#38bdf8" letter-spacing="4">${subtitle}</text>
      </svg>
    `;
  } else {
    // "Oddiy (Asl holatida)" — rasm va fonga mutlaqo tegilmaydi, faqat pastki qismiga toza qora gradient va oltin ism tushadi
    svgOverlay = `
      <svg width="1024" height="1024" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#000000" stop-opacity="0"/>
            <stop offset="55%" stop-color="#000000" stop-opacity="0.8"/>
            <stop offset="100%" stop-color="#000000" stop-opacity="0.95"/>
          </linearGradient>
        </defs>
        <rect y="820" width="1024" height="204" fill="url(#g)"/>
        <text x="512" y="942" text-anchor="middle" font-family="'Segoe UI', Roboto, Arial, sans-serif" font-weight="900" font-size="44" fill="#ffd700" letter-spacing="2">${cleanLabel}</text>
      </svg>
    `;
  }

  const fullWebp = await pipeline
    .composite([{ input: Buffer.from(svgOverlay), top: 0, left: 0 }])
    .webp({ quality: 85 })
    .toBuffer();

  const thumbWebp = await sharp(fullWebp)
    .resize(96, 96, { fit: 'cover' })
    .webp({ quality: 78 })
    .toBuffer();

  return { full: fullWebp, thumb: thumbWebp };
}

/** Oldindan ko'rish (Preview/Draft) yaratish */
async function createDraft({ buffer, label, mode, prompt }) {
  const draftId = crypto.randomBytes(6).toString('hex');
  const processed = await processImage(buffer, label, mode, prompt);

  const avatarDir = path.join(config.root, 'avatar');
  if (!fs.existsSync(avatarDir)) fs.mkdirSync(avatarDir, { recursive: true });

  const previewFilename = `preview_${draftId}.webp`;
  const previewPath = path.join(avatarDir, previewFilename);
  fs.writeFileSync(previewPath, processed.full);

  drafts.set(draftId, {
    draftId,
    buffer,
    label: (label || '').trim(),
    mode: mode || 'orig',
    prompt: (prompt || '').trim(),
    fullBuffer: processed.full,
    thumbBuffer: processed.thumb,
    previewFilename,
    createdAt: Date.now()
  });

  cleanOldDrafts();

  return {
    draftId,
    previewUrl: `${config.siteUrl}/avatar/${previewFilename}`,
    label: (label || '').trim(),
    mode: mode || 'orig',
    prompt: (prompt || '').trim()
  };
}

function getDraft(draftId) {
  return drafts.get(draftId) || null;
}

/** Mavjud qoralamani yangilash (ism yoki promt o'zgarganda) */
async function updateDraft({ draftId, label, mode, prompt }) {
  const draft = drafts.get(draftId);
  if (!draft) throw new Error('draft_not_found');

  const newLabel = label !== undefined ? label : draft.label;
  const newMode = mode !== undefined ? mode : draft.mode;
  const newPrompt = prompt !== undefined ? prompt : draft.prompt;

  const processed = await processImage(draft.buffer, newLabel, newMode, newPrompt);
  const avatarDir = path.join(config.root, 'avatar');
  const previewPath = path.join(avatarDir, draft.previewFilename);
  fs.writeFileSync(previewPath, processed.full);

  draft.label = (newLabel || '').trim();
  draft.mode = newMode;
  draft.prompt = (newPrompt || '').trim();
  draft.fullBuffer = processed.full;
  draft.thumbBuffer = processed.thumb;

  return {
    draftId,
    previewUrl: `${config.siteUrl}/avatar/${draft.previewFilename}?v=${Date.now()}`,
    label: draft.label,
    mode: draft.mode,
    prompt: draft.prompt
  };
}

/** Tasdiqlangan qoralamani rasmiy saytga chiqarish */
async function publishDraft(draftId) {
  const draft = drafts.get(draftId);
  if (!draft) throw new Error('draft_not_found');

  const filename = getNextAvatarFilename();
  const avatarDir = path.join(config.root, 'avatar');
  const thumbDir = path.join(avatarDir, 'thumb');

  if (!fs.existsSync(avatarDir)) fs.mkdirSync(avatarDir, { recursive: true });
  if (!fs.existsSync(thumbDir)) fs.mkdirSync(thumbDir, { recursive: true });

  const fullPath = path.join(avatarDir, filename);
  const thumbPath = path.join(thumbDir, filename);

  fs.writeFileSync(fullPath, draft.fullBuffer);
  fs.writeFileSync(thumbPath, draft.thumbBuffer);

  // Preview faylini tozalash
  const previewPath = path.join(avatarDir, draft.previewFilename);
  if (fs.existsSync(previewPath)) {
    try { fs.unlinkSync(previewPath); } catch (e) {}
  }

  // Nomlar ro'yxatiga yozish
  const labels = avatarFiles.getLabels();
  labels[filename] = draft.label || filename;
  avatarFiles.saveLabels(labels);
  avatarFiles.clearCache();

  // Orqa fonda GitHub'ga ham yuklash (ketma-ket, xatolarsiz)
  try {
    await syncFileToGitHub(`avatar/${filename}`, draft.fullBuffer, `feat: add avatar ${filename} (${draft.label})`);
    await syncFileToGitHub(`avatar/thumb/${filename}`, draft.thumbBuffer, `feat: add avatar thumb ${filename}`);
    await syncFileToGitHub('avatar/labels.json', Buffer.from(JSON.stringify(labels, null, 2)), `chore: update avatar labels for ${filename}`);
  } catch (err) {
    console.error('[publishDraft git sync error]', err);
  }

  drafts.delete(draftId);

  return {
    filename,
    label: labels[filename],
    fullUrl: `/avatar/${filename}`,
    thumbUrl: `/avatar/thumb/${filename}`
  };
}

function discardDraft(draftId) {
  const draft = drafts.get(draftId);
  if (draft) {
    const previewPath = path.join(config.root, 'avatar', draft.previewFilename);
    if (fs.existsSync(previewPath)) {
      try { fs.unlinkSync(previewPath); } catch (e) {}
    }
    drafts.delete(draftId);
  }
}

function cleanOldDrafts() {
  const cutoff = Date.now() - 2 * 3600 * 1000;
  for (const [id, d] of drafts.entries()) {
    if (d.createdAt < cutoff) {
      discardDraft(id);
    }
  }
}

/** GitHub'ga yangi faylni orqa fonda yuklash */
async function syncFileToGitHub(filePath, contentBuffer, message) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) return;

  try {
    const url = `https://api.github.com/repos/${GITHUB_REPO}/contents/${filePath}`;
    const headers = {
      Authorization: `token ${token}`,
      'User-Agent': 'QuizaiServer',
      Accept: 'application/vnd.github.v3+json',
      'Content-Type': 'application/json'
    };

    let sha = null;
    try {
      const getRes = await fetch(url, { headers });
      if (getRes.ok) {
        const data = await getRes.json();
        sha = data.sha;
      }
    } catch (e) {}

    const payload = {
      message: message || `chore: update ${filePath}`,
      content: contentBuffer.toString('base64'),
      branch: 'main'
    };
    if (sha) payload.sha = sha;

    await fetch(url, {
      method: 'PUT',
      headers,
      body: JSON.stringify(payload)
    });
  } catch (e) {
    console.error('[avatarManager.syncFileToGitHub]', filePath, e.message);
  }
}

/** To'g'ridan-to'g'ri (Admin panel uchun) avatar qo'shish */
async function addAvatar({ buffer, label, mode, prompt }) {
  const draft = await createDraft({ buffer, label, mode, prompt });
  return await publishDraft(draft.draftId);
}

/** Avatarni o'chirish */
async function deleteAvatar(filename) {
  const safeName = path.basename(filename);
  const avatarDir = path.join(config.root, 'avatar');
  const fullPath = path.join(avatarDir, safeName);
  const thumbPath = path.join(avatarDir, 'thumb', safeName);

  if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  if (fs.existsSync(thumbPath)) fs.unlinkSync(thumbPath);

  const labels = avatarFiles.getLabels();
  delete labels[safeName];
  avatarFiles.saveLabels(labels);
  avatarFiles.clearCache();

  const token = process.env.GITHUB_TOKEN;
  if (token) {
    for (const p of [`avatar/${safeName}`, `avatar/thumb/${safeName}`]) {
      try {
        const url = `https://api.github.com/repos/${GITHUB_REPO}/contents/${p}`;
        const headers = { Authorization: `token ${token}`, 'User-Agent': 'QuizaiServer' };
        const res = await fetch(url, { headers });
        if (res.ok) {
          const data = await res.json();
          await fetch(url, {
            method: 'DELETE',
            headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
            body: JSON.stringify({ message: `chore: delete avatar ${safeName}`, sha: data.sha, branch: 'main' })
          });
        }
      } catch (e) {}
    }
    syncFileToGitHub('avatar/labels.json', Buffer.from(JSON.stringify(labels, null, 2)), `chore: remove ${safeName} from labels`);
  }

  return true;
}

/** Avatarning ismini tahrirlash */
async function editAvatarLabel(filename, newLabel) {
  const safeName = path.basename(filename);
  const labels = avatarFiles.getLabels();
  labels[safeName] = (newLabel || '').trim();
  avatarFiles.saveLabels(labels);
  avatarFiles.clearCache();

  syncFileToGitHub('avatar/labels.json', Buffer.from(JSON.stringify(labels, null, 2)), `chore: rename ${safeName} to ${newLabel}`);
  return true;
}

module.exports = {
  getNextAvatarFilename,
  processImage,
  createDraft,
  getDraft,
  updateDraft,
  publishDraft,
  discardDraft,
  addAvatar,
  deleteAvatar,
  editAvatarLabel
};
