/* =========================================================================
   Ovoz (TTS) — natijalarni ovoz chiqarib e'lon qilish.
   Savollar o'qilmaydi; faqat o'yin oxirida 3-, 2-, 1- o'rin e'lon qilinadi.

   Birinchi navbatda serverdagi /api/tts (Azure yoki navoiy-ai.uz) ishlatiladi
   — o'zbekcha talaffuzi yaxshi. Server sozlanmagan yoki xato bo'lsa,
   brauzerning o'z ovozi (speechSynthesis) zaxira sifatida ishlaydi.
   ========================================================================= */
(function () {
  'use strict';

  const QZ = window.QZ;
  let audio = null;
  let muted = QZ.store.get('quizzy_tts_off') === '1';

  function isMuted() {
    return muted;
  }
  function setMuted(v) {
    muted = !!v;
    if (muted) stop();
    QZ.store.set('quizzy_tts_off', muted ? '1' : '0');
  }
  function toggle() {
    setMuted(!muted);
    return muted;
  }

  function stop() {
    if (audio) {
      try {
        audio.pause();
      } catch (e) {}
      audio = null;
    }
    if (window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch (e) {}
    }
  }

  /* --------------------------------------------------- raqamlarni so'z bilan
     Ovoz mexanizmi o'zbekcha raqamlarni har doim to'g'ri o'qimaydi (masalan
     "0 ball" -> "oh ball"). Shuning uchun matndagi raqamlarni o'qishdan oldin
     o'zimiz so'zga aylantiramiz: "0" -> "nol", "1250" -> "bir ming ikki yuz
     ellik". */
  const ONES = ['nol', 'bir', 'ikki', 'uch', "to'rt", 'besh', 'olti', 'yetti', 'sakkiz', "to'qqiz"];
  const TENS = ['', "o'n", 'yigirma', "o'ttiz", 'qirq', 'ellik', 'oltmish', 'yetmish', 'sakson', "to'qson"];

  function under1000(n) {
    const parts = [];
    const h = Math.floor(n / 100);
    const t = Math.floor((n % 100) / 10);
    const o = n % 10;
    if (h) parts.push((h > 1 ? ONES[h] + ' ' : '') + 'yuz');
    if (t) parts.push(TENS[t]);
    if (o) parts.push(ONES[o]);
    return parts.join(' ');
  }

  function numToWords(n) {
    if (!Number.isFinite(n)) return String(n);
    if (n === 0) return ONES[0];
    if (n < 0) return 'minus ' + numToWords(-n);
    const out = [];
    const mln = Math.floor(n / 1e6);
    const ming = Math.floor((n % 1e6) / 1000);
    const qol = n % 1000;
    if (mln) out.push(under1000(mln) + ' million');
    if (ming) out.push(under1000(ming) + ' ming');
    if (qol) out.push(under1000(qol));
    return out.join(' ');
  }

  // Matndagi butun sonlarni so'zga aylantiradi. Juda uzun sonlar (masalan
  // yil-oy-kun yozuvlari) o'zgarmasdan qoladi.
  function spellNumbers(text) {
    return String(text).replace(/\d+/g, (m) => {
      if (m.length > 7) return m;
      return numToWords(parseInt(m, 10));
    });
  }

  /* -------------------------------------------------------- brauzer ovozi */
  // Ko'p brauzerlarda o'zbekcha ovoz yo'q — eng yaqinini (uz -> tr -> ru)
  // tanlaymiz, talaffuz 100% to'g'ri bo'lmasligi mumkin.
  function pickVoice() {
    if (!window.speechSynthesis) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    if (!voices.length) return null;
    return (
      voices.find((v) => /^uz/i.test(v.lang)) ||
      voices.find((v) => /^tr/i.test(v.lang)) ||
      voices.find((v) => /^ru/i.test(v.lang)) ||
      null
    );
  }

  function browserSay(text) {
    if (!window.speechSynthesis) return Promise.resolve(false);
    return new Promise((resolve) => {
      const speak = () => {
        const u = new SpeechSynthesisUtterance(text);
        const v = pickVoice();
        if (v) {
          u.voice = v;
          u.lang = v.lang;
        } else {
          u.lang = 'uz-UZ';
        }
        // Hayajon bilan, yo'g'onroq ovozda o'qilsin (pitch pasaytirilgan).
        u.rate = 1;
        u.pitch = 0.8;
        u.volume = 1;
        u.onend = () => resolve(true);
        u.onerror = () => resolve(false);
        try {
          window.speechSynthesis.speak(u);
        } catch (e) {
          resolve(false);
        }
      };
      if (window.speechSynthesis.getVoices().length) speak();
      else window.speechSynthesis.addEventListener('voiceschanged', speak, { once: true });
    });
  }

  /* -------------------------------------------------------- server ovozi */
  async function serverSay(text) {
    const cfg = (QZ.state.config && QZ.state.config.tts) || {};
    if (!cfg.enabled) return false;
    const r = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: text })
    });
    if (!r.ok) return false;
    const blob = await r.blob();
    if (!blob || blob.size < 500) return false;
    const url = URL.createObjectURL(blob);
    return new Promise((resolve) => {
      stop();
      audio = new Audio(url);
      audio.volume = 1;
      const done = (ok) => {
        URL.revokeObjectURL(url);
        resolve(ok);
      };
      audio.onended = () => done(true);
      audio.onerror = () => done(false);
      audio.play().catch(() => done(false));
    });
  }

  // Bitta matnni ovoz chiqarib o'qish. Server ishlamasa — brauzer ovozi.
  async function say(text) {
    const s = spellNumbers(String(text || '').replace(/\s+/g, ' ').trim());
    if (!s || muted) return false;
    stop();
    try {
      if (await serverSay(s)) return true;
    } catch (e) {}
    return browserSay(s);
  }

  // Bir nechta jumlani navbat bilan (birinchisi tugagach ikkinchisi) o'qish.
  // MUHIM: bitta jumla tasodifan ishlamay qolsa (masalan tarmoq xatosi)
  // ham qolganlarini o'qishga urinib ko'ramiz — aks holda (masalan
  // "3-o'rin" gapida xato bo'lsa) ism va sovg'a haqidagi gaplar umuman
  // aytilmay, sovg'a videosi kutilganidan ANCHA ERTA boshlanib qolardi.
  async function sayLines(lines) {
    for (let i = 0; i < lines.length; i++) {
      if (muted) return;
      await say(lines[i]);
      await new Promise((r) => setTimeout(r, 220));
    }
  }

  // Navbat bilan o'qish: lobbida bir vaqtda 2-3 o'quvchi qo'shilsa, keyingi
  // e'lon oldingisini kesib tashlamasin — matnlar ketma-ket o'qiladi.
  let chain = Promise.resolve();
  function sayQueued(text) {
    chain = chain.then(() => say(text)).catch(() => false);
    return chain;
  }

  QZ.tts = {
    say: say,
    sayLines: sayLines,
    sayQueued: sayQueued,
    stop: stop,
    toggle: toggle,
    isMuted: isMuted,
    setMuted: setMuted
  };
})();
