/* =========================================================================
   Avatarni katta ko'rish (avzoom)
   Sahifadagi HAR QANDAY avatar bosilganda rasm kattalashtirib ko'rsatiladi:
   o'quvchi lobbisi, host lobbisi, podium, reyting, "siz" kartochkasi,
   admin ro'yxati va yuqoridagi host chipi.
   Ishlash tartibi: document darajasida bitta "click" tinglovchi (delegatsiya) —
   ro'yxatlar qayta chizilganda ham qo'shimcha ulanish kerak emas.
   Istisno: `#avatarGrid` — o'sha yerda bosish AVATAR TANLASH, kattalashtirish
   emas (aks holda o'quvchi avatarini tanlay olmasdi).
   ========================================================================= */
(function () {
  'use strict';

  var SEL = '.av-badge, .av-svg, .av-img, .admin-av, .host-av, [data-avzoom]';
  var back = null;
  var box = null;
  var cap = null;
  var lastFocus = null;

  function el(id) {
    return document.getElementById(id);
  }

  function ready() {
    if (back) return true;
    back = el('avZoom');
    box = el('avZoomImg');
    cap = el('avZoomName');
    return !!(back && box && cap);
  }

  /** Avatar yonidagi ismni topadi (bo'lmasa bo'sh satr). */
  function labelFor(node) {
    var NAME = '.pod-nick, .rank-nick, .pd-nick, .p-name, .you-name, b, strong';
    var host = node.parentElement;
    for (var i = 0; i < 3 && host; i++) {
      var n = host.querySelector(NAME);
      var s = n ? String(n.textContent || '').trim() : '';
      if (s) return s.slice(0, 60);
      host = host.parentElement;
    }
    // Nomi alohida elementda emas, oddiy matn bo'lsa (lobbi chipi).
    var p = node.parentElement;
    var txt = p ? String(p.textContent || '').trim() : '';
    if (txt && txt.length <= 60) return txt;
    var alt = node.getAttribute && node.getAttribute('data-avzoom-name');
    return alt ? String(alt).slice(0, 60) : '';
  }

  /** `background-image: url(...)` dan manzilni ajratadi. */
  function bgUrl(node) {
    var v = '';
    try {
      v = window.getComputedStyle(node).backgroundImage || '';
    } catch (e) {
      return '';
    }
    var m = v.match(/url\((["']?)(.*?)\1\)/);
    return m ? m[2] : '';
  }

  function open(node) {
    if (!ready()) return;

    var img = node.matches('img') ? node : node.querySelector('img');
    var svg = node.matches('svg') ? node : node.querySelector('svg');

    box.innerHTML = '';

    // Manzillar DOM orqali beriladi (innerHTML emas) — begona belgilar
    // atributdan chiqib ketmaydi.
    var src = img ? img.getAttribute('src') : '';
    if (!src) src = bgUrl(node);

    if (src) {
      var big = document.createElement('img');
      big.className = 'avzoom-pic';
      big.alt = '';
      big.decoding = 'async';
      big.src = src;
      box.appendChild(big);
    } else if (svg) {
      var wrap = document.createElement('span');
      wrap.className = 'avzoom-svg';
      var copy = svg.cloneNode(true);
      copy.removeAttribute('width');
      copy.removeAttribute('height');
      wrap.appendChild(copy);
      box.appendChild(wrap);
    } else {
      // Rasmi ham, SVG'i ham yo'q (harf bilan ko'rsatilgan avatar)
      var letter = document.createElement('span');
      letter.className = 'avzoom-letter';
      letter.textContent = String(node.textContent || '?').trim().charAt(0) || '?';
      box.appendChild(letter);
    }

    var name = labelFor(node);
    cap.textContent = name;
    cap.hidden = !name;

    lastFocus = document.activeElement;
    back.hidden = false;
    document.body.classList.add('modal-open');
    var x = el('avZoomClose');
    if (x) x.focus();
  }

  function close() {
    if (!back || back.hidden) return;
    back.hidden = true;
    box.innerHTML = '';
    document.body.classList.remove('modal-open');
    if (lastFocus && lastFocus.focus) {
      try {
        lastFocus.focus();
      } catch (e) {}
    }
    lastFocus = null;
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    // oynaning o'zi: fon yoki ✕ bosilsa yopiladi
    if (t.closest('#avZoom')) {
      if (t.id === 'avZoom' || t.closest('#avZoomClose')) close();
      return;
    }

    var node = t.closest(SEL);
    if (!node) return;
    // avatar tanlash to'ri — bosish tanlash bo'lib qolsin
    if (node.closest('#avatarGrid')) return;
    // tugma ichidagi avatar (masalan "Tasodifiy") — tugma vazifasi buzilmasin
    if (node.closest('button') && !node.matches('[data-avzoom]')) return;

    e.preventDefault();
    open(node);
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') close();
  });

  window.avZoom = { open: open, close: close };
})();
