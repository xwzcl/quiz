/* =========================================================================
   Tugma bosish ovozi — oldindan tayyorlangan qisqa "click" tovushi.
   Har bosishda QAYTA GENERATSIYA QILINMAYDI (bu sekinlik/qattiqlik
   keltirib chiqaradi) — bir marta xotiraga yuklanadi, keyin faqat
   qayta ijro etiladi.
   ========================================================================= */
(function () {
  'use strict';

  // Qisqa (~70ms), tez so'nadigan "tik" tovushi — WAV, base64 ko'rinishida
  var CLICK_B64 =
    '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';

  var POOL_SIZE = 4;
  var pool = [];
  var idx = 0;
  var ready = false;

  function ensurePool() {
    if (ready) return;
    for (var i = 0; i < POOL_SIZE; i++) {
      var a = new Audio('data:audio/wav;base64,' + CLICK_B64);
      a.preload = 'auto';
      a.volume = 0.3;
      pool.push(a);
    }
    ready = true;
  }

  function click() {
    try {
      ensurePool();
      var a = pool[idx];
      idx = (idx + 1) % pool.length;
      a.currentTime = 0;
      var p = a.play();
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }

  /* ------------------------------------------- javob/natija ovozlari
     WAV emas, Web Audio API orqali oddiy signal — oldindan yuklash
     shart emas, har qanday tovush balandligini generatsiya qiladi. */
  var actx = null;
  function ctx() {
    if (!actx) {
      var C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      actx = new C();
    }
    if (actx.state === 'suspended') {
      try {
        actx.resume();
      } catch (e) {}
    }
    return actx;
  }
  function tone(freq, dur, type, vol, delay) {
    try {
      var c = ctx();
      if (!c) return;
      var t0 = c.currentTime + (delay || 0);
      var osc = c.createOscillator();
      var gain = c.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(vol || 0.2, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain).connect(c.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    } catch (e) {}
  }
  // Javobni belgilash/yuborish — qisqa, sezilarli "pop"
  function select() {
    tone(523, 0.09, 'triangle', 0.22);
    tone(784, 0.12, 'triangle', 0.16, 0.04);
  }
  // To'g'ri javob — ko'tarilib boruvchi quvnoq ohang
  function correct() {
    tone(659, 0.11, 'sine', 0.24);
    tone(880, 0.16, 'sine', 0.22, 0.09);
  }
  // Noto'g'ri javob — past, xira signal
  function wrong() {
    tone(220, 0.22, 'sawtooth', 0.16);
  }
  // Lobbiga yangi o'yinchi qo'shildi — qisqa, yumshoq "ding-ding"
  // (host ekranida yangraydi, o'qituvchi ekranga qaramasa ham sezadi).
  function join() {
    tone(784, 0.1, 'sine', 0.2);
    tone(1046, 0.16, 'sine', 0.18, 0.09);
  }

  window.SFX = { click: click, select: select, correct: correct, wrong: wrong, join: join };
})();
