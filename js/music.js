/* Host fon musiqasi: /mp3 ichidan tasodifiy trek tanlanadi. */
(function () {
  'use strict';
  let tracks = [], audio, volume = .45, muted = false, loaded = false;
  function paint() { const w = document.getElementById('musicControls'), b = document.getElementById('musicToggleBtn'), r = document.getElementById('musicVolume'); if (w) w.hidden = !tracks.length; if (b) b.textContent = muted ? 'рџ”‡' : 'рџ”Љ'; if (r) r.value = Math.round(volume * 100); }
  async function load() { if (loaded) return tracks; loaded = true; try { const r = await fetch('/api/music'); const d = await r.json(); tracks = d.ok && Array.isArray(d.tracks) ? d.tracks : []; } catch (e) {} paint(); return tracks; }
  async function start() { await load(); if (!tracks.length || muted) return; const src = tracks[(Math.random() * tracks.length) | 0]; if (!audio) { audio = new Audio(); audio.loop = true; } if (!audio.src.endsWith(src)) audio.src = src; audio.volume = volume; try { await audio.play(); } catch (e) {} }
  function stop() { if (audio) { audio.pause(); audio.currentTime = 0; } }
  function setVolume(v) { volume = Math.max(0, Math.min(1, Number(v))); if (audio && !muted) audio.volume = volume; paint(); }
  function toggle() { muted = !muted; if (muted) stop(); else start(); paint(); }
  function duck() { if (!audio || audio.paused) return; audio.volume = Math.min(volume, .12); setTimeout(() => { if (audio && !muted) audio.volume = volume; }, 12000); }
  window.QZ = window.QZ || {}; window.QZ.music = { load, start, stop, setVolume, toggle, duck };
})();

