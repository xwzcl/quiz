/* =========================================================================
   Quizzy Live — savol turlari (yagona manba: brauzer + server birga ishlatadi)
   ========================================================================= */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.QTYPES = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_POINTS = 1000;

  /* ---------------------------------------------------------------- turlar */
  const TYPES = {
    buttons: { id: 'buttons', scored: true, icon: 'buttons' },
    checkboxes: { id: 'checkboxes', scored: true, icon: 'checkboxes' },
    reorder: { id: 'reorder', scored: true, icon: 'reorder' },
    range: { id: 'range', scored: true, icon: 'range' },
    location: { id: 'location', scored: true, icon: 'location' },
    pinpoint: { id: 'pinpoint', scored: true, icon: 'pinpoint' },
    type: { id: 'type', scored: true, icon: 'type' },
    info: { id: 'info', scored: false, icon: 'info' },
    match: { id: 'match', scored: true, icon: 'match', final: true }
  };

  const TYPE_ORDER = [
    'buttons',
    'checkboxes',
    'reorder',
    'range',
    'location',
    'pinpoint',
    'type',
    'info',
    'match'
  ];

  const uid = () => 'q' + Math.random().toString(36).slice(2, 9);

  /* --------------------------------------------------------- bo'sh savollar */
  function blank(type, lang) {
    const L = (uz, ru, en) => (lang === 'ru' ? ru : lang === 'en' ? en : uz);
    const q = { id: uid(), type: type, text: '', time: 20, points: MAX_POINTS, image: '' };
    switch (type) {
      case 'buttons':
        q.options = ['', '', '', ''];
        q.correct = 0;
        break;
      case 'checkboxes':
        q.options = ['', '', '', ''];
        // Kamida ikki to'g'ri javob shart — yangi savol ikkitasi bilan ochiladi.
        q.correctSet = [0, 1];
        break;
      case 'reorder':
        q.items = ['', '', '', ''];
        break;
      case 'range':
        q.range = { min: 0, max: 100, step: 1, answer: 50, tolerance: 5 };
        break;
      case 'location':
        q.location = { lat: 41.3111, lng: 69.2797, radiusKm: 250 };
        break;
      case 'pinpoint':
        q.pinpoint = { image: '', x: 0.5, y: 0.5, radius: 0.09 };
        break;
      case 'type':
        q.answer = '';
        q.accept = [];
        break;
      case 'info':
        q.note = '';
        q.time = 15;
        break;
      case 'match':
        q.pairs = [
          { left: '', right: '' },
          { left: '', right: '' },
          { left: '', right: '' },
          { left: '', right: '' }
        ];
        q.time = 40;
        q.text = L('Yakuniy savol: juftlarni moslashtiring', 'Финал: сопоставьте пары', 'Final: match the pairs');
        break;
    }
    return q;
  }

  /* ---------------------------------------------------------- normalizatsiya */
  const str = (v) => String(v == null ? '' : v).trim();
  const num = (v, d) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : d;
  };
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

  function normalize(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    let type = TYPES[src.type] ? src.type : 'buttons';
    // Bitta to'g'ri javobli "checkboxes" bo'lmaydi: kamida ikki to'g'ri javob
    // shart. Eski/AI savol bitta belgilangan bo'lsa savolni yo'qotmaymiz —
    // uni oddiy bir javobli "buttons" turiga o'giramiz.
    if (type === 'checkboxes') {
      const pre = (Array.isArray(src.correctSet) ? src.correctSet : []).filter(
        (i) => Number.isFinite(Number(i)) && Number(i) >= 0
      );
      if (new Set(pre.map(Number)).size < 2) type = 'buttons';
    }
    const q = {
      id: str(src.id) || uid(),
      type: type,
      text: str(src.text).slice(0, 400),
      image: typeof src.image === 'string' && src.image.length < 3e6 ? src.image : '',
      time: clamp(Math.round(num(src.time, 20)), 5, 300),
      points: clamp(Math.round(num(src.points, MAX_POINTS)), 0, 5000),
      explain: str(src.explain).slice(0, 240)
    };

    if (type === 'buttons' || type === 'checkboxes') {
      const opts = (Array.isArray(src.options) ? src.options : [])
        .map((o) => str(o).slice(0, 160))
        .slice(0, 6);
      while (opts.length < 2) opts.push('');
      q.options = opts;
      if (type === 'buttons') {
        // "checkboxes" dan o'girilgan bo'lsa to'g'ri javob correctSet[0] da.
        const fromSet =
          src.type === 'checkboxes' && Array.isArray(src.correctSet) && src.correctSet.length
            ? Math.round(num(src.correctSet[0], 0))
            : null;
        q.correct = clamp(fromSet == null ? Math.round(num(src.correct, 0)) : fromSet, 0, q.options.length - 1);
      } else {
        const set = (Array.isArray(src.correctSet) ? src.correctSet : [])
          .map((i) => Math.round(num(i, -1)))
          .filter((i) => i >= 0 && i < q.options.length);
        q.correctSet = Array.from(new Set(set)).sort((a, b) => a - b);
        // Kamida ikkitasi belgilangan bo'lsin (variantlar yetsa).
        for (let k = 0; k < q.options.length && q.correctSet.length < 2; k++) {
          if (q.correctSet.indexOf(k) < 0) q.correctSet.push(k);
        }
        q.correctSet.sort((a, b) => a - b);
      }
    } else if (type === 'reorder') {
      const items = (Array.isArray(src.items) ? src.items : [])
        .map((o) => str(o).slice(0, 160))
        .slice(0, 6);
      while (items.length < 2) items.push('');
      q.items = items;
    } else if (type === 'range') {
      const r = src.range || {};
      const min = num(r.min, 0);
      let max = num(r.max, 100);
      if (max <= min) max = min + 1;
      const step = Math.max(0.0001, num(r.step, 1));
      q.range = {
        min: min,
        max: max,
        step: step,
        answer: clamp(num(r.answer, (min + max) / 2), min, max),
        tolerance: Math.max(0, num(r.tolerance, (max - min) * 0.05))
      };
    } else if (type === 'location') {
      const l = src.location || {};
      q.location = {
        lat: clamp(num(l.lat, 41.3111), -85, 85),
        lng: clamp(num(l.lng, 69.2797), -180, 180),
        radiusKm: clamp(num(l.radiusKm, 250), 1, 5000)
      };
    } else if (type === 'pinpoint') {
      const p = src.pinpoint || {};
      q.pinpoint = {
        image: typeof p.image === 'string' && p.image.length < 4e6 ? p.image : '',
        x: clamp(num(p.x, 0.5), 0, 1),
        y: clamp(num(p.y, 0.5), 0, 1),
        radius: clamp(num(p.radius, 0.09), 0.02, 0.5)
      };
    } else if (type === 'type') {
      q.answer = str(src.answer).slice(0, 120);
      q.accept = (Array.isArray(src.accept) ? src.accept : [])
        .map((a) => str(a).slice(0, 120))
        .filter(Boolean)
        .slice(0, 8);
    } else if (type === 'info') {
      q.note = str(src.note).slice(0, 1200);
    } else if (type === 'match') {
      const pairs = (Array.isArray(src.pairs) ? src.pairs : [])
        .map((p) => ({ left: str(p && p.left).slice(0, 120), right: str(p && p.right).slice(0, 120) }))
        .slice(0, 6);
      while (pairs.length < 2) pairs.push({ left: '', right: '' });
      q.pairs = pairs;
    }
    return q;
  }

  /* -------------------------------------------------------------- to'liqmi? */
  function isComplete(q) {
    if (!q) return false;
    if (q.type === 'info') return !!(str(q.text) || str(q.note));
    if (!str(q.text)) return false;
    switch (q.type) {
      case 'buttons':
        return q.options.length >= 2 && q.options.every((o) => str(o));
      case 'checkboxes':
        // Tasdiqlash katakchasida kamida IKKI to'g'ri javob bo'lishi shart
        // (bitta to'g'ri javob uchun "buttons" turi bor) va hammasi to'g'ri
        // bo'lib qolmasligi kerak.
        return (
          q.options.length >= 3 &&
          q.options.every((o) => str(o)) &&
          q.correctSet.length >= 2 &&
          q.correctSet.length < q.options.length
        );
      case 'reorder':
        return q.items.length >= 2 && q.items.every((o) => str(o));
      case 'range':
        return Number.isFinite(q.range.answer);
      case 'location':
        return Number.isFinite(q.location.lat) && Number.isFinite(q.location.lng);
      case 'pinpoint':
        return !!q.pinpoint.image;
      case 'type':
        return !!str(q.answer);
      case 'match':
        return q.pairs.length >= 2 && q.pairs.every((p) => str(p.left) && str(p.right));
      default:
        return false;
    }
  }

  /* ------------------------------------------------ o'yinchiga yuborish (javobsiz) */
  function publicView(q) {
    const p = {
      id: q.id,
      type: q.type,
      text: q.text,
      image: q.image || '',
      time: q.time,
      points: q.points
    };
    switch (q.type) {
      case 'buttons':
      case 'checkboxes':
        p.options = q.options.slice();
        if (q.type === 'checkboxes') p.pick = q.correctSet.length;
        break;
      case 'reorder':
        p.items = shuffleStable(q.items);
        break;
      case 'range':
        p.range = { min: q.range.min, max: q.range.max, step: q.range.step };
        break;
      case 'location':
        p.location = { radiusKm: q.location.radiusKm };
        break;
      case 'pinpoint':
        p.pinpoint = { image: q.pinpoint.image };
        break;
      case 'info':
        p.note = q.note;
        break;
      case 'match':
        p.left = q.pairs.map((x) => x.left);
        p.right = shuffleStable(q.pairs.map((x) => x.right));
        break;
    }
    return p;
  }

  function shuffleStable(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    // agar tasodifan asl tartib chiqsa — bittasini surib qo'yamiz
    if (a.length > 1 && a.every((v, i) => v === arr[i])) a.push(a.shift());
    return a;
  }

  /* ------------------------------------------------------- to'g'ri javob ko'rinishi */
  function answerView(q) {
    const extra = q.explain ? { explain: q.explain } : {};
    switch (q.type) {
      case 'buttons':
        return Object.assign(extra, { correct: q.correct });
      case 'checkboxes':
        return Object.assign(extra, { correctSet: q.correctSet.slice() });
      case 'reorder':
        return Object.assign(extra, { order: q.items.slice() });
      case 'range':
        return Object.assign(extra, { answer: q.range.answer, tolerance: q.range.tolerance });
      case 'location':
        return Object.assign(extra, { lat: q.location.lat, lng: q.location.lng, radiusKm: q.location.radiusKm });
      case 'pinpoint':
        return Object.assign(extra, { x: q.pinpoint.x, y: q.pinpoint.y, radius: q.pinpoint.radius });
      case 'type':
        return Object.assign(extra, { answer: q.answer, accept: q.accept.slice() });
      case 'match':
        return Object.assign(extra, { pairs: q.pairs.map((p) => ({ left: p.left, right: p.right })) });
      default:
        return extra;
    }
  }

  /* =========================================================================
     BALL HISOBLASH
     Har savol 1000 balldan boshlanadi va vaqt o'tgani sari 0 ga tushadi.
     Javob belgilangan lahzada hisoblagich TO'XTAYDI — o'sha ball muzlatiladi.
     To'g'ri bo'lsa — muzlatilgan ball qo'shiladi (qisman javoblarga ulush).
     ========================================================================= */
  function liveScore(points, elapsedMs, limitMs) {
    if (!limitMs || limitMs <= 0) return 0;
    const left = 1 - elapsedMs / limitMs;
    return Math.max(0, Math.round(points * Math.max(0, Math.min(1, left))));
  }

  function cyrToLat(s) {
    if (!s || !/[\u0400-\u04FF]/.test(s)) return s;
    const map = {
      'а':'a','б':'b','в':'v','г':'g','д':'d','е':'e','ё':'yo','ж':'j',
      'з':'z','и':'i','й':'y','к':'k','л':'l','м':'m','н':'n','о':'o',
      'п':'p','р':'r','с':'s','т':'t','у':'u','ф':'f','х':'x','ц':'ts',
      'ч':'ch','ш':'sh','щ':'sh','ъ':'\'','ь':'','э':'e','ю':'yu','я':'ya',
      'ў':'o\'','қ':'q','ғ':'g\'','ҳ':'h'
    };
    return s
      .replace(/(^|[\s\p{P}])е/gu, '$1ye')
      .replace(/([аеёиоуўэюя])е/g, '$1ye')
      .replace(/[\u0400-\u04FF]/g, (ch) => (map[ch] !== undefined ? map[ch] : ch));
  }

  function norm(s) {
    let str = String(s == null ? '' : s).toLowerCase();
    str = cyrToLat(str);
    return str
      .replace(/[ʻʼ‘’`´']/g, "'")
      .replace(/[^\p{L}\p{N}']+/gu, ' ')
      .trim()
      .replace(/\s+/g, ' ');
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    const m = a.length;
    const n = b.length;
    if (!m) return n;
    if (!n) return m;
    let prev = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) {
        cur[j] = Math.min(
          prev[j] + 1,
          cur[j - 1] + 1,
          prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
        );
      }
      prev = cur;
    }
    return prev[n];
  }

  const R_EARTH = 6371;
  function haversine(a, b, c, d) {
    const rad = Math.PI / 180;
    const dLat = (c - a) * rad;
    const dLng = (d - b) * rad;
    const s =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a * rad) * Math.cos(c * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(s)));
  }

  /**
   * Javob ulushini (0..1) va to'g'ri/noto'g'ri holatini qaytaradi.
   * @returns {{ratio:number, correct:boolean, detail:object}}
   */
  function grade(q, ans) {
    const bad = { ratio: 0, correct: false, detail: {} };
    if (!q || ans == null) return bad;

    switch (q.type) {
      case 'buttons': {
        const ok = Number(ans.idx) === q.correct;
        return { ratio: ok ? 1 : 0, correct: ok, detail: { idx: Number(ans.idx) } };
      }
      case 'checkboxes': {
        const picked = Array.isArray(ans.set) ? Array.from(new Set(ans.set.map(Number))) : [];
        const right = picked.filter((i) => q.correctSet.indexOf(i) >= 0).length;
        const wrong = picked.length - right;
        const ratio = Math.max(0, (right - wrong) / q.correctSet.length);
        return {
          ratio: Math.min(1, ratio),
          correct: ratio >= 1,
          detail: { set: picked }
        };
      }
      case 'reorder': {
        const got = Array.isArray(ans.order) ? ans.order.map(String) : [];
        const want = q.items.map(String);
        if (got.length !== want.length) return bad;
        let hit = 0;
        for (let i = 0; i < want.length; i++) if (got[i] === want[i]) hit++;
        const ratio = hit / want.length;
        return { ratio: ratio, correct: hit === want.length, detail: { order: got } };
      }
      case 'range': {
        const v = Number(ans.value);
        if (!Number.isFinite(v)) return bad;
        const diff = Math.abs(v - q.range.answer);
        const tol = q.range.tolerance || (q.range.max - q.range.min) * 0.05;
        let ratio;
        if (diff <= tol) ratio = 1;
        else ratio = Math.max(0, 1 - (diff - tol) / Math.max(tol * 3, (q.range.max - q.range.min) * 0.25));
        return { ratio: ratio, correct: diff <= tol, detail: { value: v, diff: diff } };
      }
      case 'location': {
        const la = Number(ans.lat);
        const ln = Number(ans.lng);
        if (!Number.isFinite(la) || !Number.isFinite(ln)) return bad;
        const dist = haversine(la, ln, q.location.lat, q.location.lng);
        const r = q.location.radiusKm;
        let ratio;
        if (dist <= r) ratio = 1;
        else ratio = Math.max(0, 1 - (dist - r) / (r * 3));
        return { ratio: ratio, correct: dist <= r, detail: { lat: la, lng: ln, distKm: Math.round(dist) } };
      }
      case 'pinpoint': {
        const x = Number(ans.x);
        const y = Number(ans.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return bad;
        const d = Math.hypot(x - q.pinpoint.x, y - q.pinpoint.y);
        const r = q.pinpoint.radius;
        let ratio;
        if (d <= r) ratio = 1;
        else ratio = Math.max(0, 1 - (d - r) / (r * 3));
        return { ratio: ratio, correct: d <= r, detail: { x: x, y: y, dist: d } };
      }
      case 'type': {
        const got = norm(ans.text);
        if (!got) return bad;
        const pool = [q.answer].concat(q.accept || []).map(norm).filter(Boolean);
        if (pool.indexOf(got) >= 0) return { ratio: 1, correct: true, detail: { text: ans.text } };
        // apostrof farqini e'tiborsiz qoldiramiz (o'zbek imlosi)
        const bare = (s) => s.replace(/'/g, '');
        if (pool.some((w) => bare(w) === bare(got)))
          return { ratio: 1, correct: true, detail: { text: ans.text } };
        // kichik xatoliklarga (1 harf) yarim ball
        for (let i = 0; i < pool.length; i++) {
          const w = pool[i];
          const tol = w.length > 8 ? 2 : w.length > 4 ? 1 : 0;
          if (tol && levenshtein(got, w) <= tol) {
            return { ratio: 0.6, correct: false, detail: { text: ans.text, near: true } };
          }
        }
        return { ratio: 0, correct: false, detail: { text: ans.text } };
      }
      case 'match': {
        const map = ans.map && typeof ans.map === 'object' ? ans.map : {};
        let hit = 0;
        q.pairs.forEach((p) => {
          if (norm(map[p.left]) && norm(map[p.left]) === norm(p.right)) hit++;
        });
        const ratio = hit / q.pairs.length;
        return { ratio: ratio, correct: hit === q.pairs.length, detail: { map: map, hit: hit } };
      }
      default:
        return bad;
    }
  }

  function clone(q) {
    if (!q) return null;
    return JSON.parse(JSON.stringify(q));
  }

  return {
    MAX_POINTS,
    clone,
    TYPES,
    TYPE_ORDER,
    uid,
    blank,
    normalize,
    isComplete,
    publicView,
    answerView,
    liveScore,
    grade,
    norm,
    haversine
  };
});
