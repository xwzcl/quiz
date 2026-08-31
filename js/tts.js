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

  /* ------------------------------------------------- brauzer ovozi (zaxira) */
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
    const s = String(text || '').replace(/\s+/g, ' ').trim();
    if (!s || muted) return false;
    stop();
    try {
      if (await serverSay(s)) return true;
    } catch (e) {}
    return browserSay(s);
  }

  // Bir nechta jumlani navbat bilan (birinchisi tugagach ikkinchisi) o'qish.
  async function sayLines(lines) {
    for (let i = 0; i < lines.length; i++) {
      if (muted) return;
      const ok = await say(lines[i]);
      if (!ok) return; // ovoz umuman ishlamasa — davom etmaymiz
      await new Promise((r) => setTimeout(r, 220));
    }
  }

  QZ.tts = {
    say: say,
    sayLines: sayLines,
    stop: stop,
    toggle: toggle,
    isMuted: isMuted,
    setMuted: setMuted
  };
})();
