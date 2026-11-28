'use strict';
/* =========================================================================
   Quizai.uz — Avatar boshqaruvi (Telegram Bot va Admin Panel uchun)
   - Rasmni kvadrat 1024x1024 HD va 2 KB li 96x96 thumb formatiga o'tkazish
   - Pastiga oltin rangli chiroyli ism bannerini joylashtirish
   - Mahalliy diskka saqlash va GitHub'ga doimiy sinxronlash
   ========================================================================= */

const fs = require('fs');
const path = require('path');
const config = require('./config');
const avatarFiles = require('./avatars');

let sharp = null;
try {
  sharp = require('sharp');
} catch (e) {
  console.warn('[avatarManager] sharp kutubxonasi hali yuklanmagan, zaxira rejim ishlatiladi:', e.message);
}

const GITHUB_REPO = 'xwzcl/quiz';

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

async function processImage(inputBuffer, label, mode) {
  const cleanLabel = escXml((label || '').trim().toUpperCase());

  if (!sharp) {
    // Sharp bo'lmasa xavfsiz zaxira: asl buferni qaytaradi
    return { full: inputBuffer, thumb: inputBuffer };
  }

  // 1. Asosiy 1024x1024 kvadrat rasmni markazdan kesib tayyorlash
  let pipeline = sharp(inputBuffer).resize(1024, 1024, { fit: 'cover', position: 'center' });

  if (mode === 'ai') {
    // "AI uslubi" — yuzni buzmagan holda kontrast, to'yinganlik va tiniqlikni oshirish
    pipeline = pipeline.modulate({ saturation: 1.18, brightness: 1.04 }).sharpen();
  }

  // 2. Pastki qismga oltin yozuvli zamonaviy qora gradient banner
  const svgBanner = Buffer.from(
    `<svg width="1024" height="1024" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#000000" stop-opacity="0"/>
          <stop offset="55%" stop-color="#000000" stop-opacity="0.8"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0.95"/>
        </linearGradient>
      </defs>
      <rect y="820" width="1024" height="204" fill="url(#g)"/>
      <text x="512" y="942" text-anchor="middle" font-family="'Segoe UI', Roboto, Arial, sans-serif" font-weight="900" font-size="44" fill="#ffd700" letter-spacing="2">${cleanLabel}</text>
    </svg>`
  );

  const fullWebp = await pipeline
    .composite([{ input: svgBanner, top: 0, left: 0 }])
    .webp({ quality: 85 })
    .toBuffer();

  // 3. Maktab kompyuterlari qotmasligi uchun atigi 2-3 KB li 96x96 thumb
  const thumbWebp = await sharp(fullWebp)
    .resize(96, 96, { fit: 'cover' })
    .webp({ quality: 78 })
    .toBuffer();

  return { full: fullWebp, thumb: thumbWebp };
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

/** Yangi avatar qo'shish */
async function addAvatar({ buffer, label, mode }) {
  const filename = getNextAvatarFilename();
  const avatarDir = path.join(config.root, 'avatar');
  const thumbDir = path.join(avatarDir, 'thumb');

  if (!fs.existsSync(avatarDir)) fs.mkdirSync(avatarDir, { recursive: true });
  if (!fs.existsSync(thumbDir)) fs.mkdirSync(thumbDir, { recursive: true });

  const processed = await processImage(buffer, label, mode);

  const fullPath = path.join(avatarDir, filename);
  const thumbPath = path.join(thumbDir, filename);

  fs.writeFileSync(fullPath, processed.full);
  fs.writeFileSync(thumbPath, processed.thumb);

  // Nomlar ro'yxatiga yozish
  const labels = avatarFiles.getLabels();
  labels[filename] = (label || '').trim() || filename;
  avatarFiles.saveLabels(labels);
  avatarFiles.clearCache();

  // Orqa fonda GitHub'ga ham yuklash (server qayta ishga tushsa ham o'chib ketmasligi uchun)
  syncFileToGitHub(`avatar/${filename}`, processed.full, `feat: add avatar ${filename} (${label})`);
  syncFileToGitHub(`avatar/thumb/${filename}`, processed.thumb, `feat: add avatar thumb ${filename}`);
  syncFileToGitHub('avatar/labels.json', Buffer.from(JSON.stringify(labels, null, 2)), `chore: update avatar labels for ${filename}`);

  return {
    filename,
    label: labels[filename],
    fullUrl: `/avatar/${filename}`,
    thumbUrl: `/avatar/thumb/${filename}`
  };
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

  // GitHub'dagi fayllarni ham o'chirish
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
  addAvatar,
  deleteAvatar,
  editAvatarLabel
};
