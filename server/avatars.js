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

const LABELS = {
  '01.webp': 'Al-Xorazmiy',
  '02.webp': 'Ibn Sino',
  '03.webp': 'Mirzo Ulug‘bek',
  '04.webp': 'Abu Rayhon Beruniy',
  '05.webp': 'Alisher Navoiy',
  '06.webp': 'Amir Temur',
  '07.webp': 'Steve Jobs',
  '08.webp': 'Elon Musk',
  '09.webp': 'Lionel Messi',
  '10.webp': 'Cristiano Ronaldo',
  '11.webp': 'Michael Jordan',
  '12.webp': 'Mark Zuckerberg',
  '13.webp': 'Leonardo da Vinci',
  '14.webp': 'Walt Disney',
  '15.webp': 'Nelson Mandela',
  '16.webp': 'Jennie (BLACKPINK)',
  '17.webp': 'Benjamin Franklin',
  '18.webp': 'Lee Jae-yong (Samsung)',
  '19.webp': 'Adam Mosseri (Instagram)',
  '20.webp': 'Neal Mohan (YouTube)',
  '21.webp': 'Zulfiyaxonim',
  '22.webp': 'To‘maris',
  '23.webp': 'Zulfiya',
  '24.webp': 'Nodirabegim',
  '25.webp': 'Uvaysiy',
  '26.webp': 'Lisa (BLACKPINK)',
  '27.webp': 'Rosé (BLACKPINK)',
  '28.webp': 'Jisoo (BLACKPINK)',
  '29.webp': 'Bill Gates (Microsoft)',
  '30.webp': 'Pavel Durov (Telegram)',
  '31.webp': 'Albert Einstein',
  '32.webp': 'Nikola Tesla',
  '33.webp': 'Jaloliddin Manguberdi',
  '34.webp': 'Zahiriddin Muhammad Bobur',
  '35.webp': 'Muhammad Ali',
  '36.webp': 'Mahmudxo‘ja Behbudiy',
  '37.webp': 'Ishoqxon Ibrat',
  '38.webp': 'Neymar Jr.',
  '39.webp': 'Abdulla Avloniy',
  '40.webp': 'Munavvarqori',
  '41.webp': 'Abdurauf Fitrat',
  '42.webp': 'Abu Nasr Forobiy',
  '43.webp': 'Arastu (Aristotel)',
  '44.webp': 'Isaak Nyuton',
  '45.webp': 'Mariya Kyuri',
  '46.webp': 'Konfutsiy',
  '47.webp': 'Soniya Safarova',
  '49.webp': 'MADINA LOVE(A)',
  '50.webp': 'Qobilov Obidjon (AI Innovator)',
  '51.webp': "SINO (O'zbekiston roboti)"
};

function clearCache() {
  at = 0;
  cache = [];
}

function getLabels() {
  try {
    const p = path.join(config.root, 'avatar', 'labels.json');
    if (fs.existsSync(p)) {
      return Object.assign({}, LABELS, JSON.parse(fs.readFileSync(p, 'utf8')));
    }
  } catch (e) {}
  return Object.assign({}, LABELS);
}

function saveLabels(map) {
  try {
    const p = path.join(config.root, 'avatar', 'labels.json');
    fs.writeFileSync(p, JSON.stringify(map, null, 2), 'utf8');
  } catch (e) {
    console.error('[avatars.saveLabels]', e.message);
  }
}

/** Mijozga yuboriladigan ko'rinish: [{ id, label }]. */
function list() {
  const labels = getLabels();
  return files().map((name) => ({
    id: name,
    label: labels[name] || name.replace(/\.[a-z0-9]+$/i, '')
  }));
}

/** Tasodifiy rasm nomi yoki null (papka bo'sh bo'lsa). */
function random() {
  const f = files();
  if (!f.length) return null;
  return f[(Math.random() * f.length) | 0];
}

module.exports = { files, list, random, clearCache, getLabels, saveLabels };
