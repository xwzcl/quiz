/* ===== Quizzy — 15 minimal SVG avatar/sticker set =====
   Each entry: id, label (uz), hue (accent tint for the badge), body markup.
   Drawn on a 48×48 grid, stroke-based, currentColor-friendly. */
(function () {
  'use strict';

  const S = (d, extra) =>
    `<path d="${d}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"${extra || ''}/>`;

  const AVATARS = [
    {
      id: 'rocket',
      label: 'Raketa',
      tint: '#0D9488',
      svg:
        S('M24 6c5 5 7.5 11 7.5 17.5L24 31l-7.5-7.5C16.5 17 19 11 24 6Z') +
        S('M16.5 21 11 26.5l1.5 6.5 4-2M31.5 21 37 26.5l-1.5 6.5-4-2') +
        S('M21 36c1 3 3 5 3 5s2-2 3-5') +
        '<circle cx="24" cy="19" r="3.2" fill="currentColor"/>'
    },
    {
      id: 'robot',
      label: 'Robot',
      tint: '#0EA5A0',
      svg:
        S('M14 16h20v16H14z') +
        S('M24 10v6M10 22v6M38 22v6') +
        '<circle cx="24" cy="8.5" r="2.2" fill="currentColor"/>' +
        '<circle cx="19.5" cy="23" r="2.3" fill="currentColor"/>' +
        '<circle cx="28.5" cy="23" r="2.3" fill="currentColor"/>' +
        S('M20 28h8')
    },
    {
      id: 'cat',
      label: 'Mushuk',
      tint: '#2563A5',
      svg:
        S('M12 18 14 9l7 4.5M36 18 34 9l-7 4.5') +
        S('M24 13c7 0 12 5 12 11.5S31 37 24 37s-12-6-12-12.5S17 13 24 13Z') +
        '<circle cx="19.5" cy="24" r="2" fill="currentColor"/>' +
        '<circle cx="28.5" cy="24" r="2" fill="currentColor"/>' +
        S('M24 28v2M24 30c-1.5 1.8-4 1.5-4.5 0M24 30c1.5 1.8 4 1.5 4.5 0') +
        S('M8 26h6M34 26h6')
    },
    {
      id: 'alien',
      label: 'Alien',
      tint: '#2FA36B',
      svg:
        S('M24 8c8 0 13 6 13 13.5C37 31 30 40 24 40S11 31 11 21.5C11 14 16 8 24 8Z') +
        '<ellipse cx="18.5" cy="22" rx="3.2" ry="4.4" fill="currentColor"/>' +
        '<ellipse cx="29.5" cy="22" rx="3.2" ry="4.4" fill="currentColor"/>' +
        S('M21 32h6')
    },
    {
      id: 'star',
      label: 'Yulduz',
      tint: '#38BDF8',
      svg:
        S('M24 7l5.2 10.6 11.8 1.7-8.5 8.3 2 11.7L24 33.8 13.5 39.3l2-11.7L7 19.3l11.8-1.7Z') +
        '<circle cx="24" cy="24" r="2.4" fill="currentColor"/>'
    },
    {
      id: 'ghost',
      label: 'Arvoh',
      tint: '#14B8A6',
      svg:
        S('M12 38V22c0-6.6 5.4-12 12-12s12 5.4 12 12v16l-4-3-4 3-4-3-4 3-4-3-4 3Z') +
        '<circle cx="19.5" cy="22" r="2.2" fill="currentColor"/>' +
        '<circle cx="28.5" cy="22" r="2.2" fill="currentColor"/>' +
        S('M21 28c1.6 1.8 4.4 1.8 6 0')
    },
    {
      id: 'dino',
      label: 'Dino',
      tint: '#3B82C4',
      svg:
        S('M14 34c-3-2-4-6-2-10 2-4 7-6 11-6 6 0 10 3 11 8') +
        S('M34 26c3 1 5 4 4 8h-8') +
        S('M16 34v5M24 36v4M30 34v5') +
        S('M20 18l3-5 3 5') +
        '<circle cx="20" cy="24" r="1.9" fill="currentColor"/>'
    },
    {
      id: 'fox',
      label: 'Tulki',
      tint: '#4CAF7D',
      svg:
        S('M10 12c6 1 9 4 10.5 7M38 12c-6 1-9 4-10.5 7') +
        S('M24 17c7 0 11 5 11 10 0 6-5 11-11 11s-11-5-11-11c0-5 4-10 11-10Z') +
        '<circle cx="19.5" cy="26" r="1.9" fill="currentColor"/>' +
        '<circle cx="28.5" cy="26" r="1.9" fill="currentColor"/>' +
        S('M24 30v2.5M21 34c1.8 1.6 4.2 1.6 6 0')
    },
    {
      id: 'planet',
      label: 'Sayyora',
      tint: '#1D8FA8',
      svg:
        '<circle cx="24" cy="22" r="11" fill="none" stroke="currentColor" stroke-width="2.4"/>' +
        S('M8 30c6 4 26 4 32-4') +
        S('M15 15c3 1.5 4 4 4 7')
    },
    {
      id: 'bolt',
      label: 'Chaqmoq',
      tint: '#06B6D4',
      svg:
        S('M27 6 13 27h9l-2 15 15-22h-9l3-14Z') +
        S('M38 12h3M8 36h3')
    },
    {
      id: 'owl',
      label: "Boyo'g'li",
      tint: '#5B8DB8',
      svg:
        S('M24 10c8 0 13 6 13 14s-5 14-13 14-13-6-13-14 5-14 13-14Z') +
        '<circle cx="19" cy="22" r="4.6" fill="none" stroke="currentColor" stroke-width="2.2"/>' +
        '<circle cx="29" cy="22" r="4.6" fill="none" stroke="currentColor" stroke-width="2.2"/>' +
        '<circle cx="19" cy="22" r="1.7" fill="currentColor"/>' +
        '<circle cx="29" cy="22" r="1.7" fill="currentColor"/>' +
        S('M24 27l-2 3h4l-2-3ZM13 12l3 3M35 12l-3 3')
    },
    {
      id: 'pizza',
      label: 'Pitsa',
      tint: '#22A06B',
      svg:
        S('M24 8 40 36c-10 5-22 5-32 0L24 8Z') +
        S('M14 30c6 2.6 14 2.6 20 0') +
        '<circle cx="24" cy="20" r="2" fill="currentColor"/>' +
        '<circle cx="19" cy="28" r="2" fill="currentColor"/>' +
        '<circle cx="29" cy="28" r="2" fill="currentColor"/>'
    },
    {
      id: 'wave',
      label: "To'lqin",
      tint: '#0F8B8D',
      svg:
        S('M6 18c4-4 8-4 12 0s8 4 12 0 8-4 12 0') +
        S('M6 27c4-4 8-4 12 0s8 4 12 0 8-4 12 0') +
        S('M6 36c4-4 8-4 12 0s8 4 12 0 8-4 12 0')
    },
    {
      id: 'diamond',
      label: 'Olmos',
      tint: '#4FB3C9',
      svg:
        S('M15 12h18l7 10-16 18L8 22l7-10Z') +
        S('M8 22h32M15 12l5 10 4 18M33 12l-5 10-4 18')
    },
    {
      id: 'mushroom',
      label: "Qo'ziqorin",
      tint: '#3D9A8B',
      svg:
        S('M9 24c0-8 6.7-14 15-14s15 6 15 14H9Z') +
        S('M19 24v9a5 5 0 0 0 10 0v-9') +
        '<circle cx="18" cy="18" r="2.2" fill="currentColor"/>' +
        '<circle cx="29" cy="17" r="2.6" fill="currentColor"/>'
    }
  ];

  const byId = {};
  AVATARS.forEach((a) => (byId[a.id] = a));

  /* ------------------------------------------------- rasmli avatarlar
     Loyiha ildizidagi `avatar/` papkasiga rasm tashlansa (`/api/avatars`
     ro'yxatini qaytaradi), o'quvchi shu rasmlardan tanlaydi. Papka bo'sh
     bo'lsa pastdagi ichki SVG avatarlar ishlatiladi — hech narsa buzilmaydi.
     `id` = fayl nomi (masalan "01.webp"), manzili = "avatar/<id>". */
  let IMAGES = [];
  const imgById = {};

  let avatarVersion = Date.now();
  function setImages(list) {
    avatarVersion = Date.now();
    IMAGES = (list || [])
      .map((it) => {
        const id = String((it && it.id) || it || '').trim();
        if (!id || id.indexOf('/') >= 0 || id.indexOf('..') >= 0) return null;
        return {
          id: id,
          label: (it && it.label) || id.replace(/\.[a-z0-9]+$/i, ''),
          tint: 'var(--brand)',
          src: 'avatar/' + encodeURIComponent(id) + '?v=' + avatarVersion,
          thumb: 'avatar/thumb/' + encodeURIComponent(id) + '?v=' + avatarVersion
        };
      })
      .filter(Boolean);
    IMAGES.forEach((a) => (imgById[a.id] = a));
    return IMAGES;
  }

  /** O'quvchiga ko'rsatiladigan ro'yxat: rasmlar bo'lsa rasmlar, aks holda SVG. */
  function avatarList() {
    return IMAGES.length ? IMAGES : AVATARS;
  }

  /** Returns an <svg> (yoki <img>) string for an avatar id. */
  function avatarSvg(id, cls, useThumb) {
    const img = imgById[id];
    if (img) {
      const srcUrl = useThumb && img.thumb ? img.thumb : img.src;
      return (
        '<img class="' +
        (cls || 'av-svg') +
        ' av-img" src="' +
        srcUrl +
        '" onerror="if(this.src!=\'' +
        img.src +
        '\')this.src=\'' +
        img.src +
        '\'" alt="" width="96" height="96" loading="lazy" decoding="async">'
      );
    }
    const a = byId[id] || AVATARS[0];
    return (
      '<svg class="' +
      (cls || 'av-svg') +
      '" viewBox="0 0 48 48" aria-hidden="true" style="color:' +
      a.tint +
      '">' +
      a.svg +
      '</svg>'
    );
  }

  /** Avatar badge (rounded tile + svg) used in lists, lobby, podium. */
  function avatarBadge(id, size, useThumb) {
    const a = imgById[id] || byId[id] || AVATARS[0];
    const thumb = useThumb !== undefined ? useThumb : !size || size <= 64;
    return (
      '<span class="av-badge' +
      (imgById[id] ? ' av-badge-img' : '') +
      '" style="--av:' +
      a.tint +
      (size ? ';--av-size:' + size + 'px' : '') +
      '">' +
      avatarSvg(id, '', thumb) +
      '</span>'
    );
  }

  window.QUIZZY_AVATARS = AVATARS;
  window.avatarSvg = avatarSvg;
  window.avatarBadge = avatarBadge;
  window.avatarList = avatarList;
  window.setAvatarImages = setImages;
})();
