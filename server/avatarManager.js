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

// Bir vaqtda avatar qo'shish/o'chirish/tahrirlash operatsiyalari ustma-ust tushmasligi uchun navbat
let avatarOpQueue = Promise.resolve();
function withAvatarLock(fn) {
  const next = avatarOpQueue.then(fn, fn);
  avatarOpQueue = next.catch(() => {});
  return next;
}

function getGitHubToken() {
  return ((config.github && config.github.token) || process.env.GITHUB_TOKEN || '').trim();
}

function githubHeaders(token, hasBody) {
  const h = {
    Authorization: `token ${token}`,
    'User-Agent': 'QuizaiServer',
    Accept: 'application/vnd.github.v3+json'
  };
  if (hasBody) h['Content-Type'] = 'application/json';
  return h;
}

function extractMaxAvatarNum(names, currentMax) {
  let maxNum = currentMax || 0;
  if (!Array.isArray(names)) return maxNum;
  for (const f of names) {
    const m = String(f).match(/^(\d+)\.(webp|jpe?g|png)$/i);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return maxNum;
}

function getNextAvatarFilename(extraNames) {
  const dir = path.join(config.root, 'avatar');
  let maxNum = 0;
  try {
    maxNum = extractMaxAvatarNum(fs.readdirSync(dir), maxNum);
  } catch (e) {}
  maxNum = extractMaxAvatarNum(extraNames, maxNum);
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

/** GitHub'dan hozirgi avatar fayllari va labels.json ni olish (ustiga yozmaslik uchun) */
async function fetchRemoteAvatarState(token) {
  if (!token) return { files: [], labels: null };
  const headers = githubHeaders(token, false);
  const out = { files: [], labels: null };
  try {
    const dirRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/contents/avatar?ref=main`, { headers });
    if (dirRes.ok) {
      const items = await dirRes.json();
      if (Array.isArray(items)) {
        out.files = items.map((i) => i && i.name).filter(Boolean);
      }
    }
  } catch (e) {
    console.error('[avatarManager.fetchRemoteAvatarState dir]', e.message);
  }
  try {
    const lblRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/contents/avatar/labels.json?ref=main`, { headers });
    if (lblRes.ok) {
      const data = await lblRes.json();
      if (data && data.content) {
        out.labels = JSON.parse(Buffer.from(data.content, 'base64').toString('utf8'));
      }
    }
  } catch (e) {
    console.error('[avatarManager.fetchRemoteAvatarState labels]', e.message);
  }
  return out;
}

/**
 * GitHub Git Data API orqali barcha o'zgarishlarni BITTA atomik commitda yuklash.
 * Xabarga [skip ci] qo'shiladi — shunda Render avatar qo'shilganda serverni qayta yuklamaydi.
 */
async function commitChangesToGitHub({ files = [], deletions = [], message }) {
  const token = getGitHubToken();
  if (!token) {
    return { ok: false, error: 'GITHUB_TOKEN sozlanmagan' };
  }

  const base = `https://api.github.com/repos/${GITHUB_REPO}`;
  const commitMsg = /\[skip ci\]/i.test(message || '') ? message : `${message || 'chore: update avatars'} [skip ci]`;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const refRes = await fetch(`${base}/git/ref/heads/main`, { headers: githubHeaders(token, false) });
      if (!refRes.ok) {
        const txt = await refRes.text().catch(() => '');
        return { ok: false, error: `GitHub ref xatosi (${refRes.status}): ${txt.slice(0, 120)}` };
      }
      const refData = await refRes.json();
      const headSha = refData && refData.object && refData.object.sha;
      if (!headSha) return { ok: false, error: 'GitHub HEAD SHA topilmadi' };

      const commitRes = await fetch(`${base}/git/commits/${headSha}`, { headers: githubHeaders(token, false) });
      if (!commitRes.ok) {
        return { ok: false, error: `GitHub commit o'qish xatosi (${commitRes.status})` };
      }
      const commitData = await commitRes.json();
      const baseTreeSha = commitData && commitData.tree && commitData.tree.sha;
      if (!baseTreeSha) return { ok: false, error: 'GitHub base tree topilmadi' };

      const treeEntries = [];

      for (const f of files) {
        const blobRes = await fetch(`${base}/git/blobs`, {
          method: 'POST',
          headers: githubHeaders(token, true),
          body: JSON.stringify({
            content: Buffer.isBuffer(f.content) ? f.content.toString('base64') : Buffer.from(f.content).toString('base64'),
            encoding: 'base64'
          })
        });
        if (!blobRes.ok) {
          const txt = await blobRes.text().catch(() => '');
          return { ok: false, error: `GitHub blob xatosi (${blobRes.status}): ${txt.slice(0, 120)}` };
        }
        const blobData = await blobRes.json();
        treeEntries.push({
          path: f.path,
          mode: '100644',
          type: 'blob',
          sha: blobData.sha
        });
      }

      for (const delPath of deletions) {
        treeEntries.push({
          path: delPath,
          mode: '100644',
          type: 'blob',
          sha: null
        });
      }

      const treeRes = await fetch(`${base}/git/trees`, {
        method: 'POST',
        headers: githubHeaders(token, true),
        body: JSON.stringify({ base_tree: baseTreeSha, tree: treeEntries })
      });
      if (!treeRes.ok) {
        const txt = await treeRes.text().catch(() => '');
        return { ok: false, error: `GitHub tree xatosi (${treeRes.status}): ${txt.slice(0, 120)}` };
      }
      const treeData = await treeRes.json();

      const newCommitRes = await fetch(`${base}/git/commits`, {
        method: 'POST',
        headers: githubHeaders(token, true),
        body: JSON.stringify({
          message: commitMsg,
          tree: treeData.sha,
          parents: [headSha]
        })
      });
      if (!newCommitRes.ok) {
        const txt = await newCommitRes.text().catch(() => '');
        return { ok: false, error: `GitHub commit yaratish xatosi (${newCommitRes.status}): ${txt.slice(0, 120)}` };
      }
      const newCommitData = await newCommitRes.json();

      const patchRes = await fetch(`${base}/git/refs/heads/main`, {
        method: 'PATCH',
        headers: githubHeaders(token, true),
        body: JSON.stringify({ sha: newCommitData.sha, force: false })
      });
      if (patchRes.ok) {
        return { ok: true, commit: newCommitData.sha };
      }
      // 422 (fast-forward conflict) bo'lsa 1 marta qayta urinamiz
      if (patchRes.status === 422 && attempt === 0) {
        continue;
      }
      const txt = await patchRes.text().catch(() => '');
      return { ok: false, error: `GitHub push xatosi (${patchRes.status}): ${txt.slice(0, 120)}` };
    } catch (e) {
      console.error('[avatarManager.commitChangesToGitHub]', e.message);
      if (attempt === 1) return { ok: false, error: e.message };
    }
  }
  return { ok: false, error: 'GitHub sinxronizatsiya amalga oshmadi' };
}

/** Tasdiqlangan qoralamani rasmiy saytga chiqarish */
function publishDraft(draftId) {
  return withAvatarLock(async () => {
    const draft = drafts.get(draftId);
    if (!draft) throw new Error('draft_not_found');

    const token = getGitHubToken();
    const remote = await fetchRemoteAvatarState(token);
    const filename = getNextAvatarFilename(remote.files);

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

    // Nomlar ro'yxatini GitHub'dagi eng so'nggi ro'yxat bilan birlashtirib yozish
    const labels = Object.assign({}, remote.labels || {}, avatarFiles.getLabels());
    labels[filename] = draft.label || filename;
    avatarFiles.saveLabels(labels);
    avatarFiles.clearCache();

    // Bitta atomik commitda GitHub'ga yuklash
    const syncRes = await commitChangesToGitHub({
      files: [
        { path: `avatar/${filename}`, content: draft.fullBuffer },
        { path: `avatar/thumb/${filename}`, content: draft.thumbBuffer },
        { path: 'avatar/labels.json', content: Buffer.from(JSON.stringify(labels, null, 2)) }
      ],
      message: `feat: add avatar ${filename} (${draft.label || filename})`
    });

    if (!syncRes.ok) {
      console.error('[publishDraft git sync error]', syncRes.error);
    }

    drafts.delete(draftId);

    return {
      filename,
      label: labels[filename],
      fullUrl: `/avatar/${filename}`,
      thumbUrl: `/avatar/thumb/${filename}`,
      gitSynced: !!syncRes.ok,
      gitError: syncRes.ok ? null : syncRes.error
    };
  });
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

/** To'g'ridan-to'g'ri (Admin panel uchun) avatar qo'shish */
async function addAvatar({ buffer, label, mode, prompt }) {
  const draft = await createDraft({ buffer, label, mode, prompt });
  return await publishDraft(draft.draftId);
}

/** Avatarni o'chirish */
function deleteAvatar(filename) {
  return withAvatarLock(async () => {
    const safeName = path.basename(filename);
    const avatarDir = path.join(config.root, 'avatar');
    const fullPath = path.join(avatarDir, safeName);
    const thumbPath = path.join(avatarDir, 'thumb', safeName);

    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    if (fs.existsSync(thumbPath)) fs.unlinkSync(thumbPath);

    const token = getGitHubToken();
    const remote = await fetchRemoteAvatarState(token);
    const labels = Object.assign({}, remote.labels || {}, avatarFiles.getLabels());
    delete labels[safeName];
    avatarFiles.saveLabels(labels);
    avatarFiles.clearCache();

    const deletions = [];
    if (!remote.files.length || remote.files.includes(safeName)) {
      deletions.push(`avatar/${safeName}`);
      deletions.push(`avatar/thumb/${safeName}`);
    }

    const syncRes = await commitChangesToGitHub({
      files: [
        { path: 'avatar/labels.json', content: Buffer.from(JSON.stringify(labels, null, 2)) }
      ],
      deletions,
      message: `chore: delete avatar ${safeName}`
    });

    if (!syncRes.ok) {
      console.error('[deleteAvatar git sync error]', syncRes.error);
    }

    return true;
  });
}

/** Avatarning ismini tahrirlash */
function editAvatarLabel(filename, newLabel) {
  return withAvatarLock(async () => {
    const safeName = path.basename(filename);
    const token = getGitHubToken();
    const remote = await fetchRemoteAvatarState(token);
    const labels = Object.assign({}, remote.labels || {}, avatarFiles.getLabels());
    labels[safeName] = (newLabel || '').trim();
    avatarFiles.saveLabels(labels);
    avatarFiles.clearCache();

    const syncRes = await commitChangesToGitHub({
      files: [
        { path: 'avatar/labels.json', content: Buffer.from(JSON.stringify(labels, null, 2)) }
      ],
      message: `chore: rename ${safeName} to ${newLabel}`
    });

    if (!syncRes.ok) {
      console.error('[editAvatarLabel git sync error]', syncRes.error);
    }

    return { ok: true, gitSynced: !!syncRes.ok, gitError: syncRes.ok ? null : syncRes.error };
  });
}

/** Avatarning rasmini (va ixtiyoriy ravishda ismini) almashtirish */
function replaceAvatar({ filename, buffer, label, mode, prompt }) {
  return withAvatarLock(async () => {
    const safeName = path.basename(filename);
    const avatarDir = path.join(config.root, 'avatar');
    const thumbDir = path.join(avatarDir, 'thumb');

    if (!fs.existsSync(avatarDir)) fs.mkdirSync(avatarDir, { recursive: true });
    if (!fs.existsSync(thumbDir)) fs.mkdirSync(thumbDir, { recursive: true });

    const token = getGitHubToken();
    const remote = await fetchRemoteAvatarState(token);
    const labels = Object.assign({}, remote.labels || {}, avatarFiles.getLabels());
    const finalLabel = (label || '').trim() || labels[safeName] || safeName;

    const processed = await processImage(buffer, finalLabel, mode || 'orig', prompt);

    fs.writeFileSync(path.join(avatarDir, safeName), processed.full);
    fs.writeFileSync(path.join(thumbDir, safeName), processed.thumb);

    labels[safeName] = finalLabel;
    avatarFiles.saveLabels(labels);
    avatarFiles.clearCache();

    const syncRes = await commitChangesToGitHub({
      files: [
        { path: `avatar/${safeName}`, content: processed.full },
        { path: `avatar/thumb/${safeName}`, content: processed.thumb },
        { path: 'avatar/labels.json', content: Buffer.from(JSON.stringify(labels, null, 2)) }
      ],
      message: `chore: replace avatar ${safeName} (${finalLabel})`
    });

    if (!syncRes.ok) {
      console.error('[replaceAvatar git sync error]', syncRes.error);
    }

    return {
      filename: safeName,
      label: finalLabel,
      fullUrl: `/avatar/${safeName}`,
      thumbUrl: `/avatar/thumb/${safeName}`,
      gitSynced: !!syncRes.ok,
      gitError: syncRes.ok ? null : syncRes.error
    };
  });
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
  replaceAvatar,
  deleteAvatar,
  editAvatarLabel
};
