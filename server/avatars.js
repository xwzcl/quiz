'use strict';
/* =========================================================================
   Avatar rasmlari — loyiha ildizidagi `avatar/` papkasi.
   Papka bo'sh yoki yo'q bo'lsa bo'sh ro'yxat qaytadi va mijoz ichki SVG
   avatarlarga qaytadi (hech narsa buzilmaydi).
   Ro'yxat 30 sekundga keshlanadi: har bir o'yinchi qo'shilganda diskni
   qayta o'qimaymiz, lekin yangi rasm tashlansa tez ko'rinadi.
   ========================================================================= */

const fs = require('fs');
const path = require('path');
const config = require('./config');

const TTL_MS = 30e3;
const RE = /\.(png|jpe?g|webp|svg|avif)$/i;

let cache = [];
let at = 0;

/** `avatar/` papkasidagi fayl nomlari (tartiblangan). */
function files() {
  const now = Date.now();
  if (now - at < TTL_MS) return cache;
  at = now;
  try {
    cache = fs
      .readdirSync(path.join(config.root, 'avatar'))
      .filter((name) => RE.test(name) && name.charAt(0) !== '.')
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  } catch (e) {
    cache = [];
  }
  return cache;
}

/** Mijozga yuboriladigan ko'rinish: [{ id, label }]. */
function list() {
  return files().map((name) => ({ id: name, label: name.replace(/\.[a-z0-9]+$/i, '') }));
}

/** Tasodifiy rasm nomi yoki null (papka bo'sh bo'lsa). */
function random() {
  const f = files();
  if (!f.length) return null;
  return f[(Math.random() * f.length) | 0];
}

module.exports = { files, list, random };
