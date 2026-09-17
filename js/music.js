/* =========================================================================
   Host fon musiqasi: /mp3 ichidan tasodifiy trek tanlanadi.

   Boshqaruv paneli bir nechta joyda turadi (lobbi va o'yin ekrani), shuning
   uchun element ID'si emas, `[data-music]` belgisi bo'yicha topiladi — bir
   xil ID'ni ikki marta yozib bo'lmaydi. Qaysi paneldan ovoz o'zgartirilsa,
   hammasi bir vaqtda yangilanadi (holat bitta joyda saqlanadi).
   ========================================================================= */
(function () {
  'use strict';

  let tracks = [];
  let audio = null;
  let volume = 0.45;
  let muted = false;
  let loading = null;
  // Treklar ro'yxati bir marta muvaffaqiyatli olinganini bildiradi. Xato
  // bo'lsa `false` qoladi va keyingi chaqiruvda qaytadan urinib ko'riladi —
  // aks holda bitta uzilgan so'rov musiqa panelini butunlay yashirib qo'yardi.
  let ready = false;
  // Pauza — host o'yinni to'xtatganda. `wasPlaying` pauzadan chiqishda
  // musiqani faqat oldin yangrab turgan bo'lsa qaytadan yoqish uchun.
  let wasPlaying = false;

  function panels() {
    return Array.prototype.slice.call(document.querySelectorAll('[data-music]'));
  }

  function paint() {
    panels().forEach((w) => {
      // Ro'yxat kelmaguncha panel yashirilmaydi (avval shu sababli lobbidagi
      // tugma ko'rinmay qolgan edi); faqat rostdan trek bo'lmasa yashiriladi.
      w.hidden = ready && !tracks.length;
      const b = w.querySelector('[data-music-toggle]');
      const r = w.querySelector('[data-music-volume]');
      if (b) {
        b.textContent = muted ? '🔇' : '🔊';
        b.setAttribute('aria-pressed', muted ? 'true' : 'false');
        b.title = muted ? 'Musiqani yoqish' : 'Musiqani o‘chirish';
      }
      if (r) r.value = Math.round(volume * 100);
    });
  }

  function load() {
    if (ready) return Promise.resolve(tracks);
    if (loading) return loading;
    loading = fetch('/api/music')
      .then((r) => r.json())
      .then((d) => {
        tracks = d && d.ok && Array.isArray(d.tracks) ? d.tracks : [];
        ready = true;
      })
      .catch(() => {})
      .then(() => {
        loading = null;
        paint();
        return tracks;
      });
    return loading;
  }

  async function start() {
    await load();
    if (!tracks.length || muted) return;
    cancelStopAfter();
    ducked = false;
    const src = tracks[(Math.random() * tracks.length) | 0];
    if (!audio) {
      audio = new Audio();
      audio.loop = true;
    }
    if (!audio.src || !audio.src.endsWith(src)) audio.src = src;
    audio.volume = volume;
    try {
      await audio.play();
      wasPlaying = true;
    } catch (e) {}
  }

  function stop() {
    wasPlaying = false;
    ducked = false;
    if (fadeTimer) {
      clearInterval(fadeTimer);
      fadeTimer = null;
    }
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
  }

  /** O'yin pauza qilinganda — musiqa ham to'xtaydi, lekin joyini saqlaydi. */
  function pause() {
    if (!audio) return;
    wasPlaying = !audio.paused;
    audio.pause();
  }

  /** Pauzadan chiqish — musiqa o'sha joyidan davom etadi. */
  function resume() {
    if (!audio || muted || !wasPlaying) return;
    audio.volume = targetVol();
    audio.play().catch(() => {});
  }

  function setVolume(v) {
    volume = Math.max(0, Math.min(1, Number(v) || 0));
    if (audio && !muted) audio.volume = targetVol();
    // Ovoz 0 ga tushirilsa — bu ham "o'chirilgan" holat, belgisi mos bo'lsin.
    paint();
  }

  function toggle() {
    muted = !muted;
    if (muted) {
      // O'chirishda trekni boshiga qaytarmaymiz — qayta yoqilsa davom etadi.
      if (audio) audio.pause();
    } else if (audio && audio.src) {
      audio.volume = targetVol();
      audio.play().catch(() => {});
      wasPlaying = true;
    } else {
      start();
    }
    paint();
  }

  /* ------------------------------------------------------------ ducking
     Natijalar ovoz bilan e'lon qilinayotganda musiqa pasayadi (gap ustidan
     yangramaydi), e'lon tugagach yumshoq ravishda o'z ovoziga qaytadi.
     Avval bu 12 sekundlik taymer edi — e'lon uzun bo'lsa musiqa gap ustiga
     chiqib ketardi. */
  const DUCK_VOL = 0.03;
  let ducked = false;
  let fadeTimer = null;
  let stopTimer = null;

  function targetVol() {
    return ducked ? Math.min(volume, DUCK_VOL) : volume;
  }

  // Ovozni `to` ga bosqichma-bosqich olib boradi (keskin sakrash bo'lmasin).
  function fadeTo(to, ms, done) {
    if (fadeTimer) {
      clearInterval(fadeTimer);
      fadeTimer = null;
    }
    if (!audio) {
      if (done) done();
      return;
    }
    const from = audio.volume;
    const steps = Math.max(1, Math.round(ms / 50));
    let i = 0;
    fadeTimer = setInterval(() => {
      i++;
      if (!audio) {
        clearInterval(fadeTimer);
        fadeTimer = null;
        return;
      }
      audio.volume = Math.max(0, Math.min(1, from + ((to - from) * i) / steps));
      if (i >= steps) {
        clearInterval(fadeTimer);
        fadeTimer = null;
        if (done) done();
      }
    }, 50);
  }

  /** Ovoz (TTS) boshlanishida — musiqani pasaytiradi. */
  function duckStart() {
    ducked = true;
    if (!audio || audio.paused || muted) return;
    fadeTo(targetVol(), 400);
  }

  /** Ovoz tugaganda — musiqa yana o'z (baland) ovoziga qaytadi. */
  function duckEnd() {
    ducked = false;
    if (!audio || audio.paused || muted) return;
    fadeTo(volume, 900);
  }

  /** `ms` dan keyin musiqani yumshoq o'chiradi (natijalar ekranida 30 sekund). */
  function stopAfter(ms) {
    if (stopTimer) clearTimeout(stopTimer);
    stopTimer = setTimeout(() => {
      stopTimer = null;
      if (!audio || audio.paused) return stop();
      fadeTo(0, 1500, () => {
        stop();
        if (audio) audio.volume = volume;
      });
    }, Math.max(0, ms | 0));
  }

  function cancelStopAfter() {
    if (stopTimer) {
      clearTimeout(stopTimer);
      stopTimer = null;
    }
  }

  /** Eski nom — savol o'qilganda pasaytirish (moslik uchun saqlangan). */
  function duck() {
    duckStart();
  }

  /** Barcha panellardagi tugma/slayderni bir marta ulaydi. */
  function wire() {
    panels().forEach((w) => {
      if (w.dataset.musicWired) return;
      w.dataset.musicWired = '1';
      const b = w.querySelector('[data-music-toggle]');
      const r = w.querySelector('[data-music-volume]');
      if (b) b.addEventListener('click', toggle);
      if (r) r.addEventListener('input', () => setVolume(Number(r.value) / 100));
    });
    paint();
  }

  window.QZ = window.QZ || {};
  window.QZ.music = {
    load: load,
    start: start,
    stop: stop,
    pause: pause,
    resume: resume,
    setVolume: setVolume,
    toggle: toggle,
    duck: duck,
    duckStart: duckStart,
    duckEnd: duckEnd,
    stopAfter: stopAfter,
    cancelStopAfter: cancelStopAfter,
    wire: wire,
    isMuted: () => muted
  };
})();
