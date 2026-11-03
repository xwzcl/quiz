/* =========================================================================
   Quizzy Live — quiz muharriri (barcha savol turlari + AI generatsiya)
   ========================================================================= */
(function () {
  'use strict';

  const QZ = window.QZ;
  const QT = window.QTYPES;
  const $ = QZ.$;
  const $$ = QZ.$$;
  const t = QZ.t;
  const esc = QZ.esc;
  const state = QZ.state;

  let openId = null; // ochiq turgan savol kartasi
  // "Yana savol qo'shish" tugmasi shu manbani qayta ishlatadi (exclude bilan).
  let lastAiPayload = null;

  /* ------------------------------------------------------------- ikonkalar */
  const ICONS = {
    buttons:
      '<rect x="3" y="4" width="8" height="7" rx="2"/><rect x="13" y="4" width="8" height="7" rx="2"/><rect x="3" y="13" width="8" height="7" rx="2"/><rect x="13" y="13" width="8" height="7" rx="2"/>',
    checkboxes:
      '<rect x="3" y="4" width="7" height="7" rx="2"/><rect x="3" y="13" width="7" height="7" rx="2"/><path d="M13 7.5h8M13 16.5h8"/><path d="M4.6 7.4l1.3 1.3 2.4-2.6"/>',
    reorder: '<path d="M8 5h13M8 12h13M8 19h13"/><path d="M4 4.5v4M2.6 6.2 4 4.6l1.4 1.6"/><path d="M4 19.5v-4M2.6 17.8 4 19.4l1.4-1.6"/>',
    range: '<path d="M3 12h18"/><circle cx="9" cy="12" r="3"/><path d="M6 6v2M12 6v2M18 6v2"/>',
    location: '<path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11Z"/><circle cx="12" cy="10" r="2.6"/>',
    pinpoint: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="15" cy="14" r="3"/><path d="M15 9v1.5M15 17.5V19M10 14h1.5M18.5 14H20"/>',
    type: '<rect x="3" y="6" width="18" height="12" rx="3"/><path d="M7 10.5h4M7 14h8"/>',
    ai: '<path d="M12 3v3M12 18v3M4.9 7.5l2.6 1.5M16.5 15l2.6 1.5M4.9 16.5l2.6-1.5M16.5 9l2.6-1.5"/><circle cx="12" cy="12" r="3.4"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.8v.2"/>',
    match: '<path d="M4 7h6M4 17h6M14 7h6M14 17h6"/><path d="M10 7c3 0 1 10 4 10M10 17c3 0 1-10 4-10"/>'
  };

  function icon(name, cls) {
    return (
      '<svg class="' +
      (cls || 'qt-ico') +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (ICONS[name] || ICONS.info) +
      '</svg>'
    );
  }

  const PICKER = ['buttons', 'checkboxes', 'reorder', 'range', 'location', 'pinpoint', 'type', 'ai', 'info', 'match'];

  /* ---------------------------------------------------------------- helper */
  function qs() {
    return state.quiz.questions;
  }
  function byId(id) {
    return qs().find((q) => q.id === id);
  }
  function idx(id) {
    return qs().findIndex((q) => q.id === id);
  }
  function saveDraft() {
    try {
      QZ.store.set(
        'quizzy_draft',
        JSON.stringify({ title: $('#quizTitle').value || '', time: state.quiz.time, questions: qs() })
      );
    } catch (e) {}
  }
  function loadDraft() {
    try {
      const d = JSON.parse(QZ.store.get('quizzy_draft') || 'null');
      if (d && Array.isArray(d.questions) && d.questions.length) {
        state.quiz.questions = d.questions.map(QT.normalize);
        state.quiz.time = d.time || 20;
        $('#quizTitle').value = d.title || '';
        return true;
      }
    } catch (e) {}
    return false;
  }

  /** Final (match) savolini doim oxirida saqlaydi. */
  function reorderFinal() {
    const list = qs();
    const fi = list.findIndex((q) => q.type === 'match');
    if (fi >= 0 && fi !== list.length - 1) list.push(list.splice(fi, 1)[0]);
  }

  function completeCount() {
    return qs().filter((q) => QT.isComplete(q)).length;
  }

  /* ================================================================ RENDER */
  function render() {
    if (!$('#qList')) return;
    reorderFinal();
    const list = qs();
    const wrap = $('#qList');

    if (!list.length) {
      wrap.innerHTML =
        '<div class="empty-card">' +
        icon('buttons', 'empty-ico') +
        '<p>' + esc(t('needQuestions')) + '</p></div>';
    } else {
      wrap.innerHTML = list.map((q, i) => card(q, i, list.length)).join('');
      if (openId) {
        const box = wrap.querySelector('.qcard[data-id="' + openId + '"]');
        if (box) mountBody(box, byId(openId));
      }
    }
    $('#qCountPill').textContent = completeCount() + ' ' + t('qCount');
    const st = $('#startGameBtn');
    if (st) st.disabled = completeCount() === 0;
    saveDraft();
  }

  function card(q, i, total) {
    const open = q.id === openId;
    const complete = QT.isComplete(q);
    const isFinal = q.type === 'match';
    const title = q.text || (q.type === 'info' ? q.note : '') || t('qTextPh');
    return (
      '<article class="qcard' + (open ? ' is-open' : '') + (isFinal ? ' is-final' : '') + '" data-id="' + q.id + '">' +
      '<header class="qcard-head" data-act="toggle">' +
      '<span class="qcard-num">' + (isFinal ? '★' : i + 1) + '</span>' +
      '<span class="qtype-chip">' + icon(q.type) + '<span>' + esc(t('t_' + q.type)) + '</span></span>' +
      '<span class="qcard-title">' + esc(String(title).slice(0, 90)) + '</span>' +
      (isFinal ? '<span class="final-badge">' + esc(t('finalBadge')) + '</span>' : '') +
      (complete ? '' : '<span class="warn-chip">' + esc(t('incompleteQ')) + '</span>') +
      '<span class="qcard-meta">' + q.time + t('secShort') + ' · ' + q.points + '</span>' +
      '<span class="qcard-tools">' +
      (isFinal
        ? ''
        : '<button type="button" data-act="up" ' + (i === 0 ? 'disabled' : '') + ' aria-label="' + esc(t('up')) + '">' + arrow('up') + '</button>' +
          '<button type="button" data-act="down" ' + (i >= total - 1 || (total > 1 && qs()[i + 1] && qs()[i + 1].type === 'match') ? 'disabled' : '') + ' aria-label="' + esc(t('down')) + '">' + arrow('down') + '</button>' +
          '<button type="button" data-act="dup" aria-label="' + esc(t('dup')) + '">' + dupIco() + '</button>') +
      '<button type="button" data-act="del" class="is-danger" aria-label="' + esc(t('del')) + '">' + xIco() + '</button>' +
      '</span></header>' +
      '<div class="qcard-body"></div>' +
      '</article>'
    );
  }

  const arrow = (d) =>
    '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    (d === 'up' ? '<path d="M10 15.5V5M5.5 9.5 10 5l4.5 4.5"/>' : '<path d="M10 4.5V15M5.5 10.5 10 15l4.5-4.5"/>') +
    '</svg>';
  const dupIco = () =>
    '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="7" y="7" width="9" height="9" rx="2"/><path d="M13 4.5H5.5A1.5 1.5 0 0 0 4 6v7.5"/></svg>';
  const xIco = () =>
    '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8"/></svg>';

  /* -------------------------------------------------------- karta ichi */
  function mountBody(box, q) {
    const body = box.querySelector('.qcard-body');
    body.innerHTML = bodyHtml(q);
    if (q.type === 'location') initMapEditor(body, q);
    if (q.type === 'pinpoint') initPinEditor(body, q);
  }

  function field(label, inner) {
    return '<label class="field"><span>' + esc(label) + '</span>' + inner + '</label>';
  }

  function bodyHtml(q) {
    let h = '<div class="qedit">';

    /* umumiy: savol matni */
    if (q.type === 'info') {
      h +=
        field(t('qLabel'), '<input type="text" data-act="text" value="' + esc(q.text) + '" placeholder="' + esc(t('qTextPh')) + '" />') +
        field(t('infoBody'), '<textarea data-act="note" rows="4" placeholder="' + esc(t('infoBody')) + '">' + esc(q.note) + '</textarea>');
    } else {
      h += field(t('qLabel'), '<textarea data-act="text" rows="2" placeholder="' + esc(t('qTextPh')) + '">' + esc(q.text) + '</textarea>');
    }

    /* turga xos */
    switch (q.type) {
      case 'buttons':
      case 'checkboxes': {
        const multi = q.type === 'checkboxes';
        h +=
          '<p class="hint">' + esc(multi ? t('correctHintMulti') : t('correctHint')) + '</p>' +
          '<div class="opt-list">' +
          q.options
            .map((o, j) => {
              const on = multi ? q.correctSet.indexOf(j) >= 0 : q.correct === j;
              return (
                '<div class="opt-row opt-' + (j % 4) + (on ? ' is-correct' : '') + '">' +
                '<span class="opt-key">' + String.fromCharCode(65 + j) + '</span>' +
                '<input type="text" data-act="opt" data-j="' + j + '" value="' + esc(o) + '" placeholder="' + esc(t('optionPh')) + ' ' + (j + 1) + '" />' +
                '<button type="button" class="mark' + (on ? ' is-on' : '') + '" data-act="mark" data-j="' + j + '" aria-label="' + esc(t('correctHint')) + '">' + checkIco() + '</button>' +
                (q.options.length > 2
                  ? '<button type="button" class="opt-del" data-act="optdel" data-j="' + j + '" aria-label="' + esc(t('del')) + '">' + xIco() + '</button>'
                  : '') +
                '</div>'
              );
            })
            .join('') +
          '</div>' +
          (q.options.length < 6 ? '<button type="button" class="btn btn-quiet btn-sm" data-act="optadd">' + esc(t('addOption')) + '</button>' : '');
        break;
      }
      case 'reorder':
        h +=
          '<p class="hint">' + esc(t('orderHint')) + '</p>' +
          '<div class="opt-list">' +
          q.items
            .map(
              (o, j) =>
                '<div class="opt-row opt-' + (j % 4) + '">' +
                '<span class="opt-key">' + (j + 1) + '</span>' +
                '<input type="text" data-act="item" data-j="' + j + '" value="' + esc(o) + '" placeholder="' + esc(t('optionPh')) + ' ' + (j + 1) + '" />' +
                (q.items.length > 2
                  ? '<button type="button" class="opt-del" data-act="itemdel" data-j="' + j + '" aria-label="' + esc(t('del')) + '">' + xIco() + '</button>'
                  : '') +
                '</div>'
            )
            .join('') +
          '</div>' +
          (q.items.length < 6 ? '<button type="button" class="btn btn-quiet btn-sm" data-act="itemadd">' + esc(t('addItem')) + '</button>' : '');
        break;

      case 'range':
        h +=
          '<div class="grid-4">' +
          field(t('rangeMin'), '<input type="number" data-act="r-min" value="' + q.range.min + '" />') +
          field(t('rangeMax'), '<input type="number" data-act="r-max" value="' + q.range.max + '" />') +
          field(t('rangeStep'), '<input type="number" data-act="r-step" min="0.001" step="any" value="' + q.range.step + '" />') +
          field(t('rangeTol'), '<input type="number" data-act="r-tol" min="0" step="any" value="' + q.range.tolerance + '" />') +
          '</div>' +
          field(
            t('rangeAnswer'),
            '<div class="range-edit"><input type="range" data-act="r-ans" min="' + q.range.min + '" max="' + q.range.max + '" step="' + q.range.step + '" value="' + q.range.answer + '" />' +
              '<input type="number" class="range-num" data-act="r-ansn" step="any" value="' + q.range.answer + '" /></div>'
          );
        break;

      case 'location':
        h +=
          '<p class="hint">' + esc(t('locHint')) + '</p>' +
          '<div class="map-edit"><div class="map-box" data-map></div>' +
          '<div class="map-side">' +
          field(t('locRadius'), '<input type="number" data-act="l-r" min="1" max="5000" value="' + q.location.radiusKm + '" />') +
          '<p class="coord" data-coord>' + q.location.lat.toFixed(4) + ', ' + q.location.lng.toFixed(4) + '</p>' +
          '</div></div>';
        break;

      case 'pinpoint':
        h +=
          '<p class="hint">' + esc(t('pinHint')) + '</p>' +
          '<div class="pin-edit">' +
          (q.pinpoint.image
            ? '<div class="pin-stage" data-pin><img src="' + q.pinpoint.image + '" alt="" /><span class="pin-dot" style="left:' + q.pinpoint.x * 100 + '%;top:' + q.pinpoint.y * 100 + '%;--pr:' + q.pinpoint.radius * 100 + '%"></span></div>'
            : '<div class="pin-empty">' + icon('pinpoint', 'empty-ico') + '</div>') +
          '<div class="pin-side">' +
          '<button type="button" class="btn btn-quiet btn-sm" data-act="pinimg">' + esc(t('uploadImage')) + '</button>' +
          (q.pinpoint.image ? '<button type="button" class="btn btn-quiet btn-sm" data-act="pinimgdel">' + esc(t('removeImage')) + '</button>' : '') +
          field(t('pinRadius'), '<input type="range" data-act="p-r" min="0.02" max="0.35" step="0.01" value="' + q.pinpoint.radius + '" />') +
          '</div></div>';
        break;

      case 'type':
        h +=
          field(t('typeAnswer'), '<input type="text" data-act="answer" value="' + esc(q.answer) + '" />') +
          field(t('typeAccept'), '<input type="text" data-act="accept" value="' + esc(q.accept.join(', ')) + '" placeholder="…, …" />');
        break;

      case 'match':
        h +=
          '<div class="pair-list">' +
          '<div class="pair-head"><span>' + esc(t('matchLeft')) + '</span><span>' + esc(t('matchRight')) + '</span></div>' +
          q.pairs
            .map(
              (p, j) =>
                '<div class="pair-row">' +
                '<span class="opt-key">' + (j + 1) + '</span>' +
                '<input type="text" data-act="pair-l" data-j="' + j + '" value="' + esc(p.left) + '" />' +
                '<span class="pair-link">→</span>' +
                '<input type="text" data-act="pair-r" data-j="' + j + '" value="' + esc(p.right) + '" />' +
                (q.pairs.length > 2
                  ? '<button type="button" class="opt-del" data-act="pairdel" data-j="' + j + '" aria-label="' + esc(t('del')) + '">' + xIco() + '</button>'
                  : '') +
                '</div>'
            )
            .join('') +
          '</div>' +
          (q.pairs.length < 6 ? '<button type="button" class="btn btn-quiet btn-sm" data-act="pairadd">' + esc(t('addPair')) + '</button>' : '');
        break;
    }

    /* pastki qator */
    if (q.type !== 'pinpoint') {
      h +=
        '<div class="q-media">' +
        (q.image
          ? '<div class="q-media-prev"><img src="' + q.image + '" alt="" /><button type="button" data-act="imgdel" aria-label="' + esc(t('removeImage')) + '">' + xIco() + '</button></div>'
          : '<button type="button" class="btn btn-quiet btn-sm" data-act="img">' + esc(t('uploadImage')) + '</button>') +
        '</div>';
    }

    if (q.type !== 'info') {
      h += field(t('explainLabel'), '<input type="text" data-act="explain" value="' + esc(q.explain || '') + '" />');
    }

    h +=
      '<div class="qedit-foot">' +
      '<label class="mini-field"><span>' + esc(t('timeShort')) + '</span>' +
      '<input type="number" data-act="time" min="5" max="300" value="' + q.time + '" /><i>' + t('secShort') + '</i></label>' +
      (q.type === 'info'
        ? ''
        : '<label class="mini-field"><span>' + esc(t('pointsLabel')) + '</span><input type="number" data-act="points" min="0" max="5000" step="100" value="' + q.points + '" /></label>') +
      '<button type="button" class="btn btn-quiet btn-sm" data-act="close">' + esc(t('collapse')) + '</button>' +
      '</div></div>';

    return h;
  }

  const checkIco = () =>
    '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 10.5 8.5 14 15 6.5"/></svg>';

  /* ============================================================== HODISALAR */
  function wireList() {
    const list = $('#qList');

    list.addEventListener('click', (e) => {
      const box = e.target.closest('.qcard');
      if (!box) return;
      const q = byId(box.dataset.id);
      if (!q) return;
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      const j = btn.dataset.j != null ? +btn.dataset.j : -1;

      switch (act) {
        case 'toggle':
          openId = openId === q.id ? null : q.id;
          render();
          if (openId) {
            const el = $('.qcard[data-id="' + openId + '"]');
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
          return;
        case 'close':
          openId = null;
          return render();
        case 'up': {
          const i = idx(q.id);
          if (i > 0) qs().splice(i - 1, 0, qs().splice(i, 1)[0]);
          return render();
        }
        case 'down': {
          const i = idx(q.id);
          if (i < qs().length - 1) qs().splice(i + 1, 0, qs().splice(i, 1)[0]);
          return render();
        }
        case 'dup': {
          const copy = QT.normalize(JSON.parse(JSON.stringify(q)));
          copy.id = QT.uid();
          qs().splice(idx(q.id) + 1, 0, copy);
          return render();
        }
        case 'del': {
          qs().splice(idx(q.id), 1);
          if (openId === q.id) openId = null;
          return render();
        }
        case 'mark':
          if (q.type === 'buttons') q.correct = j;
          else {
            const at = q.correctSet.indexOf(j);
            if (at >= 0) {
              // Kamida ikki to'g'ri javob qolishi shart (aks holda bu oddiy
              // bir javobli savol — "buttons" turini tanlash kerak).
              if (q.correctSet.length > 2) q.correctSet.splice(at, 1);
            } else q.correctSet.push(j);
            q.correctSet.sort((a, b) => a - b);
          }
          return render();
        case 'optadd':
          q.options.push('');
          if (q.type === 'checkboxes') q.correctSet = q.correctSet.filter((i) => i < q.options.length);
          return render();
        case 'optdel':
          q.options.splice(j, 1);
          if (q.type === 'buttons') q.correct = Math.min(q.correct, q.options.length - 1);
          else {
            q.correctSet = q.correctSet.filter((i) => i !== j).map((i) => (i > j ? i - 1 : i));
            // Kamida ikkita to'g'ri javob qolsin.
            while (q.correctSet.length < 2 && q.correctSet.length < q.options.length) {
              for (let k = 0; k < q.options.length; k++) {
                if (q.correctSet.indexOf(k) < 0) { q.correctSet.push(k); break; }
              }
            }
            q.correctSet.sort((a, b) => a - b);
          }
          return render();
        case 'itemadd':
          q.items.push('');
          return render();
        case 'itemdel':
          q.items.splice(j, 1);
          return render();
        case 'pairadd':
          q.pairs.push({ left: '', right: '' });
          return render();
        case 'pairdel':
          q.pairs.splice(j, 1);
          return render();
        case 'img':
          return pickImage((dataUrl) => {
            q.image = dataUrl;
            render();
          });
        case 'imgdel':
          q.image = '';
          return render();
        case 'pinimg':
          return pickImage((dataUrl) => {
            q.pinpoint.image = dataUrl;
            render();
          });
        case 'pinimgdel':
          q.pinpoint.image = '';
          return render();
      }
    });

    /* matn kiritish — qayta chizmasdan */
    list.addEventListener('input', (e) => {
      const box = e.target.closest('.qcard');
      if (!box) return;
      const q = byId(box.dataset.id);
      const el = e.target;
      const act = el.dataset.act;
      if (!q || !act) return;
      const j = el.dataset.j != null ? +el.dataset.j : -1;
      const v = el.value;

      switch (act) {
        case 'text':
          q.text = v;
          box.querySelector('.qcard-title').textContent = v.slice(0, 90) || t('qTextPh');
          break;
        case 'note':
          q.note = v;
          break;
        case 'opt':
          q.options[j] = v;
          break;
        case 'item':
          q.items[j] = v;
          break;
        case 'answer':
          q.answer = v;
          break;
        case 'accept':
          q.accept = v.split(',').map((s) => s.trim()).filter(Boolean);
          break;
        case 'explain':
          q.explain = v;
          break;
        case 'pair-l':
          q.pairs[j].left = v;
          break;
        case 'pair-r':
          q.pairs[j].right = v;
          break;
        case 'time':
          q.time = Math.max(5, Math.min(300, parseInt(v, 10) || 20));
          box.querySelector('.qcard-meta').textContent = q.time + t('secShort') + ' · ' + q.points;
          break;
        case 'points':
          q.points = Math.max(0, Math.min(5000, parseInt(v, 10) || 0));
          box.querySelector('.qcard-meta').textContent = q.time + t('secShort') + ' · ' + q.points;
          break;
        case 'r-min':
          q.range.min = parseFloat(v) || 0;
          break;
        case 'r-max':
          q.range.max = parseFloat(v) || 0;
          break;
        case 'r-step':
          q.range.step = Math.max(0.001, parseFloat(v) || 1);
          break;
        case 'r-tol':
          q.range.tolerance = Math.max(0, parseFloat(v) || 0);
          break;
        case 'r-ans':
        case 'r-ansn': {
          q.range.answer = parseFloat(v);
          const other = box.querySelector(act === 'r-ans' ? '[data-act="r-ansn"]' : '[data-act="r-ans"]');
          if (other) other.value = v;
          break;
        }
        case 'l-r': {
          q.location.radiusKm = Math.max(1, Math.min(5000, parseFloat(v) || 250));
          if (box._circle) box._circle.setRadius(q.location.radiusKm * 1000);
          break;
        }
        case 'p-r': {
          q.pinpoint.radius = parseFloat(v);
          const dot = box.querySelector('.pin-dot');
          if (dot) dot.style.setProperty('--pr', q.pinpoint.radius * 100 + '%');
          break;
        }
      }
      markState(box, q);
      saveDraft();
    });

    list.addEventListener('change', (e) => {
      const box = e.target.closest('.qcard');
      if (!box) return;
      const q = byId(box.dataset.id);
      if (!q) return;
      if (['r-min', 'r-max', 'r-step'].indexOf(e.target.dataset.act) >= 0) render();
    });
  }

  function markState(box, q) {
    const ok = QT.isComplete(q);
    let chip = box.querySelector('.warn-chip');
    if (ok && chip) chip.remove();
    if (!ok && !chip) {
      chip = document.createElement('span');
      chip.className = 'warn-chip';
      chip.textContent = t('incompleteQ');
      box.querySelector('.qcard-meta').before(chip);
    }
    $('#qCountPill').textContent = completeCount() + ' ' + t('qCount');
    const st = $('#startGameBtn');
    if (st) st.disabled = completeCount() === 0;
  }

  /* ---------------------------------------------------------- rasm yuklash */
  function pickImage(cb) {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.onchange = () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      shrinkImage(f, 1280, 0.82).then(cb).catch(() => QZ.toast(t('aiError'), 'bad'));
    };
    inp.click();
  }

  function shrinkImage(file, maxSide, quality) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => {
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * scale);
          c.height = Math.round(img.height * scale);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL('image/jpeg', quality));
        };
        img.onerror = reject;
        img.src = fr.result;
      };
      fr.onerror = reject;
      fr.readAsDataURL(file);
    });
  }

  /* -------------------------------------------------------------- xarita */
  let leafletReady = null;
  function loadLeaflet() {
    if (leafletReady) return leafletReady;
    leafletReady = new Promise((resolve, reject) => {
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(css);
      const s = document.createElement('script');
      s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      s.onload = () => resolve(window.L);
      s.onerror = () => reject(new Error('leaflet'));
      document.head.appendChild(s);
    });
    return leafletReady;
  }

  function baseLayer(L) {
    return L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '© OpenStreetMap'
    });
  }

  function initMapEditor(body, q) {
    const el = body.querySelector('[data-map]');
    const box = body.closest('.qcard');
    loadLeaflet()
      .then((L) => {
        const map = L.map(el, { attributionControl: true }).setView([q.location.lat, q.location.lng], 4);
        baseLayer(L).addTo(map);
        const marker = L.marker([q.location.lat, q.location.lng]).addTo(map);
        const circle = L.circle([q.location.lat, q.location.lng], {
          radius: q.location.radiusKm * 1000,
          color: '#0d9488',
          fillColor: '#14b8a6',
          fillOpacity: 0.15,
          weight: 1.5
        }).addTo(map);
        box._circle = circle;
        map.on('click', (ev) => {
          q.location.lat = ev.latlng.lat;
          q.location.lng = ev.latlng.lng;
          marker.setLatLng(ev.latlng);
          circle.setLatLng(ev.latlng);
          const c = body.querySelector('[data-coord]');
          if (c) c.textContent = q.location.lat.toFixed(4) + ', ' + q.location.lng.toFixed(4);
          markState(box, q);
          saveDraft();
        });
        setTimeout(() => map.invalidateSize(), 120);
      })
      .catch(() => {
        el.innerHTML = '<p class="hint">' + esc(t('errConn')) + '</p>';
      });
  }

  function initPinEditor(body, q) {
    const stage = body.querySelector('[data-pin]');
    if (!stage) return;
    const box = body.closest('.qcard');
    stage.addEventListener('click', (e) => {
      const r = stage.getBoundingClientRect();
      q.pinpoint.x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      q.pinpoint.y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
      const dot = stage.querySelector('.pin-dot');
      dot.style.left = q.pinpoint.x * 100 + '%';
      dot.style.top = q.pinpoint.y * 100 + '%';
      markState(box, q);
      saveDraft();
    });
  }

  /* ============================================================ TUR TANLASH */
  function openPicker() {
    const m = $('#typeModal');
    $('#typeGrid').innerHTML = PICKER.map(
      (k) =>
        '<button type="button" class="type-card" data-type="' + k + '">' +
        '<span class="type-ico">' + icon(k, 'qt-ico') + '</span>' +
        '<b>' + esc(t('t_' + k)) + '</b><span>' + esc(t('t_' + k + '_d')) + '</span>' +
        (k === 'match' ? '<i class="final-badge">' + esc(t('finalBadge')) + '</i>' : '') +
        '</button>'
    ).join('');
    m.hidden = false;
    document.body.classList.add('modal-open');
  }
  function closePicker() {
    $('#typeModal').hidden = true;
    document.body.classList.remove('modal-open');
  }

  function addType(type) {
    closePicker();
    if (type === 'ai') {
      switchTab('topic');
      return;
    }
    if (type === 'match' && qs().some((q) => q.type === 'match')) {
      const f = qs().find((q) => q.type === 'match');
      openId = f.id;
      render();
      return;
    }
    const q = QT.normalize(QT.blank(type, QZ.lang()));
    q.time = type === 'match' ? 40 : state.quiz.time;
    qs().push(q);
    openId = q.id;
    render();
    const el = $('.qcard[data-id="' + q.id + '"]');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /* ================================================================== AI */
  let aiSource = 'topic';
  // Aynan qaysi tab faol ekanini saqlaydi (aiSource'dan farqli — u
  // yillik/togarak'ni ham "book" deb umumlashtiradi). Saqlashda
  // "source" maydoniga shu yoziladi — "Saqlangan testlar" sahifasida
  // qaysi bo'limdan yaratilganini bilish uchun.
  let sourceTab = 'topic';
  let pdfFile = null; // {name, base64, text, pages}

  const AI_TABS = ['topic', 'text', 'pdf', 'book', 'yillik', 'togarak'];

  function switchTab(name) {
    const isAi = AI_TABS.indexOf(name) >= 0;
    $$('#dashTabs button').forEach((b) => b.classList.toggle('is-on', b.dataset.tab === name));
    $('#panel-manual').classList.toggle('is-on', name === 'manual');
    $('#panel-ai').classList.toggle('is-on', isAi);
    $('#qCountPill').hidden = name !== 'manual';
    if (isAi) {
      refreshAiState();
      setSource(name);
    }
  }

  function refreshAiState() {
    const enabled = state.config.ai && state.config.ai.enabled;
    $('#aiNoKey').hidden = !!enabled;
    $('#aiBtn').disabled = !enabled;
  }

  function setSource(src) {
    // "Yillik reja"/"To'garak" boshqa ko'rinish (Fan->Sinf/guruh->dars
    // ro'yxati), lekin manba turi (aiSource) sifatida xuddi "book"dek
    // ishlaydi: barchasi bookTopicData'ga {file, text/mode, page, to}
    // yozadi va generate()/getIndividualSource() shundan o'qiydi.
    aiSource = src === 'yillik' || src === 'togarak' ? 'book' : src;
    sourceTab = src;
    $('#aiTopicWrap').hidden = src !== 'topic';
    $('#aiTextWrap').hidden = src !== 'text';
    $('#aiPdfWrap').hidden = src !== 'pdf';
    $('#aiBookWrap').hidden = src !== 'book';
    if ($('#aiYillikWrap')) $('#aiYillikWrap').hidden = src !== 'yillik';
    if ($('#aiTogarakWrap')) $('#aiTogarakWrap').hidden = src !== 'togarak';
    $('#aiStrictNote').hidden = src === 'topic';
    if ($('#aiTypesWrap')) $('#aiTypesWrap').hidden = src === 'book' || src === 'yillik' || src === 'togarak';
    if (src === 'book') loadBookToc();
    if (src === 'yillik') loadYillikToc();
    if (src === 'togarak') loadTogarakToc();
  }

  /* --- Kitob banki (navoiy-ai) --- */
  let bookToc = null; // { subject: { grade: [ {file,title,chapters} ] } }
  let bookTocLoaded = false;
  let bookTopicData = null; // { file, title, text, grade, subject, page, to, displayTitle }
  // Havola orqali ochilgan saqlangan individual test (AI qayta chaqirilmaydi)
  let savedIndividual = null; // { slug, title, grade, subject, topic, bookTitle, bookFile, pageFrom, pageTo }
  // Saqlangan testni TAHRIRLASH uchun ochilganda shu yerda uning havolasi
  // turadi — "O'zgarishlarni saqlash" shu slugning ustiga yozadi.
  let editingSlug = null;
  // Kitobdan/Yillik reja/To'garak'dan AI orqali tuzilgan (oddiy) test avtomat
  // saqlanadi — birinchi generatsiyada yaratilgan slug shu yerda turadi, shunda
  // qayta generatsiya qilinsa YANGI yozuv ochilmasdan, O'SHA yozuv yangilanadi.
  let fixedAutoSlug = null;
  // "Yana savol qo'shish": AYNI shu mavzu tugaganini bildiradi (bir marta
  // hech narsa topilmagandan keyin `true` bo'ladi). Shundan keyingi bosishda
  // OLDINGI mavzudan qo'shiladi — hammasi o'qituvchi qo'lda bosishi bilan,
  // birdaniga o'zi sakrab ketmaydi.
  let moreTopicExhausted = false;

  // "Yillik reja" (navoiy-ai.uz) — fan -> sinf -> chorak/yarim yillik -> darslar.
  let yillikToc = null;
  let yillikTocLoaded = false;

  // Avval "Amaliy mashg'ulot"/"Mashq" nomli bo'limlar ro'yxatdan butunlay
  // olib tashlanardi. Endi ular ham tanlanadi — AI promptida bu bo'limlarning
  // sarlavhasi/topshiriq matni savol sifatida ko'chirilmasligi, faqat o'sha
  // mavzu (masalan tajriba mavzusi) asosida haqiqiy savol tuzilishi
  // ta'kidlangan (server/ai.js), shuning uchun bu yerda cheklash shart emas.
  function bookSubtopics(ch) {
    return ch.subtopics && ch.subtopics.length ? ch.subtopics : [ch];
  }

  // Ba'zi kitoblar ikkita sinfni birga qamrab oladi (masalan "10-11-sinf
  // Informatika") — lekin TOC'da faylning "grade" maydoni faqat bittasi
  // (10) deb yozilgan, shuning uchun 11-sinf tanlaganda bu kitob umuman
  // topilmay qolardi. Fayl nomi/sarlavhasida "10-11" bo'lsa — shu kitobni
  // 11-sinf ro'yxatiga ham (nusxa sifatida) qo'shamiz.
  function linkCombinedGradeBooks(toc) {
    Object.keys(toc).forEach((subject) => {
      const grades = toc[subject];
      Object.keys(grades).forEach((g) => {
        grades[g].forEach((book) => {
          const m = /(\d+)-(\d+)/.exec(book.file || book.title || '');
          if (!m) return;
          [m[1], m[2]].forEach((og) => {
            if (og === g) return;
            if (!grades[og]) grades[og] = [];
            if (!grades[og].some((b) => b.file === book.file)) grades[og].push(book);
          });
        });
      });
    });
    return toc;
  }

  async function loadBookToc() {
    if (bookTocLoaded) return;
    const status = $('#bookStatus');
    status.textContent = 'Yuklanmoqda...';
    try {
      const r = await fetch('/api/books/toc');
      const d = await r.json();
      if (!d.ok) throw new Error(d.detail || d.error || 'bad');
      bookToc = linkCombinedGradeBooks(d.toc.subjects || d.toc);
      bookTocLoaded = true;
      status.textContent = '';
      const subjSel = $('#bookSubject');
      subjSel.innerHTML =
        '<option value="">— tanlang —</option>' +
        Object.keys(bookToc)
          .map((s) => '<option value="' + esc(s) + '">' + esc(s) + '</option>')
          .join('');
    } catch (e) {
      status.textContent = 'Kitoblar ro‘yxatini yuklab bo‘lmadi. Birozdan keyin qayta urinib ko‘ring. [' + e.message + ']';
    }
  }

  function onBookSubjectChange() {
    const subject = $('#bookSubject').value;
    const gradeSel = $('#bookGrade');
    $('#bookTopicList').innerHTML = '';
    bookTopicData = null;
    if (!subject || !bookToc[subject]) {
      gradeSel.innerHTML = '<option value="">— avval fanni tanlang —</option>';
      gradeSel.disabled = true;
      return;
    }
    const grades = Object.keys(bookToc[subject]).sort((a, b) => Number(a) - Number(b));
    gradeSel.innerHTML =
      '<option value="">— tanlang —</option>' +
      grades.map((g) => '<option value="' + esc(g) + '">' + esc(g) + '-sinf</option>').join('');
    gradeSel.disabled = false;
  }

  /* Saqlangan testlar xaritasi: "<mode>|<kitob fayli>|<from>|<to>" -> slug.
     Fan+sinf tanlanganda bir marta yuklanadi — shu orqali har bir band
     qatorida ⚡ belgisini (test allaqachon bor) ko'rsatamiz. */
  let savedMap = null;
  let savedMapKey = '';
  // Yangi test saqlangandan keyin (shu sahifada, qayta yuklanmasdan)
  // ⚡ belgisi darhol paydo bo'lishi uchun — aks holda eski kesh
  // "saqlangan testlar" ro'yxatida yangi qatorni ko'rmay qolardi.
  function invalidateSavedMap() {
    savedMapKey = '';
  }
  QZ.invalidateSavedMap = invalidateSavedMap;
  // Qatordagi ⚡ yonidagi ✕ (o'chirish) faqat shu testni o'chirish huquqi
  // bor bo'lsa (o'zi saqlagan yoki admin) ko'rsatiladi — boshqa o'qituvchi
  // saqlagan testni ko'rib turib ham o'chirishga urinib, xato ko'rmasin.
  let deletableSlugs = new Set();
  async function loadSavedMap(subject, grade) {
    const key = subject + '|' + grade;
    if (savedMapKey === key && savedMap) return savedMap;
    savedMap = new Map();
    deletableSlugs = new Set();
    savedMapKey = key;
    try {
      const token = state.session ? state.session.token : '';
      const qs =
        'subject=' + encodeURIComponent(subject) + '&grade=' + encodeURIComponent(grade) +
        (token ? '&token=' + encodeURIComponent(token) : '');
      const r = await fetch('/api/quizzes/list?' + qs);
      const d = await r.json();
      if (d.ok) {
        (d.quizzes || []).forEach((row) => {
          if (row.canDelete) deletableSlugs.add(row.slug);
          if (row.book_file && row.page_from != null) {
            savedMap.set(savedMapEntryKey(row.mode, row.book_file, row.page_from, row.page_to), row.slug);
          }
          // Kitobsiz (yoki bet topilmagan — "AI mavzu asosida") band uchun
          // book_file/from/to bo'lmaydi, shuning uchun bunday testlar
          // MAVZU MATNI bo'yicha ham indekslanadi — shu orqali ⚡ belgisi
          // ularda ham ishlaydi.
          if (row.topic) {
            savedMap.set(savedMapTopicKey(row.mode, row.subject, row.topic), row.slug);
          }
        });
      }
    } catch (e) {}
    return savedMap;
  }
  function savedMapEntryKey(mode, file, from, to) {
    return mode + '|' + file + '|' + from + '|' + (to == null ? '' : to);
  }
  function savedMapTopicKey(mode, subject, topic) {
    return mode + '|t|' + (subject || '') + '|' + String(topic || '').trim().toLowerCase();
  }
  function savedSlugFor(mode, file, from, to) {
    return savedMap ? savedMap.get(savedMapEntryKey(mode, file, from, to)) || null : null;
  }
  function savedSlugForTopic(mode, subject, topic) {
    return savedMap ? savedMap.get(savedMapTopicKey(mode, subject, topic)) || null : null;
  }

  /* Bitta band/dars qatori — "Test" va "Individual" tugmalari, saqlangan
     bo'lsa ⚡ belgisi bilan (bosilsa AI qayta chaqirilmasdan to'g'ridan-to'g'ri
     o'sha saqlangan testdan xona ochiladi). `topicLookup` — {subject, topic}
     — faylsiz ("AI mavzu asosida") bandlarda ⚡ni mavzu matni bo'yicha
     topish uchun. */
  function topicRowHtml(kind, key, label, pageTxt, file, from, to, topicBadge, topicLookup) {
    const testSlug = file
      ? savedSlugFor('fixed', file, from, to)
      : topicLookup
        ? savedSlugForTopic('fixed', topicLookup.subject, topicLookup.topic)
        : null;
    const indivSlug = file
      ? savedSlugFor('individual', file, from, to)
      : topicLookup
        ? savedSlugForTopic('individual', topicLookup.subject, topicLookup.topic)
        : null;
    const meta = topicBadge
      ? '<span class="badge-topic">' + esc(topicBadge) + '</span>'
      : pageTxt
        ? '<span class="topic-row-page">' + esc(pageTxt) + '</span>'
        : '';
    return (
      '<div class="topic-row" data-kind="' + kind + '" data-key="' + esc(key) + '">' +
      '<div class="topic-row-title">' + esc(label) + (meta ? ' ' + meta : '') + '</div>' +
      '<div class="topic-row-actions">' +
      '<button type="button" class="btn btn-sm ' + (testSlug ? 'btn-flash' : 'btn-test') + '" data-act="test"' +
      (testSlug ? ' data-slug="' + esc(testSlug) + '"' : '') + '>' + (testSlug ? '⚡ ' : '') + 'Test</button>' +
      (testSlug ? '<button type="button" class="row-edit" data-edit-slug="' + esc(testSlug) + '" title="Savollarni ko‘rib chiqish/tahrirlash">✏️</button>' : '') +
      (testSlug && deletableSlugs.has(testSlug) ? '<button type="button" class="row-del" data-del-slug="' + esc(testSlug) + '" title="Saqlangan testni o‘chirish">✕</button>' : '') +
      '<button type="button" class="btn btn-sm ' + (indivSlug ? 'btn-flash' : 'btn-indiv') + '" data-act="indiv"' +
      (indivSlug ? ' data-slug="' + esc(indivSlug) + '"' : '') + '>' + (indivSlug ? '⚡ ' : '') + 'Individual</button>' +
      (indivSlug && deletableSlugs.has(indivSlug) ? '<button type="button" class="row-del" data-del-slug="' + esc(indivSlug) + '" title="Saqlangan testni o‘chirish">✕</button>' : '') +
      '</div></div>'
    );
  }

  async function onBookGradeChange() {
    const subject = $('#bookSubject').value;
    const grade = $('#bookGrade').value;
    const listEl = $('#bookTopicList');
    bookTopicData = null;
    if (!subject || !grade || !bookToc[subject][grade]) {
      listEl.innerHTML = '';
      return;
    }
    listEl.innerHTML = '<p class="hint">Yuklanmoqda...</p>';
    await loadSavedMap(subject, grade);
    const rows = [];
    bookToc[subject][grade].forEach((book, bi) => {
      (book.chapters || []).forEach((ch, ci) => {
        const subs = bookSubtopics(ch);
        if (!subs.length) return;
        const bobNo = ci + 1;
        rows.push('<div class="topic-group-title">' + bobNo + '-bob: ' + esc(ch.title) + '</div>');
        subs.forEach((t, ti) => {
          const nextTopic = subs[ti + 1];
          const from = t.page;
          const to = nextTopic ? nextTopic.page : (book.chapters[ci + 1] ? book.chapters[ci + 1].page : null);
          const bandNo = bobNo + '.' + (ti + 1);
          rows.push(
            topicRowHtml('book', [bi, ci, ti].join(':'), bandNo + '-band: ' + t.title, t.page ? t.page + '-bet' : '', book.file, from, to)
          );
        });
      });
    });
    listEl.innerHTML = rows.join('') || '<p class="hint">Bu sinf uchun mundarija topilmadi.</p>';
  }

  /* Mavzu matnini yuklab bookTopicData'ni to'ldiradi. `o.from`/`o.to` —
     kitobdagi bet oralig'i ([from,to) — server/books.js). true/false qaytaradi. */
  async function fetchTopicText(o) {
    const status = $(o.statusSel || '#bookStatus');
    bookTopicData = null;
    if (status) status.textContent = 'Mavzu matni yuklanmoqda...';
    try {
      const qs = 'file=' + encodeURIComponent(o.file) + '&from=' + o.from + (o.to ? '&to=' + o.to : '');
      const r = await fetch('/api/books/topic-text?' + qs);
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'fail');
      if (!d.text) {
        if (status) status.textContent = 'Bu bo‘limda matn topilmadi (' + o.from + '-bet). Boshqasini tanlang.';
        return false;
      }
      bookTopicData = {
        file: o.file,
        title: o.title,
        fullLabel: o.fullLabel || o.title,
        text: d.text,
        grade: o.grade,
        subject: o.subject,
        page: o.from,
        to: o.to,
        requiredConcepts: o.requiredConcepts || null,
        displayTitle: (o.grade ? o.grade + '-sinf: ' : '') + o.title + (o.from ? ' (' + o.from + '-bet)' : '')
      };
      if (status) status.textContent = '“' + bookTopicData.fullLabel + '” tayyor (' + Math.round(d.text.length / 1000) + 'k belgi).';
      return true;
    } catch (e) {
      if (status) status.textContent = 'Mavzu matnini yuklab bo‘lmadi. Birozdan keyin qayta urinib ko‘ring.';
      return false;
    }
  }

  async function selectBookTopicByKey(key) {
    const subject = $('#bookSubject').value;
    const grade = $('#bookGrade').value;
    const [bi, ci, ti] = key.split(':').map(Number);
    const book = bookToc[subject][grade][bi];
    const ch = book.chapters[ci];
    const subs = bookSubtopics(ch);
    const topic = subs[ti];
    const nextTopic = subs[ti + 1];
    const from = topic.page;
    const to = nextTopic ? nextTopic.page : ch.page && book.chapters[ci + 1] ? book.chapters[ci + 1].page : null;
    const bobNo = ci + 1;
    const bandNo = bobNo + '.' + (ti + 1);
    const fullLabel = bobNo + '-bob (' + ch.title + '), ' + bandNo + '-band: ' + topic.title + (topic.page ? ' — ' + topic.page + '-bet' : '');
    const ok = await fetchTopicText({ file: book.file, title: topic.title, fullLabel: fullLabel, from: from, to: to, grade: grade, subject: subject, statusSel: '#bookStatus' });
    // "Yana savol qo'shish" shu mavzuda savol topa olmasa, oldingi mavzuga
    // (kitob mundarijasida) qaytish uchun joriy o'rin saqlanadi.
    if (ok && bookTopicData) bookTopicData._nav = { kind: 'book', subject: subject, grade: grade, bi: bi, ci: ci, ti: ti };
    return ok;
  }

  /* "Yana savol qo'shish" mavjud mavzuda savol topa olmasa — kitob
     mundarijasi/yillik reja/to'garakdagi OLDINGI mavzuga qaytib, o'sha
     matndan qo'shimcha savol so'raladi (bo'sh qolgandan ko'ra ma'qul,
     ayniqsa "amaliy mashg'ulot" kabi nazariyasi kam mavzularda). */
  function prevBookTopicKey(nav) {
    const book = bookToc[nav.subject][nav.grade][nav.bi];
    if (nav.ti > 0) return { bi: nav.bi, ci: nav.ci, ti: nav.ti - 1 };
    for (let pci = nav.ci - 1; pci >= 0; pci--) {
      const subs = bookSubtopics(book.chapters[pci]);
      if (subs.length) return { bi: nav.bi, ci: pci, ti: subs.length - 1 };
    }
    return null;
  }
  function resolvePrevBookEntry(nav) {
    const prevKey = prevBookTopicKey(nav);
    if (!prevKey) return null;
    const book = bookToc[nav.subject][nav.grade][prevKey.bi];
    const ch = book.chapters[prevKey.ci];
    const subs = bookSubtopics(ch);
    const topic = subs[prevKey.ti];
    const nextTopic = subs[prevKey.ti + 1];
    const from = topic.page;
    const to = nextTopic ? nextTopic.page : ch.page && book.chapters[prevKey.ci + 1] ? book.chapters[prevKey.ci + 1].page : null;
    return { file: book.file, title: topic.title, from: from, to: to };
  }
  // Yillik reja va to'garak bir xil "list/ranges" tuzilmasida keshlanadi
  // (resolveYillikRanges/resolveTogarakRanges) — shuning uchun oldingi
  // darsni topish mantiqi ikkalasi uchun umumiy.
  function prevEntryForPlanLike(nav, cache) {
    if (!cache || cache.key !== nav.subject + '|' + nav.scopeKey) return null;
    let idx = cache.list.findIndex((it) => it.si === nav.si && it.li === nav.li);
    if (idx < 0) return null;
    idx--;
    while (idx >= 0) {
      const item = cache.list[idx];
      if (item.lesson.assessment) {
        idx--;
        continue;
      }
      const range = cache.ranges[idx];
      if (range) {
        const file = nav.kind === 'togarak' ? cache.files[idx] : nav.file;
        if (file) return { file: file, title: item.lesson.topic, from: range.from, to: range.to };
      } else {
        return { mode: 'topic', title: item.lesson.topic, topic: item.lesson.topic + (nav.subject ? ' (' + nav.subject + ')' : '') };
      }
      idx--;
    }
    return null;
  }
  // Joriy tanlangan mavzudan OLDINGI mavzuning manbasini (matn yoki mavzu
  // nomi) qaytaradi — topilmasa `null`. `bookTopicData` o'zi o'zgartirilmaydi
  // (host hali ham joriy mavzuda "Yana savol qo'shish"ni bosishi mumkin).
  async function getPreviousTopicSource() {
    const nav = bookTopicData && bookTopicData._nav;
    if (!nav) return null;
    let entry = null;
    try {
      if (nav.kind === 'book') entry = resolvePrevBookEntry(nav);
      else if (nav.kind === 'yillik') entry = prevEntryForPlanLike(nav, yillikRangeCache);
      else if (nav.kind === 'togarak') entry = prevEntryForPlanLike(nav, togarakRangeCache);
    } catch (e) {
      // Mundarija/kesh kutilmagan holatda bo'lsa (masalan boshqa mavzuga
      // o'tib ketilgan) — xato tashlamasdan, shunchaki "topilmadi" deb
      // qaytaramiz, tugma abadiy "band" bo'lib qolmasin.
      entry = null;
    }
    if (!entry) return null;
    if (entry.mode === 'topic') return { mode: 'topic', topic: entry.topic, title: entry.title };
    try {
      const qs = 'file=' + encodeURIComponent(entry.file) + '&from=' + entry.from + (entry.to ? '&to=' + entry.to : '');
      const r = await fetch('/api/books/topic-text?' + qs);
      const d = await r.json();
      if (!d.ok || !d.text) return null;
      return { mode: 'text', text: d.text, title: entry.title };
    } catch (e) {
      return null;
    }
  }

  /* --- Yillik reja (navoiy-ai) --- */
  async function loadYillikToc() {
    if (yillikTocLoaded) return;
    const status = $('#yillikStatus');
    status.textContent = 'Yuklanmoqda...';
    try {
      const r = await fetch('/api/books/yillik-reja');
      const d = await r.json();
      if (!d.ok) throw new Error(d.detail || d.error || 'bad');
      yillikToc = d.reja.subjects || d.reja;
      yillikTocLoaded = true;
      status.textContent = '';
      const subjSel = $('#yillikSubject');
      subjSel.innerHTML =
        '<option value="">— tanlang —</option>' +
        Object.keys(yillikToc)
          .map((s) => '<option value="' + esc(s) + '">' + esc(s) + '</option>')
          .join('');
    } catch (e) {
      status.textContent = 'Yillik rejani yuklab bo‘lmadi. Birozdan keyin qayta urinib ko‘ring. [' + e.message + ']';
    }
  }

  function onYillikSubjectChange() {
    const subject = $('#yillikSubject').value;
    const gradeSel = $('#yillikGrade');
    $('#yillikList').innerHTML = '';
    bookTopicData = null;
    if (!subject || !yillikToc[subject]) {
      gradeSel.innerHTML = '<option value="">— avval fanni tanlang —</option>';
      gradeSel.disabled = true;
      return;
    }
    const grades = Object.keys(yillikToc[subject]).sort((a, b) => Number(a) - Number(b));
    gradeSel.innerHTML =
      '<option value="">— tanlang —</option>' +
      grades.map((g) => '<option value="' + esc(g) + '">' + esc(g) + '-sinf</option>').join('');
    gradeSel.disabled = false;
  }

  // Yillik reja fan+sinf'ga mos kitob fayli — reja faqat kitob NOMINI beradi,
  // faylini "Kitobdan" mundarijasidan (bookToc) topamiz.
  function findBookFileByTitle(subject, grade, bookTitle) {
    if (!bookToc || !bookToc[subject]) return null;
    const books = bookToc[subject][grade] || [];
    if (bookTitle) {
      const m = books.find((b) => b.title === bookTitle);
      if (m) return m.file;
      // linkCombinedGradeBooks() bu holatni odatda oldindan hal qiladi,
      // lekin nom naqshiga tushmaydigan (masalan "10-11" emas boshqacha
      // yozilgan) birlashtirilgan kitoblar uchun ehtiyot: fan ichidagi
      // BOSHQA sinflardan ham nom bo'yicha qidiramiz.
      for (const g of Object.keys(bookToc[subject])) {
        const found = (bookToc[subject][g] || []).find((b) => b.title === bookTitle);
        if (found) return found.file;
      }
    }
    return books[0] ? books[0].file : null;
  }

  // Faylni bookToc bo'ylab (fan/sinf'dan qat'i nazar) qidiradi — TOC bo'limi
  // bo'yicha aniqlashtirish uchun kerak (qarang findTocSubtopicRange).
  function findBookByFile(file) {
    if (!bookToc) return null;
    for (const subj of Object.keys(bookToc)) {
      for (const g of Object.keys(bookToc[subj])) {
        const found = (bookToc[subj][g] || []).find((b) => b.file === file);
        if (found) return found;
      }
    }
    return null;
  }

  function normPhrase(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[ʻʼ‘’`´']/g, "'")
      .replace(/[^\p{L}\p{N}'\s]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Yillik reja/to'garakdagi dars nomi ko'pincha KENGROQ bet oralig'iga
  // ishora qiladi (o'sha oraliqda qo'shni mavzu ham bo'lishi mumkin) — TOC
  // (kitob mundarijasi) darsdan ANIQROQ (mayda) bo'linishga ega. Agar dars
  // nomi ichida TOC bandi (masalan "To'qnashuvlar") so'zma-so'z uchrasa,
  // o'sha bandning TOR (keyingi banddan oldingi) bet oralig'ini qaytaramiz —
  // bu server/books.js'dagi findTopicPageRange bilan bir xil mantiq
  // (tashqi API'da ham shu tarzda aniqlashtiriladi).
  function findTocSubtopicRange(file, titleHint) {
    const hint = normPhrase(titleHint);
    if (!hint) return null;
    const book = findBookByFile(file);
    if (!book) return null;
    const list = [];
    (book.chapters || []).forEach((ch) => {
      bookSubtopics(ch).forEach((st) => {
        if (st && st.page != null) list.push({ title: st.title, page: st.page });
      });
    });
    list.sort((a, b) => a.page - b.page);
    let best = null;
    list.forEach((st, i) => {
      const t = normPhrase(st.title);
      if (!t || t.length < 3 || hint.indexOf(t) < 0) return;
      if (!best || t.length > best.t.length) best = { i: i, t: t, page: st.page };
    });
    if (!best) return null;
    const next = list[best.i + 1];
    return { from: best.page, to: next ? next.page : null };
  }

  // `range` (inferLessonRanges'dan) TOC bo'yicha aniqlashtirilishi mumkin
  // bo'lsa — shuni ishlatamiz, LEKIN yillik rejaning o'zi ko'rsatgan bet
  // oralig'idan TORROQ bo'lib qolmasligi kerak (TOC ba'zan darsning bir
  // qismini "yutib" yuborishi mumkin — natijada matn kamayib, savollar
  // sifati/soniga zarar keladi). Shuning uchun ikkala chegara ham KENGROGI
  // bo'yicha birlashtiriladi (union).
  function refineRangeWithToc(range, file, title) {
    if (!range || range.from == null || !file || !title) return range;
    const refined = findTocSubtopicRange(file, title);
    if (!refined) return range;
    const mergedFrom = Math.min(range.from, refined.from);
    const mergedTo =
      range.to == null ? refined.to : refined.to == null ? range.to : Math.max(range.to, refined.to);
    return Object.assign({}, range, { from: mergedFrom, to: mergedTo, matched: true });
  }

  // Yillik rejada bet ko'rsatilmagan dars uchun so'nggi imkoniyat: kitobning
  // HAQIQIY sahifa matnidan mavzu nomiga eng yaqin sahifani qidiramiz
  // (server/books.js -> searchInBook, TF-IDF'ga o'xshash so'z-mosligi bilan
  // — xuddi navoiy-ai.uz'ning o'zi ham betsiz mavzular uchun qiladigan
  // ishi). `hint` — inferLessonRanges() taklif qilgan qidiruv oralig'i
  // (oldingi/keyingi ma'lum darsga yaqin, aks holda butun kitobda
  // qidirilsa noto'g'ri, uzoqdagi mos so'zga tushib qolishi mumkin edi).
  async function searchBookForTopic(file, topic, hint) {
    try {
      const qs =
        'file=' + encodeURIComponent(file) + '&query=' + encodeURIComponent(topic) +
        (hint && hint.searchMin != null ? '&min=' + hint.searchMin : '') +
        (hint && hint.searchMax != null ? '&max=' + hint.searchMax : '');
      const r = await fetch('/api/books/search?' + qs);
      const d = await r.json();
      if (!d.ok || !d.page) return null;
      return { from: Math.max(1, d.page - 1), to: d.page + 3, matched: true };
    } catch (e) {
      return null;
    }
  }

  // Yillik rejada har bir darsda bet ko'rsatilgan emas (masalan bir nechta
  // amaliy dars ketma-ket kelib, orasidagi bet oralig'i faqat KEYINGI aniq
  // betli darsda ma'lum bo'ladi — xuddi navoiy-ai.uz'ning o'zi ham shunday
  // darslarda "mavzu bo'yicha qidiruv"ga tayanadi). Avval oldingi/keyingi
  // ma'lum betli darslar orasidagi oraliqni sinab ko'ramiz; topilmasa —
  // kitobning haqiqiy matnidan mavzu nomi bo'yicha qidiramiz
  // (searchBookForTopic -> server/books.js -> searchInBook); u ham
  // topilmasa — AI mavzu nomining o'zidan (kitob matnisiz) test tuzadi.
  function flattenLessons(entry) {
    const list = [];
    (entry.sections || []).forEach((section, si) => {
      (section.lessons || []).forEach((lesson, li) => list.push({ section: section, si: si, lesson: lesson, li: li }));
    });
    return list;
  }

  function inferLessonRanges(list) {
    const pagesArr = list.map((it) => (Array.isArray(it.lesson.pages) ? it.lesson.pages : []));
    // 1) O'zining "to"si: ikkita bet berilgan bo'lsa — aniq. Bitta bet
    //    bo'lsa — faqat QO'SHNI (i+1) dars ham ma'lum bo'lsagina o'shanga
    //    tegadi (uzoqdagi ma'lum darsni "yutib yubormasin" uchun — aks
    //    holda orasidagi bet ko'rsatilmagan darslar hech qachon o'z
    //    oralig'ini olmay qoladi).
    const own = pagesArr.map((p, i) => {
      if (!p.length) return null;
      if (p.length > 1) return { from: p[0], to: p[p.length - 1] + 1 };
      const nextKnown = i + 1 < pagesArr.length && pagesArr[i + 1].length ? pagesArr[i + 1][0] : null;
      return { from: p[0], to: nextKnown != null ? nextKnown : p[0] + 1 };
    });
    // 2) Bet ko'rsatilmagan darslar — oldingi ma'lum darsning O'Z oxiridan
    //    keyingi ma'lum darsning boshigacha (bir nechtasi ketma-ket bo'lsa,
    //    hammasi shu OYNI (taxminiy) oraliqqa bog'lanadi).
    const resolved = own.slice();
    for (let i = 0; i < list.length; i++) {
      if (resolved[i] || list[i].lesson.assessment) continue;
      let prevTo = null;
      for (let k = i - 1; k >= 0; k--) {
        if (own[k]) {
          prevTo = own[k].to;
          break;
        }
      }
      // Ba'zi darslar ("Takrorlash" kabi) ORQAGA — oldin o'tilgan
      // betlarga qaytadan ishora qiladi (ketma-ketlik buziladi). Bunday
      // "orqaga sakragan" betni keyingi chegara sifatida OLMAYMIZ —
      // aks holda noto'g'ri (haqiqiy mavzuga aloqasi yo'q) bet oralig'i
      // biriktirilib qoladi.
      let nextFrom = null;
      for (let k = i + 1; k < pagesArr.length; k++) {
        if (pagesArr[k].length && (prevTo == null || pagesArr[k][0] > prevTo)) {
          nextFrom = pagesArr[k][0];
          break;
        }
      }
      // Ikkala tomondan ham (oldingi VA keyingi) ma'lum chegara bo'lsa —
      // oraliq TOR va ishonchli (masalan 184-198), shuning uchun bir nechta
      // dars shu oraliqqa baravar yopishtirilmaydi: har birining o'z mavzu
      // nomi bo'yicha aynan shu tor oraliq ICHIDA qidiriladi (topilsa "🔎"
      // aniq bet). Aniq topilmasa — taxminiy (bir xil bo'lib qolishi
      // mumkin) oraliqqa QAYTMAYMIZ, "AI mavzu asosida" rejimiga tushadi
      // (qarang resolveYillikRanges/resolveRangesForList).
      if (prevTo != null && nextFrom != null && nextFrom > prevTo) {
        resolved[i] = { searchMin: prevTo, searchMax: nextFrom };
      } else if (prevTo != null || nextFrom != null) {
        resolved[i] = {
          searchMin: prevTo != null ? prevTo : Math.max(1, nextFrom - 25),
          searchMax: nextFrom != null ? nextFrom : prevTo + 25
        };
      }
    }
    return resolved;
  }

  // Yillik reja ro'yxati bir marta hisoblanadi (qidiruv so'rovlari bilan
  // birga) va shu yerda saqlanadi — qator bosilganda qayta hisoblab/qayta
  // so'rov yubormaslik uchun (ro'yxatda ko'rsatilgan bet aynan bosilganda
  // ishlatilgan bet bilan bir xil bo'lishi uchun ham muhim).
  let yillikRangeCache = null; // { key: 'subject|grade', list, ranges }

  async function resolveYillikRanges(subject, grade, entry, file) {
    const list = flattenLessons(entry);
    const base = file ? inferLessonRanges(list) : list.map(() => null);
    // TOC'da mos (tor) bo'lim topilsa, shuni ustunlik bilan ishlatamiz —
    // qarang refineRangeWithToc.
    base.forEach((r, i) => {
      if (r && r.from != null) base[i] = refineRangeWithToc(r, file, list[i].lesson.topic);
    });
    // Hint bergan (lekin hali aniq bet topilmagan) darslar uchun — kitob
    // matnidan mavzu nomi bo'yicha parallel qidiruv.
    const searches = base.map((r, i) => {
      if (r && r.from == null && !list[i].lesson.assessment) {
        return searchBookForTopic(file, list[i].lesson.topic, r).then((found) => {
          // Aniq mos bet topilmasa — taxminiy (ehtimol boshqa darslar bilan
          // bir xil) oraliqqa QAYTMAYMIZ, chunki bir nechta dars bir xil
          // matndan bir xilga o'xshash savol olib qolishi mumkin edi.
          // Buning o'rniga "AI mavzu asosida" (har dars nomi o'ziga xos
          // bo'lgani uchun savollar ham farqli chiqadi).
          base[i] = found || null;
        });
      }
      return null;
    });
    await Promise.all(searches.filter(Boolean));
    yillikRangeCache = { key: subject + '|' + grade, list: list, ranges: base };
    return { list: list, ranges: base };
  }

  async function onYillikGradeChange() {
    const subject = $('#yillikSubject').value;
    const grade = $('#yillikGrade').value;
    const listEl = $('#yillikList');
    bookTopicData = null;
    if (!subject || !grade || !yillikToc[subject][grade]) {
      listEl.innerHTML = '';
      return;
    }
    listEl.innerHTML = '<p class="hint">Yuklanmoqda...</p>';
    await loadBookToc(); // kitob fayl nomini topish uchun kerak
    const entry = yillikToc[subject][grade];
    const file = findBookFileByTitle(subject, grade, entry.book_title);
    await loadSavedMap(subject, grade);
    const { list, ranges } = await resolveYillikRanges(subject, grade, entry, file);
    const rows = [];
    let lastSi = -1;
    list.forEach((item, i) => {
      if (item.si !== lastSi) {
        rows.push('<div class="topic-group-title">' + esc(item.section.section) + '</div>');
        lastSi = item.si;
      }
      const lesson = item.lesson;
      const label = lesson.n + '-dars: ' + lesson.topic;
      const range = ranges[i];
      const key = 'y:' + item.si + ':' + item.li;
      if (lesson.assessment) {
        rows.push(
          '<div class="topic-row is-disabled"><div class="topic-row-title">' + esc(label) +
          ' <span class="badge-assess">baholash</span></div></div>'
        );
        return;
      }
      if (!range) {
        // Hech narsa topilmasa — kitob matni o'rniga AI o'z bilimidan
        // (mavzu nomi bo'yicha) test tuzadi, xato betga bog'lashdan ko'ra.
        rows.push(topicRowHtml('yillik', key, label, '', null, null, null, 'AI mavzu asosida', { subject: subject, topic: lesson.topic + (subject ? ' (' + subject + (grade ? ', ' + grade + '-sinf' : '') + ')' : '') }));
        return;
      }
      const pageTxt = (range.matched ? '🔎 ' : range.approx ? '≈' : '') + range.from + '–' + (range.to - 1) + '-bet';
      rows.push(topicRowHtml('yillik', key, label, pageTxt, file, range.from, range.to));
    });
    listEl.innerHTML = rows.join('') || '<p class="hint">Bu sinf uchun reja topilmadi.</p>';
  }

  async function selectYillikLesson(key) {
    const subject = $('#yillikSubject').value;
    const grade = $('#yillikGrade').value;
    const parts = key.split(':');
    const si = Number(parts[1]);
    const li = Number(parts[2]);
    const entry = yillikToc[subject][grade];
    const section = entry.sections[si];
    const lesson = section.lessons[li];
    const file = findBookFileByTitle(subject, grade, entry.book_title);
    const cacheKey = subject + '|' + grade;
    const cached =
      yillikRangeCache && yillikRangeCache.key === cacheKey
        ? yillikRangeCache
        : await resolveYillikRanges(subject, grade, entry, file);
    const idx = cached.list.findIndex((it) => it.si === si && it.li === li);
    const range = cached.ranges[idx];
    const nav = { kind: 'yillik', subject: subject, grade: grade, scopeKey: grade, si: si, li: li, file: file };
    if (range) {
      const mark = range.matched ? '🔎 ' : range.approx ? '≈' : '';
      const fullLabel =
        section.section + ', ' + lesson.n + '-dars: ' + lesson.topic +
        ' — ' + mark + range.from + '–' + (range.to - 1) + '-bet';
      const ok = await fetchTopicText({ file: file, title: lesson.topic, fullLabel: fullLabel, from: range.from, to: range.to, grade: grade, subject: subject, statusSel: '#yillikStatus', requiredConcepts: lesson.asosiy_tushunchalar });
      if (ok && bookTopicData) bookTopicData._nav = nav;
      return ok;
    }
    // Bet aniqlanmagan — kitob matni o'rniga AI mavzu nomidan (umumiy
    // bilimi asosida) test tuzadi, xato betga bog'lab qo'yishdan ko'ra.
    bookTopicData = {
      mode: 'topic',
      file: null,
      title: lesson.topic,
      fullLabel: section.section + ', ' + lesson.n + '-dars: ' + lesson.topic,
      topic: lesson.topic + (subject ? ' (' + subject + (grade ? ', ' + grade + '-sinf' : '') + ')' : ''),
      grade: grade,
      subject: subject,
      page: null,
      to: null,
      requiredConcepts: lesson.asosiy_tushunchalar || null,
      displayTitle: (grade ? grade + '-sinf: ' : '') + lesson.topic,
      _nav: nav
    };
    const status = $('#yillikStatus');
    if (status) status.textContent = '“' + bookTopicData.fullLabel + '” — kitobda bet topilmadi, AI mavzu nomi bo‘yicha tuzadi.';
    return true;
  }

  /* --- To'garak (navoiy-ai) --- */
  let togarakToc = null; // { subject: { groupKey: {name, grades, hours, sections} } }
  let togarakTocLoaded = false;

  async function loadTogarakToc() {
    if (togarakTocLoaded) return;
    const status = $('#togarakStatus');
    status.textContent = 'Yuklanmoqda...';
    try {
      const r = await fetch('/api/books/togarak');
      const d = await r.json();
      if (!d.ok) throw new Error(d.detail || d.error || 'bad');
      togarakToc = d.togarak.subjects || d.togarak;
      togarakTocLoaded = true;
      status.textContent = '';
      const subjSel = $('#togarakSubject');
      subjSel.innerHTML =
        '<option value="">— tanlang —</option>' +
        Object.keys(togarakToc)
          .map((s) => '<option value="' + esc(s) + '">' + esc(s) + '</option>')
          .join('');
    } catch (e) {
      status.textContent = 'To‘garak ro‘yxatini yuklab bo‘lmadi. Birozdan keyin qayta urinib ko‘ring. [' + e.message + ']';
    }
  }

  function togarakGroupLabel(g) {
    const grades = g.grades || [];
    const gradeTxt = grades.length ? (grades[0] === grades[grades.length - 1] ? grades[0] : grades[0] + '–' + grades[grades.length - 1]) + '-sinf: ' : '';
    return gradeTxt + (g.name || '');
  }

  function onTogarakSubjectChange() {
    const subject = $('#togarakSubject').value;
    const groupSel = $('#togarakGroup');
    $('#togarakList').innerHTML = '';
    bookTopicData = null;
    if (!subject || !togarakToc[subject]) {
      groupSel.innerHTML = '<option value="">— avval fanni tanlang —</option>';
      groupSel.disabled = true;
      return;
    }
    const groups = togarakToc[subject];
    groupSel.innerHTML =
      '<option value="">— tanlang —</option>' +
      Object.keys(groups)
        .map((key) => '<option value="' + esc(key) + '">' + esc(togarakGroupLabel(groups[key])) + '</option>')
        .join('');
    groupSel.disabled = false;
  }

  // Bir guruh (masalan "5-7") ichida darslar TURLI kitoblardan (5-sinf,
  // 6-sinf, 7-sinf) kelishi mumkin — shuning uchun bet-oralig'ini
  // taxminlashda (inferLessonRanges) faqat BIR XIL kitobli ketma-ket
  // darslar bir-biriga "qo'shni" hisoblanadi (aks holda masalan 5-sinf
  // kitobining oxirgi beti 6-sinf kitobining birinchi betiga "bog'lanib"
  // qolardi). `fileOf(item)` — shu darsning kitob fayli (yoki null).
  async function resolveRangesForList(list, fileOf) {
    const ranges = new Array(list.length).fill(null);
    const runs = [];
    let cur = null;
    list.forEach((item, i) => {
      const file = fileOf(item);
      if (!cur || cur.file !== file) {
        cur = { file: file, idx: [] };
        runs.push(cur);
      }
      cur.idx.push(i);
    });
    const searches = [];
    runs.forEach((run) => {
      if (!run.file) return; // kitob yo'q — pastda AI mavzu rejimiga tushadi
      const subList = run.idx.map((i) => list[i]);
      const subRanges = inferLessonRanges(subList);
      run.idx.forEach((globalI, j) => {
        ranges[globalI] = subRanges[j];
      });
      // TOC'da mos (tor) bo'lim topilsa, shuni ustunlik bilan ishlatamiz —
      // qarang refineRangeWithToc.
      run.idx.forEach((globalI) => {
        const r = ranges[globalI];
        if (r && r.from != null) ranges[globalI] = refineRangeWithToc(r, run.file, list[globalI].lesson.topic);
      });
      run.idx.forEach((globalI) => {
        const r = ranges[globalI];
        if (r && r.from == null && !list[globalI].lesson.assessment) {
          searches.push(
            searchBookForTopic(run.file, list[globalI].lesson.topic, r).then((found) => {
              // Yillik reja bilan bir xil qoida: aniq topilmasa taxminiy
              // (boshqa dars bilan bir xil bo'lishi mumkin) oraliqqa
              // qaytmasdan, "AI mavzu asosida" rejimiga tushadi.
              ranges[globalI] = found || null;
            })
          );
        }
      });
    });
    await Promise.all(searches);
    return ranges;
  }

  let togarakRangeCache = null; // { key: 'subject|group', list, ranges }

  async function resolveTogarakRanges(subject, groupKey, group) {
    const list = flattenLessons({ sections: group.sections });
    await loadBookToc();
    const fileCache = new Map();
    function fileOf(item) {
      const title = item.lesson.book_title;
      if (!title) return null;
      if (!fileCache.has(title)) fileCache.set(title, findBookFileByTitle(subject, (group.grades && group.grades[0]) || '', title));
      return fileCache.get(title);
    }
    const ranges = await resolveRangesForList(list, fileOf);
    const files = list.map((item) => fileOf(item));
    togarakRangeCache = { key: subject + '|' + groupKey, list: list, ranges: ranges, files: files };
    return togarakRangeCache;
  }

  async function onTogarakGroupChange() {
    const subject = $('#togarakSubject').value;
    const groupKey = $('#togarakGroup').value;
    const listEl = $('#togarakList');
    bookTopicData = null;
    if (!subject || !groupKey || !togarakToc[subject][groupKey]) {
      listEl.innerHTML = '';
      return;
    }
    listEl.innerHTML = '<p class="hint">Yuklanmoqda...</p>';
    const group = togarakToc[subject][groupKey];
    const groupLabel = togarakGroupLabel(group);
    // Saqlangan to'garak testi qaysi "grade" bilan yozilgan bo'lsa (bosilganda
    // group.grades[0] yoziladi — pastda selectTogarakLesson) — shu yerda ham
    // AYNAN o'sha qiymat bilan so'rov yuboriladi, aks holda ⚡ topilmaydi.
    await loadSavedMap(subject, (group.grades && group.grades[0]) || '');
    const cached = await resolveTogarakRanges(subject, groupKey, group);
    const rows = [];
    let lastSi = -1;
    cached.list.forEach((item, i) => {
      if (item.si !== lastSi) {
        rows.push('<div class="topic-group-title">' + esc(item.section.section) + '</div>');
        lastSi = item.si;
      }
      const lesson = item.lesson;
      const label = lesson.n + '-dars: ' + lesson.topic;
      const range = cached.ranges[i];
      const file = cached.files[i];
      const key = 'g:' + item.si + ':' + item.li;
      if (lesson.assessment) {
        rows.push(
          '<div class="topic-row is-disabled"><div class="topic-row-title">' + esc(label) +
          ' <span class="badge-assess">baholash</span></div></div>'
        );
        return;
      }
      if (!range) {
        rows.push(topicRowHtml('togarak', key, label, '', null, null, null, 'AI mavzu asosida', { subject: subject, topic: lesson.topic + ' (' + groupLabel + ')' }));
        return;
      }
      const pageTxt = (range.matched ? '🔎 ' : range.approx ? '≈' : '') + range.from + '–' + (range.to - 1) + '-bet';
      rows.push(topicRowHtml('togarak', key, label, pageTxt, file, range.from, range.to));
    });
    listEl.innerHTML = rows.join('') || '<p class="hint">Bu to‘garak uchun reja topilmadi.</p>';
  }

  async function selectTogarakLesson(key) {
    const subject = $('#togarakSubject').value;
    const groupKey = $('#togarakGroup').value;
    const parts = key.split(':');
    const si = Number(parts[1]);
    const li = Number(parts[2]);
    const group = togarakToc[subject][groupKey];
    const section = group.sections[si];
    const lesson = section.lessons[li];
    const cacheKey = subject + '|' + groupKey;
    const cached =
      togarakRangeCache && togarakRangeCache.key === cacheKey
        ? togarakRangeCache
        : await resolveTogarakRanges(subject, groupKey, group);
    const idx = cached.list.findIndex((it) => it.si === si && it.li === li);
    const range = cached.ranges[idx];
    const file = cached.files[idx];
    const groupLabel = togarakGroupLabel(group);
    const navGrade = (group.grades && group.grades[0]) || '';
    const nav = { kind: 'togarak', subject: subject, grade: navGrade, scopeKey: groupKey, si: si, li: li };
    if (range) {
      const mark = range.matched ? '🔎 ' : range.approx ? '≈' : '';
      const fullLabel =
        groupLabel + ', ' + section.section + ', ' + lesson.n + '-dars: ' + lesson.topic +
        ' — ' + mark + range.from + '–' + (range.to - 1) + '-bet';
      const ok = await fetchTopicText({ file: file, title: lesson.topic, fullLabel: fullLabel, from: range.from, to: range.to, grade: navGrade, subject: subject, statusSel: '#togarakStatus', requiredConcepts: lesson.asosiy_tushunchalar });
      if (ok && bookTopicData) bookTopicData._nav = nav;
      return ok;
    }
    // Kitob yo'q (masalan "AI & Automation") yoki bet topilmadi — AI mavzu
    // nomidan (umumiy bilimi asosida) test tuzadi.
    bookTopicData = {
      mode: 'topic',
      file: null,
      title: lesson.topic,
      fullLabel: groupLabel + ', ' + section.section + ', ' + lesson.n + '-dars: ' + lesson.topic,
      topic: lesson.topic + ' (' + groupLabel + ')',
      grade: navGrade,
      subject: subject,
      page: null,
      to: null,
      requiredConcepts: lesson.asosiy_tushunchalar || null,
      displayTitle: groupLabel + ': ' + lesson.topic,
      _nav: nav
    };
    const status = $('#togarakStatus');
    if (status) status.textContent = '“' + bookTopicData.fullLabel + '” — kitobda bet topilmadi, AI mavzu nomi bo‘yicha tuzadi.';
    return true;
  }

  /* --- PDF matnini brauzerda o'qish (ixtiyoriy, oldindan ko'rish uchun) --- */
  let pdfjsReady = null;
  function loadPdfJs() {
    if (pdfjsReady) return pdfjsReady;
    pdfjsReady = import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.7.76/build/pdf.min.mjs').then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.7.76/build/pdf.worker.min.mjs';
      return mod;
    });
    return pdfjsReady;
  }

  async function readPdf(file) {
    const buf = await file.arrayBuffer();
    const base64 = bufToB64(buf);
    let text = '';
    let pages = 0;
    try {
      const pdfjs = await loadPdfJs();
      const doc = await pdfjs.getDocument({ data: new Uint8Array(buf.slice(0)) }).promise;
      pages = doc.numPages;
      const chunks = [];
      for (let i = 1; i <= Math.min(pages, 60); i++) {
        const page = await doc.getPage(i);
        const tc = await page.getTextContent();
        chunks.push(tc.items.map((it) => it.str).join(' '));
      }
      text = chunks.join('\n\n').replace(/\s+\n/g, '\n').trim();
    } catch (e) {
      text = '';
    }
    return { name: file.name, base64: base64, text: text, pages: pages };
  }

  function bufToB64(buf) {
    const bytes = new Uint8Array(buf);
    let bin = '';
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    }
    return btoa(bin);
  }

  async function onPdfPicked(file) {
    if (!file) return;
    if (file.size > 18 * 1024 * 1024) return QZ.toast(t('aiFileTooBig'), 'bad');
    const info = $('#aiPdfInfo');
    info.hidden = false;
    info.textContent = t('aiPdfReading');
    try {
      pdfFile = await readPdf(file);
      info.textContent =
        pdfFile.name +
        (pdfFile.pages ? ' · ' + pdfFile.pages + ' ' + t('aiPdfPages') : '') +
        (pdfFile.text ? ' · ' + Math.round(pdfFile.text.length / 1000) + 'k' : '');
      $('#aiPdfDrop').classList.add('is-filled');
    } catch (e) {
      pdfFile = null;
      info.textContent = t('aiError');
    }
  }

  async function generate() {
    if (!QZ.requireHost()) return;
    const status = $('#aiStatus');
    const btn = $('#aiBtn');
    const types = $$('#aiTypes input:checked').map((i) => i.value);
    const payload = {
      token: state.session.token,
      mode: aiSource,
      count: Math.max(1, Math.min(20, parseInt($('#aiCount').value, 10) || 6)),
      lang: $('#aiLang').value,
      types: types.length ? types : ['buttons'],
      time: state.quiz.time
    };

    if (aiSource === 'topic') {
      payload.topic = ($('#aiTopic').value || '').trim();
      if (!payload.topic) return $('#aiTopic').focus();
    } else if (aiSource === 'text') {
      payload.text = ($('#aiText').value || '').trim();
      if (payload.text.length < 120) {
        status.className = 'ai-status is-bad';
        status.textContent = t('aiTextShort');
        return;
      }
    } else if (aiSource === 'book') {
      if (!bookTopicData || (!bookTopicData.text && bookTopicData.mode !== 'topic')) {
        status.className = 'ai-status is-bad';
        status.textContent = 'Avval kitobdan mavzu tanlang.';
        return;
      }
      if (bookTopicData.mode === 'topic') {
        payload.mode = 'topic';
        payload.topic = bookTopicData.topic;
      } else {
        payload.mode = 'text';
        payload.text = bookTopicData.text;
        // Manba yetarli bo'lmasa AI o'z bilimidan qo'shimcha savol tuzadi —
        // "qaysi mavzu" ekanini bilishi uchun dars nomi ham yuboriladi.
        payload.title = bookTopicData.title;
      }
      // Yillik reja/To'garak darsining "asosiy_tushunchalar" (majburiy
      // tayanch tushunchalari) bo'lsa — AI'ga savollar shularga urg'u
      // bersin deb aniq ko'rsatma sifatida yuboriladi.
      if (Array.isArray(bookTopicData.requiredConcepts) && bookTopicData.requiredConcepts.length) {
        payload.requiredConcepts = bookTopicData.requiredConcepts;
      }
      $('#quizTitle').value = bookTopicData.displayTitle;
    } else {
      if (!pdfFile) return $('#aiPdfPick').click();
      payload.pdf = pdfFile.base64;
      payload.text = pdfFile.text || '';
    }

    // Kitobdan/Yillik reja/To'garak/Matn'dan haqiqiy manba matni bo'lsa —
    // 7-buttons+checkbox+type+match shablon bo'yicha tuziladi (individual
    // testdagi kabi), o'qituvchi "Savol turlari tartibini o'zgartirish"
    // panelida moslashtirgan bo'lsa ham shu qiymatlar hisobga olinadi.
    if (payload.mode === 'text' && typeof readIndividualSlotTemplate === 'function') {
      payload.slotTemplate = readIndividualSlotTemplate();
    }

    btn.disabled = true;
    status.className = 'ai-status is-busy';
    status.textContent = t('aiGenerating');

    try {
      const r = await fetch('/api/ai/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await r.json();
      if (!data.ok) {
        const err = new Error(data.error || 'ai');
        err.detail = data.detail || '';
        throw err;
      }

      const incoming = (data.questions || []).map(QT.normalize);
      incoming.forEach((q) => {
        q.id = QT.uid();
        qs().push(q);
      });
      if (data.final) {
        const f = QT.normalize(data.final);
        f.id = QT.uid();
        const old = qs().findIndex((q) => q.type === 'match');
        if (old >= 0) qs().splice(old, 1);
        qs().push(f);
      }
      if (!$('#quizTitle').value) $('#quizTitle').value = data.title || payload.topic || '';
      status.className = 'ai-status is-ok';
      status.textContent = incoming.length + ' ' + t('aiDone');
      openId = null;
      // Manba shu shaklda saqlanadi — "Yana savol qo'shish" xuddi shu
      // payload'ni (faqat kichikroq son + exclude bilan) qayta yuboradi.
      lastAiPayload = payload;
      moreTopicExhausted = false;
      if ($('#moreAiQBtn')) $('#moreAiQBtn').hidden = false;
      render();
      switchTab('manual');
      $('#qList').scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (QZ.refreshMe) QZ.refreshMe();
      // Kitobdan/Yillik reja/To'garak'dan tuzilgan (oddiy) test — o'qituvchi
      // "Havola bilan saqlash"ni bosishini kutmasdan avtomat saqlanadi.
      if (aiSource === 'book' && !editingSlug) saveFixedLink(true);
    } catch (e) {
      if (String(e.message) === 'no_access') {
        status.className = 'ai-status is-bad';
        status.textContent = 'Ruhsat yo‘q: sinov limiti tugagan yoki muddat o‘tgan. Administrator bilan bog‘laning.';
        if (QZ.refreshMe) QZ.refreshMe();
        btn.disabled = false;
        return;
      }
      const key = {
        ai_not_configured: 'aiNoKey',
        text_too_short: 'aiTextShort',
        no_session: 'aiNeedLogin',
        file_too_large: 'aiFileTooBig'
      }[String(e.message)];
      status.className = 'ai-status is-bad';
      // Haqiqiy sababni ham ko'rsatamiz (masalan gemini_429 = tezlik chegarasi,
      // gemini_404 = model nomi xato) — aks holda sababni topish qiyin.
      status.textContent = t(key || 'aiError') + (e.detail ? ' [' + e.detail + ']' : '');
      if (String(e.message) === 'no_session') QZ.openLogin();
    }
    btn.disabled = false;
  }

  // Bitta "Yana savol qo'shish" so'rovi: berilgan manba (matn/mavzu) bilan
  // AI'ga murojaat qilib, natijani ro'yxatga QO'SHADI. Nechta yangi savol
  // qo'shilgani (dublikatlarsiz) sonini qaytaradi; xato bo'lsa Error tashlaydi.
  async function requestMoreQuestions(sourcePayload, exclude) {
    const payload = Object.assign({}, lastAiPayload, sourcePayload, {
      token: state.session.token,
      count: 3,
      exclude: exclude
    });
    const r = await fetch('/api/ai/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await r.json();
    if (!data.ok) {
      const err = new Error(data.error || 'ai');
      err.detail = data.detail || '';
      throw err;
    }
    const incoming = (data.questions || []).map(QT.normalize);
    incoming.forEach((q) => {
      q.id = QT.uid();
      qs().push(q);
    });
    return incoming.length;
  }

  // "Yana savol qo'shish" — savollar yetmasa bosiladi: xuddi shu manbadan
  // (yoki mavzudan) kichik qo'shimcha so'rov yuboradi, natijani ro'yxatga
  // QO'SHADI (tozalamaydi). Takrorlanmasligi uchun ro'yxatdagi mavjud
  // savollar matni "exclude" sifatida yuboriladi.
  // IKKI BOSQICHLI, o'qituvchi nazoratida: har bosishda AYNI shu mavzuda
  // qidiradi (chiqqanicha qo'shadi — kam bo'lsa ham qayta bossa yana
  // urinib ko'radi). Faqat shu mavzuda BIRON MARTA hech narsa topilmasa
  // (masalan "amaliy mashg'ulot" kabi nazariyasi kam mavzu tugagan bo'lsa)
  // — shundan KEYINGI bosishda avtomatik OLDINGI mavzudan qo'shadi.
  async function generateMore() {
    if (!lastAiPayload || !QZ.requireHost()) return;
    const btn = $('#moreAiQBtn');
    const status = $('#aiStatus');
    const exclude = qs()
      .filter((q) => q.type !== 'match')
      .map((q) => q.text)
      .filter(Boolean);
    btn.disabled = true;
    const orig = btn.textContent;

    if (moreTopicExhausted) {
      // Avvalgi bosishda shu mavzuda hech narsa topilmagan edi — endi
      // OLDINGI mavzudan qo'shamiz.
      let prev = null;
      try {
        prev = await getPreviousTopicSource();
      } catch (e) {}
      // Oldingi mavzu umuman topilmasa (masalan test "Mavzu" — erkin matn —
      // asosida tuzilgan, kitob/bet bilan bog'liq emas, haqiqiy "oldingi
      // mavzu" tushunchasi yo'q) — muvaffaqiyatsiz bo'lib qolmasin, joriy
      // mavzuda qayta urinamiz (eski/takroriy savol ham qabul qilinadi).
      btn.textContent = prev ? 'Oldingi mavzudan qo‘shilmoqda...' : 'Qo‘shilmoqda...';
      try {
        const added = await requestMoreQuestions(
          prev ? { mode: prev.mode, text: prev.text || '', topic: prev.topic || '', title: prev.title } : {},
          exclude
        );
        if (status) {
          status.className = added ? 'ai-status is-ok' : 'ai-status is-bad';
          status.textContent = added
            ? added + ' ta savol ' + (prev ? 'OLDINGI MAVZUDAN qo‘shildi.' : 'qo‘shildi.')
            : 'Yangi savol topilmadi.';
        }
        render();
        if (QZ.refreshMe) QZ.refreshMe();
      } catch (e) {
        if (status) {
          status.className = 'ai-status is-bad';
          status.textContent = t('aiError') + (e.detail ? ' [' + e.detail + ']' : '');
        }
      }
      btn.disabled = false;
      btn.textContent = orig;
      return;
    }

    // Odatdagi holat: AYNI shu mavzuda qidiradi.
    btn.textContent = 'Qo‘shilmoqda...';
    try {
      const added = await requestMoreQuestions({}, exclude);
      if (!added) {
        moreTopicExhausted = true;
        if (status) {
          status.className = 'ai-status is-bad';
          status.textContent = 'Bu mavzuda hozircha yangi savol topilmadi. Yana bossangiz, OLDINGI mavzudan qo‘shib beradi.';
        }
      } else if (status) {
        status.className = 'ai-status is-ok';
        status.textContent = added + ' ta yangi savol qo‘shildi.';
      }
      render();
      if (QZ.refreshMe) QZ.refreshMe();
    } catch (e) {
      // Xato ham "hech narsa topilmadi" bilan bir xil — keyingi bosishda
      // oldingi mavzudan urinib ko'radi.
      moreTopicExhausted = true;
      if (status) {
        status.className = 'ai-status is-bad';
        status.textContent =
          t('aiError') + (e.detail ? ' [' + e.detail + ']' : '') + ' Yana bossangiz, OLDINGI mavzudan qo‘shib beradi.';
      }
    }
    btn.disabled = false;
    btn.textContent = orig;
  }

  /* ================================================================= DEMO */
  function seed() {
    if (loadDraft()) return;
    demo();
  }

  function demo() {
    const pool = window.QUIZ_DATA || [];
    const cat = pool.length ? pool[(Math.random() * pool.length) | 0] : null;
    const list = [];
    if (cat) {
      cat.questions
        .slice()
        .sort(() => Math.random() - 0.5)
        .slice(0, 4)
        .forEach((raw) => {
          const q = QT.normalize({
            type: 'buttons',
            text: raw.q,
            options: raw.a,
            correct: raw.c,
            time: state.quiz.time
          });
          list.push(q);
        });
      if (!$('#quizTitle').value) $('#quizTitle').value = cat.name;
    }
    const f = QT.normalize(QT.blank('match', QZ.lang()));
    f.pairs = [
      { left: 'Toshkent', right: "O'zbekiston" },
      { left: 'Ankara', right: 'Turkiya' },
      { left: 'Tokio', right: 'Yaponiya' },
      { left: 'Kair', right: 'Misr' }
    ];
    list.push(f);
    state.quiz.questions = list;
    openId = null;
    render();
  }

  /* ================================================================= INIT */
  function init(opts) {
    wireList();

    $('#quizTitle').addEventListener('input', saveDraft);

    $('#timePick').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-time]');
      if (!b) return;
      state.quiz.time = parseInt(b.dataset.time, 10);
      $$('#timePick button').forEach((x) => x.classList.toggle('is-on', x === b));
      qs().forEach((q) => {
        if (q.type !== 'match') q.time = state.quiz.time;
      });
      render();
    });

    $('#dashTabs').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-tab]');
      if (b) switchTab(b.dataset.tab);
    });

    $('#addQBtn').addEventListener('click', openPicker);
    $('#addFinalBtn').addEventListener('click', () => addType('match'));
    $('#demoBtn').addEventListener('click', demo);
    $('#clearBtn').addEventListener('click', () => {
      if (!qs().length) return;
      if (!confirm(t('confirmClear'))) return;
      state.quiz.questions = [];
      openId = null;
      lastAiPayload = null;
      if ($('#moreAiQBtn')) $('#moreAiQBtn').hidden = true;
      render();
    });
    if ($('#moreAiQBtn')) $('#moreAiQBtn').addEventListener('click', generateMore);

    $('#typeGrid').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-type]');
      if (b) addType(b.dataset.type);
    });
    $('#typeModal').addEventListener('click', (e) => {
      if (e.target === $('#typeModal') || e.target.closest('[data-close]')) closePicker();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('#typeModal').hidden) closePicker();
    });

    /* AI panel */
    $('#bookSubject').addEventListener('change', onBookSubjectChange);
    $('#bookGrade').addEventListener('change', onBookGradeChange);
    if ($('#yillikSubject')) $('#yillikSubject').addEventListener('change', onYillikSubjectChange);
    if ($('#yillikGrade')) $('#yillikGrade').addEventListener('change', onYillikGradeChange);
    if ($('#togarakSubject')) $('#togarakSubject').addEventListener('change', onTogarakSubjectChange);
    if ($('#togarakGroup')) $('#togarakGroup').addEventListener('change', onTogarakGroupChange);
    $('#aiBtn').addEventListener('click', generate);
    $('#aiPdfPick').addEventListener('click', () => $('#aiPdfInput').click());
    $('#aiPdfInput').addEventListener('change', (e) => onPdfPicked(e.target.files[0]));
    const drop = $('#aiPdfDrop');
    ['dragenter', 'dragover'].forEach((ev) =>
      drop.addEventListener(ev, (e) => {
        e.preventDefault();
        drop.classList.add('is-over');
      })
    );
    ['dragleave', 'drop'].forEach((ev) =>
      drop.addEventListener(ev, (e) => {
        e.preventDefault();
        drop.classList.remove('is-over');
      })
    );
    drop.addEventListener('drop', (e) => {
      const f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (f && /pdf$/i.test(f.name)) onPdfPicked(f);
    });

/* individual test uchun manba: "Matn" yoki "Kitobdan" bo'limidan olinadi */
    function getIndividualSource() {
      if (aiSource === 'book' && bookTopicData && bookTopicData.mode === 'topic') {
        return {
          mode: 'topic',
          topic: bookTopicData.topic,
          title: bookTopicData.displayTitle || bookTopicData.title,
          grade: bookTopicData.grade || '',
          subject: bookTopicData.subject || ($('#bookSubject') ? $('#bookSubject').value : ''),
          bookTitle: '',
          bookFile: '',
          pageFrom: null,
          pageTo: null,
          source: sourceTab
        };
      }
      if (aiSource === 'book' && bookTopicData && bookTopicData.text) {
        return {
          mode: 'text',
          text: bookTopicData.text,
          topic: bookTopicData.title || bookTopicData.topic || '',
          title: bookTopicData.displayTitle || bookTopicData.title,
          grade: bookTopicData.grade || '',
          subject: bookTopicData.subject || ($('#bookSubject') ? $('#bookSubject').value : ''),
          bookTitle: bookTopicData.file,
          bookFile: bookTopicData.file,
          pageFrom: bookTopicData.page,
          pageTo: bookTopicData.to,
          source: sourceTab
        };
      }
      const txt = ($('#aiText').value || '').trim();
      if (aiSource === 'text' && txt.length > 0) {
        // Matnning birinchi qatoridan nom yasaymiz (agar sarlavha kiritilmagan bo'lsa)
        const firstLine = txt.split('\n')[0].slice(0, 50).trim();
        const customTitle = ($('#quizTitle').value || '').trim() || firstLine || 'Matn asosida test';
        return {
          mode: 'text',
          text: txt,
          topic: customTitle,
          title: customTitle,
          grade: '',
          subject: '',
          bookTitle: '',
          source: sourceTab
        };
      }
      const topicVal = ($('#aiTopic').value || '').trim();
      if (aiSource === 'topic' && topicVal) {
        return { mode: 'topic', topic: topicVal, title: topicVal, grade: '', subject: '', bookTitle: '', source: sourceTab };
      }
      return null;
    }

    /* havola bilan saqlash — oddiy va AI generatsiya qilgan test uchun.
       Ro'yxatda tayyor savol bo'lsa — o'shalar saqlanadi (AI "Generatsiya
       qilish" savollarni shu ro'yxatga qo'shadi, shuning uchun kitob/matndan
       tuzilgan test ham shu tugma bilan saqlanadi).
       Faqat ro'yxat BO'SH bo'lib, manba individual test uchun tanlangan
       bo'lsa — individual test savollari host lobbisida tayyor bo'lgach
       saqlanadi (shunda aynan o'sha savollar yoziladi).
       `auto` = true bo'lsa — Kitobdan/Yillik reja/To'garak'dan generatsiya
       qilingandan so'ng AVTOMAT chaqiriladi (tugma bosilmasdan), holat
       matnida "⚡ Avtomat saqlandi" deb ko'rsatiladi. Bir marta saqlangan
       bo'lsa, keyingi avtomat chaqiruvlar (masalan qayta generatsiya
       qilinsa) YANGI yozuv OCHMAY, `fixedAutoSlug`ning ustiga yozadi. */
    async function saveFixedLink(auto) {
      const status = $('#saveLinkStatus');
      const list = qs().filter((q) => QT.isComplete(q));

      if (!list.length) {
        if (auto) return;
        status.textContent = getIndividualSource()
          ? 'Individual testni saqlash uchun “Individual test boshlash” tugmasini bosing — savollar tayyor bo‘lgach, ko‘rib chiqib saqlash tugmasi chiqadi. Oddiy test uchun avval “Generatsiya qilish”ni bosing.'
          : 'Avval savol qo‘shing yoki “Generatsiya qilish”ni bosing.';
        return;
      }
      const body = {
        title: ($('#quizTitle').value || '').trim(),
        grade: (bookTopicData && bookTopicData.grade) || ($('#bookGrade') ? $('#bookGrade').value : ''),
        subject: (bookTopicData && bookTopicData.subject) || ($('#bookSubject') ? $('#bookSubject').value : ''),
        topic: bookTopicData ? bookTopicData.title : '',
        bookTitle: bookTopicData ? bookTopicData.file : '',
        bookFile: bookTopicData ? bookTopicData.file : '',
        pageFrom: bookTopicData ? bookTopicData.page : '',
        pageTo: bookTopicData ? bookTopicData.to : '',
        source: sourceTab,
        questions: list
      };
      if (auto && fixedAutoSlug) body.slug = fixedAutoSlug;

      if (auto) {
        if (!state.session) return;
      } else if (!QZ.requireHost()) return;
      status.textContent = 'Saqlanmoqda...';
      try {
        const r = await fetch('/api/quizzes/' + (auto && fixedAutoSlug ? 'update' : 'save'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(Object.assign({ token: state.session.token }, body))
        });
        const d = await r.json();
        if (!d.ok) throw new Error(d.error || 'fail');
        invalidateSavedMap();
        if (auto) fixedAutoSlug = d.slug || fixedAutoSlug;
        const link = location.origin + '/t/' + (d.slug || fixedAutoSlug);
        status.innerHTML =
          (auto ? '⚡ Avtomat saqlandi: ' : 'Havola tayyor: ') +
          '<a href="' + esc(link) + '" target="_blank">' + esc(link) + '</a>';
        if (!auto) {
          try {
            await navigator.clipboard.writeText(link);
            status.innerHTML += ' (nusxalandi)';
          } catch (e) {}
        }
      } catch (e) {
        if (!auto) status.textContent = 'Saqlab bo‘lmadi. Birozdan keyin qayta urinib ko‘ring.';
      }
    }
    $('#saveLinkBtn').addEventListener('click', () => saveFixedLink(false));

    /* Saqlangan testni tahrirlash: o'zgarishlar AYNAN shu havolaning ustiga
       yoziladi (yangi test yaratilmaydi), shuning uchun /t/... link o'zgarmaydi.
       Tugma faqat admin paneldagi "Savollar" tugmasi bilan ochilganda ko'rinadi. */
    if ($('#updateQuizBtn'))
      $('#updateQuizBtn').addEventListener('click', async () => {
        const status = $('#saveLinkStatus');
        if (!editingSlug) return;
        const list = qs().filter((q) => QT.isComplete(q));
        if (!list.length) {
          status.textContent = 'Kamida bitta to‘liq savol qolishi kerak.';
          return;
        }
        if (!QZ.requireHost()) return;
        const btn = $('#updateQuizBtn');
        btn.disabled = true;
        status.textContent = 'Saqlanmoqda...';
        try {
          const r = await fetch('/api/quizzes/update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              token: state.session.token,
              slug: editingSlug,
              title: ($('#quizTitle').value || '').trim() || undefined,
              questions: list
            })
          });
          const d = await r.json();
          if (!d.ok) throw new Error(d.error || 'fail');
          const link = location.origin + '/t/' + editingSlug;
          status.innerHTML =
            'Saqlandi (' + list.length + ' savol). Havola o‘zgarmadi: <a href="' + esc(link) + '" target="_blank">' + esc(link) + '</a>';
          QZ.toast('O‘zgarishlar saqlandi', 'ok');
          if (QZ.admin && QZ.admin.invalidate) QZ.admin.invalidate();
        } catch (e) {
          const msg = String(e.message || '');
          status.textContent =
            msg === 'not_allowed'
              ? 'Bu testni tahrirlash huquqi yo‘q.'
              : msg === 'no_questions'
              ? 'To‘liq savol topilmadi.'
              : msg === 'individual_no_edit'
              ? 'Individual test savollari bu yerda tahrirlanmaydi.'
              : 'Saqlab bo‘lmadi. Birozdan keyin qayta urinib ko‘ring.';
        } finally {
          btn.disabled = false;
        }
      });

    /* individual (mavzu banki) rejim */
    const INDIVIDUAL_TYPE_LABELS = {
      buttons: 'Tugmalar (bitta javob)',
      checkboxes: 'Katakchalar (ko‘p javob)',
      reorder: 'Ketma-ketlik',
      type: 'Yozma javob',
      match: 'Moslashtirish'
    };

    // Savollar soni ("#aiCount") nechta bo'lsa, pastdagi turlar ro'yxati
    // ham shuncha qatordan iborat bo'lsin — aks holda masalan 15 ta savol
    // so'ralib, faqat 10 tasi tuzilib qolardi.
    function individualSlotCount() {
      const n = parseInt($('#aiCount') ? $('#aiCount').value : '', 10);
      return Math.max(1, Math.min(20, n || QBANK.SLOT_TEMPLATE.length));
    }

    function buildIndividualTypesGrid() {
      const grid = $('#individualTypesGrid');
      if (!grid) return;
      const previousTimes = {};
      $$('input[data-slot-time]', grid).forEach((input) => (previousTimes[input.dataset.slotTime] = input.value));
      const count = individualSlotCount();
      grid.innerHTML = '';
      for (let i = 0; i < count; i++) {
        const defType = QBANK.SLOT_TEMPLATE[i % QBANK.SLOT_TEMPLATE.length];
        const label = document.createElement('label');
        label.className = 'field';
        const optsHtml = QBANK.TYPES_WITH_BANK.map(
          (ty) => '<option value="' + ty + '"' + (ty === defType ? ' selected' : '') + '>' + esc(INDIVIDUAL_TYPE_LABELS[ty] || ty) + '</option>'
        ).join('');
        const seconds = previousTimes[i] || (i < 7 ? 25 : 40);
        label.innerHTML = '<span>' + (i + 1) + '-savol</span><div class="slot-row"><select data-slot="' + i + '">' + optsHtml + '</select><input data-slot-time="' + i + '" type="number" min="5" max="300" value="' + seconds + '" aria-label="Sekund" /><small>s</small></div>';
        grid.appendChild(label);
      }
    }

    function readIndividualSlotTemplate() {
      const grid = $('#individualTypesGrid');
      if (!grid) return QBANK.SLOT_TEMPLATE.slice();
      const sels = $$('select[data-slot]', grid).sort((a, b) => Number(a.dataset.slot) - Number(b.dataset.slot));
      return sels.length ? sels.map((s) => s.value) : QBANK.SLOT_TEMPLATE.slice();
    }

    function readIndividualSlotTimes() {
      const grid = $('#individualTypesGrid');
      if (!grid) return [];
      return $$('input[data-slot-time]', grid).sort((a, b) => Number(a.dataset.slotTime) - Number(b.dataset.slotTime)).map((input, i) => Math.max(5, Math.min(300, parseInt(input.value, 10) || (i < 7 ? 25 : 40))));
    }

    if (typeof QBANK !== 'undefined' && $('#individualTypesGrid')) {
      buildIndividualTypesGrid();
      if ($('#aiCount')) $('#aiCount').addEventListener('input', buildIndividualTypesGrid);

      function startIndividual() {
        const indiv = getIndividualSource();
        const err = $('#dashErr');
        if (!indiv && !savedIndividual) {
          err.textContent = 'Avval "Mavzu", "Matn" yoki "Kitobdan" bo‘limida manba tanlang';
          return;
        }
        err.textContent = '';
        if (!QZ.requireHost()) return;
        state.role = 'host';
        const btn = $('#startIndividualBtn');
        const origText = btn.textContent;
        btn.disabled = true;
        btn.textContent = 'Yaratilmoqda...';
        // AI 2 ta so'rov yuboradi va tezlik chegarasiga tegsa qayta urinadi —
        // shu sababli 30-60 soniya normal holat. Foydalanuvchi kutayotganini
        // bilib turishi uchun tugmada sanoq ko'rsatiladi.
        let secs = 0;
        const tick = setInterval(() => {
          // Xona yaratilib ekran o'zgarsa yoki xato kelib tugma qayta
          // yonsa — sanoqni to'xtatamiz.
          if (!btn.disabled || state.screen !== 'dash') {
            clearInterval(tick);
            return;
          }
          secs += 1;
          btn.textContent = 'Yaratilmoqda... ' + secs + 's';
        }, 1000);
        // server uxlab qolgan bo'lsa (Render bepul tarifi) uyg'onishi uzoq
        // cho'zilishi mumkin — tugma abadiy "muzlab" qolmasin
        setTimeout(() => {
          clearInterval(tick);
          btn.disabled = false;
          btn.textContent = origText;
        }, 150000);

        const title = ($('#quizTitle').value || '').trim() || (indiv ? indiv.title : savedIndividual.title);
        const slotTemplate = readIndividualSlotTemplate();
        const slotTimes = readIndividualSlotTimes();

        // Saqlash oynasi uchun ma'lumot: sinf/fan/mavzu boshida tanlangani
        // uchun avtomat to'ldiriladi. "Test nomi" ham shulardan avtomat
        // yasaladi — eski "Quiz nomi" qoralamasi (boshqa maqsad uchun
        // yozilgan bo'lishi mumkin) bu yerga aralashmasin.
        const meta = indiv
          ? {
              grade: indiv.grade || '',
              subject: indiv.subject || '',
              topic: indiv.title || '',
              bookTitle: indiv.bookTitle || '',
              bookFile: indiv.bookFile || indiv.bookTitle || '',
              pageFrom: indiv.pageFrom || null,
              pageTo: indiv.pageTo || null,
              source: indiv.source || sourceTab,
              slug: null
            }
          : {
              grade: savedIndividual.grade || '',
              subject: savedIndividual.subject || '',
              topic: savedIndividual.topic || '',
              bookTitle: savedIndividual.bookTitle || '',
              bookFile: savedIndividual.bookFile || savedIndividual.bookTitle || '',
              pageFrom: savedIndividual.pageFrom || null,
              pageTo: savedIndividual.pageTo || null,
              source: savedIndividual.source || null,
              slug: savedIndividual.slug
            };
        meta.title = [meta.subject, meta.grade ? meta.grade + '-sinf' : '', meta.topic]
          .filter(Boolean)
          .join(' · ') || (indiv ? indiv.title : savedIndividual.title) || 'Individual test';
        state.indivMeta = meta;

        // Saqlangan test bo'lsa — aynan o'sha bank ishlatiladi (AI chaqirilmaydi)
        const teamSel = $('#teamCountSel');
        const teamCount = teamSel ? parseInt(teamSel.value, 10) || 0 : 0;
        const quiz = indiv
          ? {
              title: title,
              bookTopic: {
                mode: indiv.mode,
                text: indiv.text,
                topic: indiv.topic,
                title: indiv.title,
                file: indiv.bookTitle,
                from: indiv.pageFrom,
                to: indiv.pageTo
              },
              slotTemplate: slotTemplate,
              slotTimes: slotTimes,
              lang: $('#aiLang') ? $('#aiLang').value : 'uz',
              teamCount: teamCount || undefined
            }
          : { title: title, savedSlug: savedIndividual.slug, slotTemplate: slotTemplate, slotTimes: slotTimes, teamCount: teamCount || undefined };

        QZ.send({ t: 'host_create', token: state.session.token, quiz: quiz });
      }

      $('#startIndividualBtn').addEventListener('click', startIndividual);

      /* "Kitobdan"/"Yillik reja" ro'yxatidagi bandlarda "Test"/"Individual"
         tugmalari: saqlangan bo'lsa (⚡) to'g'ridan-to'g'ri o'sha testdan
         xona ochiladi, aks holda mavzu matni yuklanib generatsiya/individual
         boshlanadi. */
      async function startFromSavedSlug(slug) {
        if (!QZ.requireHost()) return;
        state.role = 'host';
        // Manba (Mavzu/Kitobdan/Yillik reja/To'garak) va sinf/fan/bet
        // ma'lumotini oldindan yuklab olamiz — shu asosda lobbida "Manba:
        // ..." ko'rsatiladi (⚡ orqali qayta ochilganda ham, faqat yangi
        // generatsiyada emas).
        try {
          const r = await fetch('/api/quizzes/' + encodeURIComponent(slug));
          const d = await r.json();
          if (d.ok && d.quiz) {
            const q = d.quiz;
            state.indivMeta = {
              slug: q.slug,
              title: q.title || '',
              grade: q.grade || '',
              subject: q.subject || '',
              topic: q.topic || '',
              bookTitle: q.book_title || '',
              bookFile: q.book_file || '',
              pageFrom: q.page_from || null,
              pageTo: q.page_to || null,
              source: q.source || null
            };
          }
        } catch (e) {}
        const teamSel = $('#teamCountSel');
        const teamCount = teamSel ? parseInt(teamSel.value, 10) || 0 : 0;
        QZ.send({ t: 'host_create', token: state.session.token, quiz: { savedSlug: slug, teamCount: teamCount || undefined } });
      }

      // Tugma bosilgandan to natija tayyor bo'lguncha (mavzu matni yuklanishi
      // VA AI generatsiyasi) — ikkalasi ham vaqt oladi, shuning uchun tugma
      // shu BUTUN jarayon davomida "Yaratilmoqda..." holatida qoladi, faqat
      // birinchi (matn yuklash) bosqichdagina emas.
      function waitWhileBtnBusy(otherBtnSel, timeoutMs) {
        return new Promise((resolve) => {
          const start = Date.now();
          const tick = () => {
            const b = $(otherBtnSel);
            if (!b || !b.disabled || Date.now() - start > (timeoutMs || 150000)) return resolve();
            setTimeout(tick, 250);
          };
          setTimeout(tick, 250);
        });
      }

      async function handleTopicRowClick(row, btn) {
        const slug = btn.dataset.slug;
        if (slug) {
          startFromSavedSlug(slug);
          return;
        }
        if (!QZ.requireHost()) return;
        const kind = row.dataset.kind;
        const key = row.dataset.key;
        const orig = btn.textContent;
        btn.disabled = true;
        btn.textContent = 'Yuklanmoqda...';
        const ok =
          kind === 'book' ? await selectBookTopicByKey(key) : kind === 'togarak' ? await selectTogarakLesson(key) : await selectYillikLesson(key);
        if (!ok) {
          btn.disabled = false;
          btn.textContent = orig;
          return;
        }
        if (!$('#quizTitle').value) $('#quizTitle').value = bookTopicData.displayTitle;
        btn.textContent = 'Yaratilmoqda...';
        if (btn.dataset.act === 'test') {
          await generate();
        } else {
          startIndividual();
          // startIndividual() WS orqali fon rejimida ishlaydi (Promise
          // qaytarmaydi) — shuning uchun uning o'z tugmasi (#startIndividualBtn)
          // qachon "band emas" holatga qaytishini kuzatib turamiz.
          await waitWhileBtnBusy('#startIndividualBtn');
        }
        btn.disabled = false;
        btn.textContent = orig;
      }

      // Qatordagi ⚡ (saqlangan test) yonidagi ✕ — testni o'chirib, o'sha
      // qatorni darhol oddiy "Test"/"Individual" holatiga qaytaradi
      // (sahifani qayta yuklamasdan) — yoqmagan saqlangan testni o'chirib,
      // darhol qaytadan generatsiya qilish uchun.
      async function handleRowDelete(delBtn) {
        const slug = delBtn.dataset.delSlug;
        if (!slug || !confirm('Bu saqlangan testni o‘chirasizmi?')) return;
        delBtn.disabled = true;
        try {
          const r = await fetch('/api/quizzes/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: state.session.token, slug: slug })
          });
          const d = await r.json();
          if (!d.ok) throw new Error(d.error || 'fail');
          const row = delBtn.closest('.topic-row');
          if (row) {
            const actBtn = row.querySelector('button[data-slug="' + CSS.escape(slug) + '"]');
            if (actBtn) {
              const isTest = actBtn.dataset.act === 'test';
              actBtn.className = 'btn btn-sm ' + (isTest ? 'btn-test' : 'btn-indiv');
              actBtn.textContent = isTest ? 'Test' : 'Individual';
              delete actBtn.dataset.slug;
            }
          }
          delBtn.remove();
          invalidateSavedMap();
          QZ.toast('O‘chirildi.', 'ok');
        } catch (e) {
          delBtn.disabled = false;
          QZ.toast('O‘chirib bo‘lmadi.', 'bad');
        }
      }

      // Mavzular ro'yxatidagi "✏️" — testni O'YNAMASDAN, savollarni ko'rib
      // chiqish/tahrirlash (o'chirish/qo'shish + "O'zgarishlarni saqlash")
      // ekraniga ochadi. Bir xil manzil "Saqlangan testlar" ro'yxati va
      // /t/<slug> havolasi bilan ishlatiladigan loadSaved()ning o'zi.
      async function handleRowEdit(editBtn) {
        const slug = editBtn.dataset.editSlug;
        if (!slug) return;
        editBtn.disabled = true;
        try {
          const r = await fetch('/api/quizzes/' + encodeURIComponent(slug));
          const d = await r.json();
          if (!d.ok || !d.quiz) throw new Error(d.error || 'not_found');
          resetView();
          loadSaved(d.quiz);
          QZ.show('dash');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        } catch (e) {
          QZ.toast('Testni ochib bo‘lmadi. Qayta urinib ko‘ring.', 'bad');
        } finally {
          editBtn.disabled = false;
        }
      }

      function wireTopicList(sel) {
        const el = $(sel);
        if (!el) return;
        el.addEventListener('click', (e) => {
          const delBtn = e.target.closest('.row-del');
          if (delBtn) return handleRowDelete(delBtn);
          const editBtn = e.target.closest('.row-edit');
          if (editBtn) return handleRowEdit(editBtn);
          const btn = e.target.closest('button[data-act]');
          const row = e.target.closest('.topic-row');
          if (btn && row) handleTopicRowClick(row, btn);
        });
      }
      wireTopicList('#bookTopicList');
      wireTopicList('#yillikList');
      wireTopicList('#togarakList');
    }

    /* o'yinni boshlash */
    $('#startGameBtn').addEventListener('click', () => {
      const list = qs().filter((q) => QT.isComplete(q));
      const err = $('#dashErr');
      if (!list.length) {
        err.textContent = t('needQuestions');
        return;
      }
      err.textContent = '';
      if (!QZ.requireHost()) return;
      state.role = 'host';
      const teamSel = $('#teamCountSel');
      const teamCount = teamSel ? parseInt(teamSel.value, 10) || 0 : 0;
      const quizPayload = {
        title: ($('#quizTitle').value || '').trim(),
        questions: list,
        teamCount: teamCount || undefined
      };
      if (state.quiz.bank && state.quiz.slotTemplate) {
        quizPayload.bank = state.quiz.bank;
        quizPayload.slotTemplate = state.quiz.slotTemplate;
      }
      QZ.send({
        t: 'host_create',
        token: state.session.token,
        quiz: quizPayload
      });
    });

    initSavedBrowse();
    initMultiTopicFeature();

    setSource('topic');
    switchTab('topic');
    // Havola orqali (?q=...) ochilganda eski qoralamani yuklamaymiz — aks
    // holda haqiqiy saqlangan test kelguncha eski (bошqa) qoralama ko'rinib,
    // keyin "Quiz nomi"/tab panellari noto'g'ri ochilib qolishi mumkin edi.
    const skipDraft = opts && opts.skipDraft;
    if (!qs().length && !skipDraft) loadDraft();
    render();
  }

  /* Saqlangan testlarni fan bo'yicha qayta ishlatish uchun ro'yxat. */
  let openSavedBrowse = null;

  async function assembleIndividualQuizFromItems(items, customTitle) {
    if (!items || items.length < 2) {
      throw new Error("Kamida 2 ta mavzu yoki test tanlanishi kerak.");
    }
    const N = items.length;
    const neededTotal = N * 5;
    const neededButtons = neededTotal - 2;

    const topicQuestionsList = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      let qList = [];

      // 1. Agar savollar allaqachon bo'lsa
      if (Array.isArray(it.questions) && it.questions.length) {
        qList = it.questions.slice();
      }
      // 2. Agar saqlangan slug bo'lsa
      else if (it.slug) {
        try {
          const r = await fetch('/api/quizzes/' + encodeURIComponent(it.slug));
          const d = await r.json();
          if (d.ok && d.quiz) {
            if (d.quiz.bank && d.quiz.bank.buttons && d.quiz.bank.buttons.length) {
              qList = d.quiz.bank.buttons.slice();
              if (d.quiz.bank.type && d.quiz.bank.type.length) qList.push(...d.quiz.bank.type);
              if (d.quiz.bank.match && d.quiz.bank.match.length) qList.push(...d.quiz.bank.match);
            } else if (Array.isArray(d.quiz.questions) && d.quiz.questions.length) {
              qList = d.quiz.questions.slice();
            }
          }
        } catch (_) {}
      }
      // 3. Agar mavzu nomi bo'lsa va savollar bo'lmasa — AI orqali olamiz
      if (!qList.length && it.title) {
        const body = {
          token: state.session ? state.session.token : '',
          mode: 'topic',
          topic: it.title + (it.subject ? ' (' + it.subject + (it.grade ? ', ' + it.grade + '-sinf' : '') + ')' : ''),
          count: 5,
          types: ['buttons'],
          lang: $('#aiLang') ? $('#aiLang').value : 'uz'
        };
        const r = await fetch('/api/ai/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        const d = await r.json();
        if (d.ok && Array.isArray(d.questions) && d.questions.length) {
          qList = d.questions;
        }
      }

      if (qList.length) {
        topicQuestionsList.push({ item: it, questions: qList });
      }
    }

    if (topicQuestionsList.length < 2) {
      throw new Error("Kamida 2 ta mavzudan savollarni olib bo‘lmadi.");
    }

    let allButtons = [];
    let allType = [];
    let allMatch = [];

    topicQuestionsList.forEach((tData) => {
      tData.questions.forEach((q) => {
        const norm = QT.normalize(q);
        if (norm.type === 'buttons') allButtons.push(norm);
        else if (norm.type === 'type') allType.push(norm);
        else if (norm.type === 'match') allMatch.push(norm);
      });
    });

    // Unikal savollarni saralaymiz
    allButtons = allButtons.filter((q, idx, arr) => arr.findIndex((x) => x.text === q.text) === idx);
    allButtons.forEach((q) => {
      q.pts = 1000;
      q.time = 20;
    });

    // 1 ta yozma savol
    let typeQ = allType.length ? allType[0] : null;
    if (!typeQ) {
      const cand = allButtons.find((q) => {
        const corr = String(q.options[q.correct] || '').trim();
        return corr && !corr.includes(' ') && corr.length <= 25;
      });
      if (cand) {
        typeQ = {
          id: QT.uid(),
          type: 'type',
          text: cand.text,
          answer: String(cand.options[cand.correct] || '').trim(),
          accept: [],
          explain: cand.explain || '',
          pts: 2000,
          time: 25
        };
      } else if (allButtons.length) {
        const fallback = allButtons[allButtons.length - 1];
        typeQ = {
          id: QT.uid(),
          type: 'type',
          text: fallback.text,
          answer: String(fallback.options[fallback.correct] || '').trim(),
          accept: [],
          explain: fallback.explain || '',
          pts: 2000,
          time: 25
        };
      }
    }
    if (typeQ) {
      typeQ.pts = 2000;
      typeQ.time = 25;
    }

    // 1 ta moslashtirish savoli
    let matchQ = allMatch.length ? allMatch[0] : null;
    if (!matchQ && allButtons.length >= 2) {
      const sample = allButtons.slice(0, 4);
      const pairs = sample
        .map((q) => ({
          left: (q.text || '').replace(/\?+$/, '').trim(),
          right: String(q.options[q.correct] || '').trim()
        }))
        .filter((p) => p.left && p.right);
      if (pairs.length >= 2) {
        matchQ = {
          id: QT.uid(),
          type: 'match',
          text: "Savollarni to'g'ri javoblari bilan moslang",
          pairs: pairs,
          pts: 3000,
          time: 40
        };
      }
    }
    if (matchQ) {
      matchQ.pts = 3000;
      matchQ.time = 40;
    }

    const finalButtons = allButtons.slice(0, neededButtons);
    while (finalButtons.length < neededButtons && allButtons.length > 0) {
      const clone = QT.clone(allButtons[finalButtons.length % allButtons.length]);
      clone.id = QT.uid();
      finalButtons.push(clone);
    }

    const assembled = [...finalButtons];
    if (typeQ) assembled.push(typeQ);
    if (matchQ) assembled.push(matchQ);

    const slotTemplate = [
      ...Array(finalButtons.length).fill('buttons'),
      ...(typeQ ? ['type'] : []),
      ...(matchQ ? ['match'] : [])
    ];

    const bank = {
      buttons: finalButtons,
      type: typeQ ? [typeQ] : [],
      match: matchQ ? [matchQ] : []
    };

    const finalTitle = customTitle || (N + ' ta mavzudan individual oraliq test');

    resetView();
    state.quiz.title = finalTitle;
    state.quiz.questions = assembled;
    state.quiz.bank = bank;
    state.quiz.slotTemplate = slotTemplate;
    if ($('#quizTitle')) $('#quizTitle').value = finalTitle;

    editingSlug = null;
    if ($('#updateQuizBtn')) $('#updateQuizBtn').hidden = true;
    if ($('#saveLinkBtn')) $('#saveLinkBtn').hidden = false;
    render();

    if ($('#savedBrowseWrap')) {
      $('#savedBrowseWrap').open = false;
      $('#savedBrowseWrap').hidden = true;
    }
    if ($('#multiTopicWrap')) {
      $('#multiTopicWrap').open = false;
      $('#multiTopicWrap').hidden = true;
    }
    QZ.show('dash');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    QZ.toast(
      N + ' ta mavzudan ' + assembled.length + ' talik Individual test tayyorlandi! (1-' + finalButtons.length + ': oddiy test, ' + (finalButtons.length + 1) + ': yozma, ' + assembled.length + ': moslashtirish)',
      'ok'
    );
  }

  function initSavedBrowse() {
    const wrap = $('#savedBrowseWrap');
    if (!wrap) return;
    const sourceTabs = $('#savedSourceTabs');
    const subjSel = $('#savedBrowseSubject');
    const gradeSel = $('#savedBrowseGrade');
    const topicSel = $('#savedBrowseTopic');
    const listEl = $('#savedBrowseList');
    const status = $('#savedBrowseStatus');
    const multiBar = $('#savedMultiBar');
    const multiCount = $('#savedMultiCount');
    const multiDetail = $('#savedMultiDetail');
    const multiCreateBtn = $('#savedMultiCreateBtn');
    const multiClearBtn = $('#savedMultiClearBtn');

    let all = null; // butun ro'yxat
    let curSource = ''; // '' = barchasi
    const selectedSlugs = new Set();

    function updateMultiBar() {
      if (!multiBar) return;
      const count = selectedSlugs.size;
      if (count === 0) {
        multiBar.hidden = true;
        if (multiCreateBtn) multiCreateBtn.disabled = true;
        return;
      }
      multiBar.hidden = false;
      if (count >= 2) {
        if (multiCreateBtn) multiCreateBtn.disabled = false;
        if (multiCount) multiCount.textContent = count + ' ta test tanlandi';
        const total = count * 5;
        const btnCount = total - 2;
        if (multiDetail) {
          multiDetail.textContent =
            total + ' talik Individual test: ' + btnCount + ' ta test + 1 yozma + 1 moslashtirish';
        }
      } else {
        if (multiCreateBtn) multiCreateBtn.disabled = true;
        if (multiCount) multiCount.textContent = '1 ta test tanlandi';
        if (multiDetail) multiDetail.textContent = 'Kamida 2 ta test tanlang (har biridan 5 tadan savol)';
      }
    }

    function filtered() {
      if (!all) return [];
      const s = subjSel.value;
      const g = gradeSel.value;
      const tp = topicSel.value;
      return all.filter(
        (r) =>
          (!curSource || r.source === curSource) &&
          (!s || r.subject === s) &&
          (!g || String(r.grade || '') === g) &&
          (!tp || r.topic === tp)
      );
    }

    function fillSelect(sel, values, suffix) {
      const cur = sel.value;
      sel.innerHTML =
        '<option value="">— barchasi —</option>' +
        values.map((v) => '<option value="' + esc(v) + '">' + esc(v) + (suffix || '') + '</option>').join('');
      if (values.indexOf(cur) >= 0) sel.value = cur;
    }

    function refreshFilterOptions() {
      if (!all) return;
      const bySource = all.filter((r) => !curSource || r.source === curSource);
      const subjects = Array.from(new Set(bySource.map((r) => r.subject).filter(Boolean))).sort();
      fillSelect(subjSel, subjects);
      const bySubject = bySource.filter((r) => !subjSel.value || r.subject === subjSel.value);
      const grades = Array.from(new Set(bySubject.map((r) => r.grade).filter((g) => g != null))).sort((a, b) => a - b);
      fillSelect(gradeSel, grades.map(String), '-sinf');
      const byGrade = bySubject.filter((r) => !gradeSel.value || String(r.grade || '') === gradeSel.value);
      const topics = Array.from(new Set(byGrade.map((r) => r.topic).filter(Boolean))).sort();
      fillSelect(topicSel, topics);
    }

    function renderList() {
      const rows = filtered();
      if (!rows.length) {
        listEl.innerHTML = '';
        if (all && all.length === 0) {
          status.textContent = 'Hozircha saqlangan testlar mavjud emas. Test tuzib, "Ulashish havolasi" yoki "Saqlash" orqali saqlashingiz mumkin.';
        } else {
          status.textContent = 'Tanlangan filtr bo‘yicha saqlangan test topilmadi.';
        }
        return;
      }
      status.textContent = '';
      listEl.innerHTML = rows
        .map((r) => {
          const parts = [];
          if (r.grade) parts.push(r.grade + '-sinf');
          if (r.subject) parts.push(esc(r.subject));
          if (r.topic) parts.push(esc(r.topic));
          const isSel = selectedSlugs.has(r.slug);
          return (
            '<div class="saved-item-row' + (isSel ? ' is-selected' : '') + '">' +
              '<label class="saved-item-chk-wrap" title="Bir nechta testni tanlash">' +
                '<input type="checkbox" class="saved-item-chk" data-slug="' + esc(r.slug) + '"' + (isSel ? ' checked' : '') + ' />' +
              '</label>' +
              '<button type="button" class="saved-item" data-slug="' + esc(r.slug) + '">' +
                '<b>' + esc(r.title || 'Test') + '</b>' +
                (parts.length ? '<span>' + parts.join(' · ') + '</span>' : '') +
              '</button>' +
            '</div>'
          );
        })
        .join('');
    }

    async function load(force) {
      if (all && !force) {
        refreshFilterOptions();
        renderList();
        return;
      }
      status.textContent = 'Yuklanmoqda...';
      try {
        const token = state.session ? state.session.token : '';
        const r = await fetch('/api/quizzes/list' + (token ? '?token=' + encodeURIComponent(token) : ''));
        const d = await r.json();
        if (!d.ok) throw new Error(d.error || 'bad');
        all = Array.isArray(d.quizzes) ? d.quizzes : [];
        refreshFilterOptions();
        renderList();
      } catch (e) {
        console.error('[savedBrowse load err]', e);
        status.textContent = 'Ro‘yxatni yuklab bo‘lmadi (' + (e.message || 'xato') + ').';
        all = null;
      }
    }

    openSavedBrowse = async function(force) {
      wrap.hidden = false;
      wrap.open = true;
      await load(force);
    };

    wrap.addEventListener('toggle', () => {
      if (wrap.open) load(false);
    });

    if (sourceTabs) {
      sourceTabs.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-source]');
        if (!b || !all) return;
        curSource = b.dataset.source;
        $$('#savedSourceTabs button').forEach((x) => x.classList.toggle('is-on', x === b));
        subjSel.value = '';
        gradeSel.value = '';
        topicSel.value = '';
        refreshFilterOptions();
        renderList();
      });
    }

    subjSel.addEventListener('change', () => {
      if (!all) return;
      gradeSel.value = '';
      topicSel.value = '';
      refreshFilterOptions();
      renderList();
    });

    gradeSel.addEventListener('change', () => {
      if (!all) return;
      topicSel.value = '';
      refreshFilterOptions();
      renderList();
    });

    topicSel.addEventListener('change', () => {
      if (!all) return;
      renderList();
    });

    listEl.addEventListener('change', (e) => {
      const chk = e.target.closest('.saved-item-chk');
      if (!chk) return;
      const slug = chk.dataset.slug;
      if (!slug) return;
      if (chk.checked) selectedSlugs.add(slug);
      else selectedSlugs.delete(slug);
      const row = chk.closest('.saved-item-row');
      if (row) row.classList.toggle('is-selected', chk.checked);
      updateMultiBar();
    });

    if (multiClearBtn) {
      multiClearBtn.addEventListener('click', () => {
        selectedSlugs.clear();
        $$('.saved-item-chk', listEl).forEach((c) => (c.checked = false));
        $$('.saved-item-row', listEl).forEach((r) => r.classList.remove('is-selected'));
        updateMultiBar();
      });
    }

    if (multiCreateBtn) {
      multiCreateBtn.addEventListener('click', async () => {
        if (selectedSlugs.size < 2) return;
        const slugs = Array.from(selectedSlugs);
        const orig = multiCreateBtn.textContent;
        multiCreateBtn.disabled = true;
        multiCreateBtn.textContent = 'Savollar yig‘ilmoqda...';

        try {
          const items = slugs.map((slug) => ({ slug: slug }));
          await assembleIndividualQuizFromItems(items);
        } catch (err) {
          console.error('[saved multi err]', err);
          QZ.toast('Test yaratishda xatolik: ' + err.message, 'bad');
        } finally {
          multiCreateBtn.disabled = false;
          multiCreateBtn.textContent = orig;
        }
      });
    }

    listEl.addEventListener('click', async (e) => {
      if (e.target.closest('.saved-item-chk-wrap')) return;
      const b = e.target.closest('.saved-item');
      if (!b) return;
      const slug = b.dataset.slug;
      if (!slug) return;
      b.classList.add('is-loading');
      try {
        const r = await fetch('/api/quizzes/' + encodeURIComponent(slug));
        const d = await r.json();
        if (!d.ok || !d.quiz) throw new Error(d.error || 'not_found');
        resetView();
        loadSaved(d.quiz);
        QZ.show('dash');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (err) {
        QZ.toast('Testni ochib bo‘lmadi. Qayta urinib ko‘ring.', 'bad');
      } finally {
        b.classList.remove('is-loading');
      }
    });
  }

  // Havola orqali ochilgan/saqlangan testni ko'rsatishda kerak bo'lmagan
  // qismlarni (mavzu tanlash, boshqa tab'lar, yaratish bo'limlari) yashiradi
  // — faqat "o'ynashga tayyor" ko'rinish (savollar/tanlov + boshlash tugmasi) qoladi.
  function hideCreateUi() {
    if ($('.dash-top')) $('.dash-top').hidden = true;
    if ($('#dashTabs')) $('#dashTabs').hidden = true;
    if ($('#panel-ai')) $('#panel-ai').hidden = true;
    if ($('#savedBrowseWrap')) $('#savedBrowseWrap').hidden = true;
  }

  // "Test yaratish" bosilganda — yuklangan testdan qolgan yashirin holatlar
  // bo'lsa, dashboardni yana to'liq (yaratish) ko'rinishiga qaytaradi.
  function resetView() {
    ['.dash', '#dashTabs', '#panel-manual', '#panel-ai', '#individualBlock', '#individualTypesWrap', '.dash-foot', '#saveLinkBtn'].forEach(
      (sel) => {
        const el = $(sel);
        if (el) el.hidden = false;
      }
    );
    // loadSaved() individual holatida #panel-ai ichidagi ba'zi qismlarni
    // alohida yashirgan edi (faqat "Individual qilish" tugmasi qolishi
    // uchun) — endi ularni ham qaytaramiz.
    $$('#panel-ai > *').forEach(
      (el) =>
        (el.hidden =
          el.id === 'aiBookWrap' || el.id === 'aiTextWrap' || el.id === 'aiPdfWrap' ||
          el.id === 'aiYillikWrap' || el.id === 'aiTogarakWrap')
    );
    if ($('#aiBtn')) $('#aiBtn').hidden = false;
    if ($('#aiStatus')) $('#aiStatus').hidden = false;
    savedIndividual = null;
    editingSlug = null;
    fixedAutoSlug = null;
    moreTopicExhausted = false;
    if ($('#updateQuizBtn')) $('#updateQuizBtn').hidden = true;
    if ($('#saveLinkStatus')) $('#saveLinkStatus').textContent = '';
    // Saqlangan testlar paneli "Test yaratish"da endi umuman ko'rinmaydi —
    // u faqat alohida "Saqlangan testlar" tugmasi orqali ochiladi.
    const browseWrap = $('#savedBrowseWrap');
    if (browseWrap) {
      browseWrap.open = false;
      browseWrap.hidden = true;
    }
    const multiWrap = $('#multiTopicWrap');
    if (multiWrap) {
      multiWrap.open = false;
      multiWrap.hidden = true;
    }
    // Avval ochilgan (saqlangan yoki qoralama) testdan qolgan savollar
    // "Test yaratish" bosilganda olib tashlanadi — chinakam bo'sh boshlanadi.
    state.quiz.questions = [];
    state.quiz.title = '';
    if ($('#quizTitle')) $('#quizTitle').value = '';
    openId = null;
    lastAiPayload = null;
    if ($('#moreAiQBtn')) $('#moreAiQBtn').hidden = true;
    if (QZ.applyLang) QZ.applyLang();
    setSource('topic');
    switchTab('topic');
    render();
  }

  /* Oddiy (fixed) test har doim TAHRIRLASH rejimida ochiladi: savollar
     ro'yxati odatdagidek tahrirlanadi va pastda "O'zgarishlarni saqlash"
     tugmasi chiqadi (havola o'zgarmaydi) — qayerdan ochilishidan qat'i
     nazar (admin panel, "Saqlangan testlar" ro'yxati, /t/<slug> havolasi).
     Individual test hech qachon shu yerda tahrirlanmaydi (faqat AI banki). */
  function loadSaved(data) {
    // Har yuklashda toza holat: tahrirlash tugmasi faqat pastdagi "fixed"
    // shoxida yoqiladi (individual testda umuman chiqmaydi).
    editingSlug = null;
    if ($('#updateQuizBtn')) $('#updateQuizBtn').hidden = true;
    if ($('#quizTitle')) $('#quizTitle').value = data.title || '';
    hideCreateUi();
    if (data.title) {
      const heading = document.querySelector('.screen-title');
      if (heading) heading.textContent = data.title;
    }

    if (data.mode === 'individual') {
      // Savollar ro'yxati/AI yaratish bo'limlari kerak emas — faqat
      // "Individual qilish" tugmasi bilan tayyor holat ko'rsatiladi. Bu tugma
      // "Generatsiya qilish" bilan bir qatorda (#panel-ai ichida) turgani
      // uchun butun panelni emas, faqat kerak bo'lmagan qismlarini yashiramiz.
      if ($('#panel-manual')) $('#panel-manual').hidden = true;
      if ($('#individualTypesWrap')) $('#individualTypesWrap').hidden = true;
      if ($('.dash-foot')) $('.dash-foot').hidden = true;
      if ($('#panel-ai')) $('#panel-ai').hidden = false;
      $$('#panel-ai > *').forEach((el) => {
        if (!el.classList.contains('ai-run')) el.hidden = true;
      });
      if ($('#aiBtn')) $('#aiBtn').hidden = true;
      if ($('#aiStatus')) $('#aiStatus').hidden = true;
      if (Array.isArray(data.slot_template)) {
        const grid = $('#individualTypesGrid');
        if (grid) {
          data.slot_template.forEach((ty, i) => {
            const s = grid.querySelector('select[data-slot="' + i + '"]');
            if (s) s.value = ty;
          });
        }
      }
      // saveQuiz() bank bo'lmasa saqlashning o'ziga yo'l qo'ymaydi (server/quizzes.js),
      // shuning uchun mode==='individual' bo'lgan har qanday saqlangan test
      // aynan o'sha bank bilan tayyor hisoblanadi — qayta AI chaqirish shart emas.
      const status = $('#saveLinkStatus');
      savedIndividual = {
        slug: data.slug,
        title: data.title || '',
        grade: data.grade || '',
        subject: data.subject || '',
        topic: data.topic || '',
        bookTitle: data.book_title || '',
        bookFile: data.book_file || '',
        pageFrom: data.page_from || null,
        pageTo: data.page_to || null,
        source: data.source || null
      };
      const parts = [];
      if (data.grade) parts.push(data.grade + '-sinf');
      if (data.subject) parts.push(data.subject);
      if (data.topic) parts.push(data.topic);
      if (status)
        status.textContent =
          'Saqlangan individual test yuklandi' +
          (parts.length ? ' (' + parts.join(' · ') + ')' : '') +
          ' — “Individual test boshlash” tugmasini bosing.';
      return;
    }

    // Oddiy (fixed) test — savollar ro'yxati o'zi "tayyor holat": ko'rib
    // chiqish + "O'yinni boshlash" tugmasi. "Havola bilan saqlash" kerak
    // emas (allaqachon saqlangan) — buning o'rniga "O'zgarishlarni saqlash"
    // ISHLAYDI (qayerdan ochilgan bo'lishidan qat'i nazar: admin panel,
    // "Saqlangan testlar" ro'yxati yoki to'g'ridan-to'g'ri /t/<slug>
    // havolasi) — aks holda o'qituvchi savol o'chirib/qo'shib, saqlay
    // olmay qolardi (egalik server tomonida allaqachon tekshiriladi).
    if ($('#saveLinkBtn')) $('#saveLinkBtn').hidden = true;
    if ($('#individualBlock')) $('#individualBlock').hidden = true;
    if ($('#individualTypesWrap')) $('#individualTypesWrap').hidden = true;
    state.quiz.title = data.title || '';
    state.quiz.questions = (Array.isArray(data.questions) ? data.questions : []).map(QT.normalize);
    editingSlug = data.slug || null;
    if ($('#updateQuizBtn')) $('#updateQuizBtn').hidden = !editingSlug;
    if (editingSlug && $('#saveLinkStatus')) {
      const parts = [];
      if (data.grade) parts.push(data.grade + '-sinf');
      if (data.subject) parts.push(data.subject);
      if (data.topic) parts.push(data.topic);
      $('#saveLinkStatus').textContent =
        'Tahrirlash rejimi' + (parts.length ? ' — ' + parts.join(' · ') : '') +
        '. Savollarni o‘zgartirib “O‘zgarishlarni saqlash”ni bosing; havola (/t/' + data.slug + ') o‘zgarmaydi.';
    }
    openId = null;
    lastAiPayload = null;
    if ($('#moreAiQBtn')) $('#moreAiQBtn').hidden = true;
    switchTab('manual');
    render();
  }


  /* =========================================================================
     Alohida bo'lim: Bob yoki bir nechta mavzudan test yaratish
     ========================================================================= */
  let openMultiTopic = null;

  function initMultiTopicFeature() {
    const wrap = $('#multiTopicWrap');
    if (!wrap) return;
    const sourceTabs = $('#multiSourceTabs');
    const subjSel = $('#multiSubjSel');
    const gradeSel = $('#multiGradeSel');
    const groupSel = $('#multiGroupSel');
    const savedSourceSel = $('#multiSavedSourceSel');
    const subjField = $('#multiSubjField');
    const gradeField = $('#multiGradeField');
    const groupField = $('#multiGroupField');
    const savedSourceField = $('#multiSavedSourceField');
    const filtersForm = $('#multiFiltersForm');
    const customWrap = $('#multiCustomWrap');
    const customText = $('#multiCustomText');
    const listEl = $('#multiTopicList');
    const status = $('#multiTopicStatus');
    const bar = $('#multiActionBar');
    const countPill = $('#multiSelectedCount');
    const hintPill = $('#multiSelectedHint');
    const createBtn = $('#multiDoCreateBtn');
    const clearBtn = $('#multiDoClearBtn');

    let curSource = 'book'; // 'book' | 'yillik' | 'togarak' | 'saved' | 'custom'
    const selected = new Map();

    function updateMultiBar(overrideCount) {
      const count = overrideCount !== undefined ? overrideCount : selected.size;
      if (count === 0) {
        if (bar) bar.hidden = true;
        if (createBtn) createBtn.disabled = true;
        return;
      }
      if (bar) bar.hidden = false;
      if (count >= 2) {
        if (createBtn) createBtn.disabled = false;
        if (countPill) countPill.textContent = count + ' ta mavzu tanlandi';
        const total = count * 5;
        const btnCount = total - 2;
        if (hintPill) {
          hintPill.textContent =
            total + ' ta savol: ' + btnCount + ' ta test (1000 ball) + 1 ta yozma (2000 ball) + 1 ta moslashtirish (3000 ball)';
        }
      } else {
        if (createBtn) createBtn.disabled = true;
        if (countPill) countPill.textContent = '1 ta mavzu tanlandi';
        if (hintPill) hintPill.textContent = 'Kamida 2 ta mavzu tanlang (har biridan 5 tadan savol)';
      }
    }

    async function loadAllTocs() {
      if (!bookTocLoaded) await loadBookToc();
      if (!yillikTocLoaded) await loadYillikToc();
      if (!togarakTocLoaded) await loadTogarakToc();
    }

    async function populateSubjects() {
      await loadAllTocs();
      const subjects = new Set();
      if (curSource === 'book' && bookToc) {
        Object.keys(bookToc).forEach((s) => subjects.add(s));
      } else if (curSource === 'yillik' && yillikToc) {
        Object.keys(yillikToc).forEach((s) => subjects.add(s));
      } else if (curSource === 'togarak' && togarakToc) {
        Object.keys(togarakToc).forEach((s) => subjects.add(s));
      } else if (curSource === 'saved') {
        // Saqlangan testlardan fanlarni yig'amiz
        try {
          const r = await fetch('/api/quizzes/list');
          const d = await r.json();
          if (d.ok && Array.isArray(d.quizzes)) {
            d.quizzes.forEach((q) => { if (q.subject) subjects.add(q.subject); });
          }
        } catch (_) {}
      } else {
        if (bookToc) Object.keys(bookToc).forEach((s) => subjects.add(s));
        if (yillikToc) Object.keys(yillikToc).forEach((s) => subjects.add(s));
      }

      const sorted = Array.from(subjects).sort();
      subjSel.innerHTML =
        (curSource === 'saved' ? '<option value="">— barcha fanlar —</option>' : '<option value="">— fan tanlang —</option>') +
        sorted.map((s) => '<option value="' + esc(s) + '">' + esc(s) + '</option>').join('');
    }

    function onSubjChange() {
      const subject = subjSel.value;
      selected.clear();
      updateMultiBar();

      if (curSource === 'togarak') {
        groupSel.innerHTML = '<option value="">— guruh tanlang —</option>';
        if (!subject || !togarakToc || !togarakToc[subject]) return;
        const groups = togarakToc[subject];
        Object.keys(groups).forEach((key) => {
          const opt = document.createElement('option');
          opt.value = key;
          opt.textContent = togarakGroupLabel(groups[key]);
          groupSel.appendChild(opt);
        });
        if (groupSel.options.length > 1) {
          groupSel.selectedIndex = 1;
          renderMultiList();
        }
        return;
      }

      gradeSel.innerHTML = (curSource === 'saved' ? '<option value="">— barcha sinflar —</option>' : '<option value="">— sinf tanlang —</option>');
      listEl.innerHTML = '';

      if (!subject && curSource !== 'saved') {
        gradeSel.disabled = true;
        return;
      }

      const grades = new Set();
      if (curSource === 'book' && bookToc && bookToc[subject]) {
        Object.keys(bookToc[subject]).forEach((g) => grades.add(Number(g)));
      } else if (curSource === 'yillik' && yillikToc && yillikToc[subject]) {
        Object.keys(yillikToc[subject]).forEach((g) => grades.add(Number(g)));
      } else if (curSource === 'saved') {
        [5, 6, 7, 8, 9, 10, 11].forEach((g) => grades.add(g));
      } else {
        if (bookToc && bookToc[subject]) Object.keys(bookToc[subject]).forEach((g) => grades.add(Number(g)));
        if (yillikToc && yillikToc[subject]) Object.keys(yillikToc[subject]).forEach((g) => grades.add(Number(g)));
      }

      const sortedGrades = Array.from(grades).sort((a, b) => a - b);
      gradeSel.disabled = false;
      sortedGrades.forEach((g) => {
        const opt = document.createElement('option');
        opt.value = String(g);
        opt.textContent = g + '-sinf';
        gradeSel.appendChild(opt);
      });

      if (curSource === 'saved') {
        renderMultiList();
      } else if (sortedGrades.length) {
        gradeSel.value = String(sortedGrades[0]);
        renderMultiList();
      }
    }

    async function switchMultiSource(src) {
      curSource = src;
      selected.clear();
      updateMultiBar();
      listEl.innerHTML = '';
      if (status) status.textContent = '';

      if (sourceTabs) {
        $$('button', sourceTabs).forEach((b) => b.classList.toggle('is-on', b.dataset.msource === src));
      }

      if (src === 'custom') {
        if (filtersForm) filtersForm.hidden = true;
        if (customWrap) customWrap.hidden = false;
        if (customText) {
          customText.focus();
          parseCustomText();
        }
        return;
      }

      if (filtersForm) filtersForm.hidden = false;
      if (customWrap) customWrap.hidden = true;

      if (src === 'togarak') {
        if (subjField) subjField.hidden = false;
        if (gradeField) gradeField.hidden = true;
        if (groupField) groupField.hidden = false;
        if (savedSourceField) savedSourceField.hidden = true;
      } else if (src === 'saved') {
        if (subjField) subjField.hidden = false;
        if (gradeField) gradeField.hidden = false;
        gradeSel.disabled = false;
        if (groupField) groupField.hidden = true;
        if (savedSourceField) savedSourceField.hidden = false;
      } else {
        if (subjField) subjField.hidden = false;
        if (gradeField) gradeField.hidden = false;
        if (groupField) groupField.hidden = true;
        if (savedSourceField) savedSourceField.hidden = true;
      }

      await populateSubjects();
      onSubjChange();
    }

    function parseCustomText() {
      if (!customText) return;
      const lines = customText.value
        .split('\n')
        .map((s) => s.replace(/^[0-9]+[.\-\)]\s*/, '').trim())
        .filter((s) => s.length >= 3);
      updateMultiBar(lines.length);
    }

    async function renderMultiList() {
      try {
        const subject = subjSel.value;
        const grade = gradeSel.value;
        selected.clear();
        updateMultiBar();

        if (curSource === 'custom') return;

        // 1. Saqlangan testlar (Barcha manbalardan: mavzu, matn, pdf, kitob, reja, to'garak)
        if (curSource === 'saved') {
          listEl.innerHTML = '<p class="hint">Saqlangan testlar yuklanmoqda...</p>';
          const token = state.session ? state.session.token : '';
          let quizzes = [];
          try {
            const r = await fetch('/api/quizzes/list' + (token ? '?token=' + encodeURIComponent(token) : ''));
            const d = await r.json();
            quizzes = (d && d.ok && Array.isArray(d.quizzes)) ? d.quizzes : [];
          } catch (e) {
            quizzes = [];
          }

          // Mijoz tomonida filtrlash (tez va xatosiz)
          if (subject) {
            quizzes = quizzes.filter((q) => String(q.subject || '').toLowerCase() === subject.toLowerCase());
          }
          if (grade) {
            quizzes = quizzes.filter((q) => String(q.grade || '') === String(grade));
          }
          const srcFilter = savedSourceSel ? savedSourceSel.value : '';
          if (srcFilter) {
            quizzes = quizzes.filter((q) => q.source === srcFilter);
          }

          if (!quizzes.length) {
            listEl.innerHTML =
              '<p class="hint">Saqlangan testlar topilmadi. Boshqa manbani tanlang yoki "Mavzular (AI orqali)" bo‘limidan foydalaning.</p>';
            return;
          }

          listEl.innerHTML = quizzes
            .map((q, idx) => {
              const key = 's:' + (q.slug || idx);
              const parts = [];
              if (q.grade) parts.push(q.grade + '-sinf');
              if (q.subject) parts.push(esc(q.subject));
              if (q.source) parts.push(esc(q.source));
              return (
                '<label class="multi-topic-item">' +
                  '<input type="checkbox" class="multi-chk" data-key="' + esc(key) + '" data-title="' + esc(q.title || q.topic || 'Test') + '" data-source="saved" data-slug="' + esc(q.slug) + '" />' +
                  '<span class="multi-topic-name"><b>' + esc(q.title || q.topic || 'Test') + '</b>' +
                  (parts.length ? ' <span class="hint">(' + parts.join(' · ') + ')</span>' : '') +
                  '</span>' +
                  '<span class="badge-saved">⚡ Saqlangan</span>' +
                '</label>'
              );
            })
            .join('');
          return;
        }

        // 2. To'garak mashg'ulotlari
        if (curSource === 'togarak') {
          const groupKey = groupSel ? groupSel.value : '';
          if (!subject || !groupKey || !togarakToc || !togarakToc[subject] || !togarakToc[subject][groupKey]) {
            listEl.innerHTML = '<p class="hint">Fan va to‘garak guruhini tanlang.</p>';
            return;
          }
          const group = togarakToc[subject][groupKey];
          const html = [];
          (group.sections || []).forEach((sec, si) => {
            html.push('<div class="topic-group-title">' + esc(sec.title || ('Bo‘lim ' + (si + 1))) + '</div>');
            (sec.lessons || []).forEach((lesson, li) => {
              const key = 'tg:' + si + ':' + li;
              const label = lesson.n + '-mashg‘ulot: ' + lesson.topic;
              html.push(
                '<label class="multi-topic-item">' +
                  '<input type="checkbox" class="multi-chk" data-key="' + esc(key) + '" data-title="' + esc(lesson.topic) + '" data-source="togarak" />' +
                  '<span class="multi-topic-name">' + esc(label) + '</span>' +
                '</label>'
              );
            });
          });
          listEl.innerHTML = html.join('') || '<p class="hint">Mashg‘ulotlar topilmadi.</p>';
          return;
        }

        if (!subject || !grade) {
          listEl.innerHTML = '<p class="hint">Fan va sinfni tanlang.</p>';
          return;
        }

        // 3. Darslik (Kitobdan)
        if (curSource === 'book') {
          const books = bookToc && bookToc[subject] && bookToc[subject][grade] ? bookToc[subject][grade] : [];
          if (!books.length) {
            listEl.innerHTML = '<p class="hint">Bu sinf uchun darslik topilmadi.</p>';
            return;
          }
          const html = [];
          books.forEach((book, bi) => {
            (book.chapters || []).forEach((ch, ci) => {
              const subs = bookSubtopics(ch);
              if (!subs.length) return;
              html.push('<div class="multi-chap-group" data-chap-idx="' + bi + '-' + ci + '">');
              html.push(
                '<div class="multi-chap-head">' +
                  '<span><b>' + (ci + 1) + '-bob:</b> ' + esc(ch.title) + '</span>' +
                  '<button type="button" class="btn btn-quiet btn-xs multi-chap-toggle" data-target="c-' + bi + '-' + ci + '">Bobni tanlash</button>' +
                '</div>'
              );
              subs.forEach((t, ti) => {
                const key = 'b:' + bi + ':' + ci + ':' + ti;
                const pageTxt = t.page ? t.page + '-bet' : '';
                html.push(
                  '<label class="multi-topic-item" data-group="c-' + bi + '-' + ci + '">' +
                    '<input type="checkbox" class="multi-chk" data-key="' + esc(key) + '" data-title="' + esc(t.title) + '" data-source="book" data-file="' + esc(book.file || '') + '" data-from="' + (t.page || '') + '" />' +
                    '<span class="multi-topic-name">' + esc(t.title) + '</span>' +
                    (pageTxt ? '<span class="topic-row-page">' + esc(pageTxt) + '</span>' : '') +
                  '</label>'
                );
              });
              html.push('</div>');
            });
          });
          listEl.innerHTML = html.join('') || '<p class="hint">Mavzular topilmadi.</p>';
          return;
        }

        // 4. Yillik reja (Darslar) — og'ir qidiruvsiz, 0.01 soniyada yengil yuklanadi
        if (curSource === 'yillik') {
          const entry = yillikToc && yillikToc[subject] && yillikToc[subject][grade];
          if (!entry) {
            listEl.innerHTML = '<p class="hint">Bu sinf uchun yillik reja topilmadi.</p>';
            return;
          }
          const list = flattenLessons(entry);
          const ranges = inferLessonRanges(list);
          const html = [];
          let lastSi = -1;
          list.forEach((item, i) => {
            if (item.si !== lastSi) {
              html.push('<div class="topic-group-title">' + esc(item.section.section) + '</div>');
              lastSi = item.si;
            }
            const lesson = item.lesson;
            if (lesson.assessment) return;
            const range = ranges[i];
            const label = lesson.n + '-dars: ' + lesson.topic;
            const key = 'y:' + item.si + ':' + item.li;
            const pageTxt = range ? (range.from + '–' + (range.to - 1) + '-bet') : '';
            html.push(
              '<label class="multi-topic-item">' +
                '<input type="checkbox" class="multi-chk" data-key="' + esc(key) + '" data-title="' + esc(lesson.topic) + '" data-source="yillik" data-from="' + (range ? range.from : '') + '" data-to="' + (range ? range.to : '') + '" />' +
                '<span class="multi-topic-name">' + esc(label) + '</span>' +
                (pageTxt ? '<span class="topic-row-page">' + esc(pageTxt) + '</span>' : '') +
              '</label>'
            );
          });
          listEl.innerHTML = html.join('') || '<p class="hint">Reja darslari topilmadi.</p>';
        }
      } catch (err) {
        console.error('[renderMultiList err]', err);
        listEl.innerHTML = '<p class="hint">Mavzularni yuklashda xatolik: ' + esc(err.message) + '</p>';
      }
    }

    listEl.addEventListener('change', (e) => {
      const chk = e.target.closest('.saved-item-chk');
      if (!chk) return;
      const slug = chk.dataset.slug;
      if (!slug) return;
      if (chk.checked) selectedSlugs.add(slug);
      else selectedSlugs.delete(slug);
      const row = chk.closest('.saved-item-row');
      if (row) row.classList.toggle('is-selected', chk.checked);
      updateMultiBar();
    });

    if (multiClearBtn) {
      multiClearBtn.addEventListener('click', () => {
        selectedSlugs.clear();
        $$('.saved-item-chk', listEl).forEach((c) => (c.checked = false));
        $$('.saved-item-row', listEl).forEach((r) => r.classList.remove('is-selected'));
        updateMultiBar();
      });
    }

    if (multiCreateBtn) {
      multiCreateBtn.addEventListener('click', async () => {
        if (selectedSlugs.size < 2) return;
        const slugs = Array.from(selectedSlugs);
        const orig = multiCreateBtn.textContent;
        multiCreateBtn.disabled = true;
        multiCreateBtn.textContent = 'Savollar yig‘ilmoqda...';

        try {
          const items = slugs.map((slug) => ({ slug: slug }));
          await assembleIndividualQuizFromItems(items);
        } catch (err) {
          console.error('[saved multi err]', err);
          QZ.toast('Test yaratishda xatolik: ' + err.message, 'bad');
        } finally {
          multiCreateBtn.disabled = false;
          multiCreateBtn.textContent = orig;
        }
      });
    }

    listEl.addEventListener('click', async (e) => {
      if (e.target.closest('.saved-item-chk-wrap')) return;
      const b = e.target.closest('.saved-item');
      if (!b) return;
      const slug = b.dataset.slug;
      if (!slug) return;
      b.classList.add('is-loading');
      try {
        const r = await fetch('/api/quizzes/' + encodeURIComponent(slug));
        const d = await r.json();
        if (!d.ok || !d.quiz) throw new Error(d.error || 'not_found');
        resetView();
        loadSaved(d.quiz);
        QZ.show('dash');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (err) {
        QZ.toast('Testni ochib bo‘lmadi. Qayta urinib ko‘ring.', 'bad');
      } finally {
        b.classList.remove('is-loading');
      }
    });
  }

  // Havola orqali ochilgan/saqlangan testni ko'rsatishda kerak bo'lmagan
  // qismlarni (mavzu tanlash, boshqa tab'lar, yaratish bo'limlari) yashiradi
  // — faqat "o'ynashga tayyor" ko'rinish (savollar/tanlov + boshlash tugmasi) qoladi.
  function hideCreateUi() {
    if ($('.dash-top')) $('.dash-top').hidden = true;
    if ($('#dashTabs')) $('#dashTabs').hidden = true;
    if ($('#panel-ai')) $('#panel-ai').hidden = true;
    if ($('#savedBrowseWrap')) $('#savedBrowseWrap').hidden = true;
  }

  // "Test yaratish" bosilganda — yuklangan testdan qolgan yashirin holatlar
  // bo'lsa, dashboardni yana to'liq (yaratish) ko'rinishiga qaytaradi.
  function resetView() {
    ['.dash', '#dashTabs', '#panel-manual', '#panel-ai', '#individualBlock', '#individualTypesWrap', '.dash-foot', '#saveLinkBtn'].forEach(
      (sel) => {
        const el = $(sel);
        if (el) el.hidden = false;
      }
    );
    // loadSaved() individual holatida #panel-ai ichidagi ba'zi qismlarni
    // alohida yashirgan edi (faqat "Individual qilish" tugmasi qolishi
    // uchun) — endi ularni ham qaytaramiz.
    $$('#panel-ai > *').forEach(
      (el) =>
        (el.hidden =
          el.id === 'aiBookWrap' || el.id === 'aiTextWrap' || el.id === 'aiPdfWrap' ||
          el.id === 'aiYillikWrap' || el.id === 'aiTogarakWrap')
    );
    if ($('#aiBtn')) $('#aiBtn').hidden = false;
    if ($('#aiStatus')) $('#aiStatus').hidden = false;
    savedIndividual = null;
    editingSlug = null;
    fixedAutoSlug = null;
    moreTopicExhausted = false;
    if ($('#updateQuizBtn')) $('#updateQuizBtn').hidden = true;
    if ($('#saveLinkStatus')) $('#saveLinkStatus').textContent = '';
    // Saqlangan testlar paneli "Test yaratish"da endi umuman ko'rinmaydi —
    // u faqat alohida "Saqlangan testlar" tugmasi orqali ochiladi.
    const browseWrap = $('#savedBrowseWrap');
    if (browseWrap) {
      browseWrap.open = false;
      browseWrap.hidden = true;
    }
    const multiWrap = $('#multiTopicWrap');
    if (multiWrap) {
      multiWrap.open = false;
      multiWrap.hidden = true;
    }
    // Avval ochilgan (saqlangan yoki qoralama) testdan qolgan savollar
    // "Test yaratish" bosilganda olib tashlanadi — chinakam bo'sh boshlanadi.
    state.quiz.questions = [];
    state.quiz.title = '';
    if ($('#quizTitle')) $('#quizTitle').value = '';
    openId = null;
    lastAiPayload = null;
    if ($('#moreAiQBtn')) $('#moreAiQBtn').hidden = true;
    if (QZ.applyLang) QZ.applyLang();
    setSource('topic');
    switchTab('topic');
    render();
  }

  /* Oddiy (fixed) test har doim TAHRIRLASH rejimida ochiladi: savollar
     ro'yxati odatdagidek tahrirlanadi va pastda "O'zgarishlarni saqlash"
     tugmasi chiqadi (havola o'zgarmaydi) — qayerdan ochilishidan qat'i
     nazar (admin panel, "Saqlangan testlar" ro'yxati, /t/<slug> havolasi).
     Individual test hech qachon shu yerda tahrirlanmaydi (faqat AI banki). */
  function loadSaved(data) {
    // Har yuklashda toza holat: tahrirlash tugmasi faqat pastdagi "fixed"
    // shoxida yoqiladi (individual testda umuman chiqmaydi).
    editingSlug = null;
    if ($('#updateQuizBtn')) $('#updateQuizBtn').hidden = true;
    if ($('#quizTitle')) $('#quizTitle').value = data.title || '';
    hideCreateUi();
    if (data.title) {
      const heading = document.querySelector('.screen-title');
      if (heading) heading.textContent = data.title;
    }

    if (data.mode === 'individual') {
      // Savollar ro'yxati/AI yaratish bo'limlari kerak emas — faqat
      // "Individual qilish" tugmasi bilan tayyor holat ko'rsatiladi. Bu tugma
      // "Generatsiya qilish" bilan bir qatorda (#panel-ai ichida) turgani
      // uchun butun panelni emas, faqat kerak bo'lmagan qismlarini yashiramiz.
      if ($('#panel-manual')) $('#panel-manual').hidden = true;
      if ($('#individualTypesWrap')) $('#individualTypesWrap').hidden = true;
      if ($('.dash-foot')) $('.dash-foot').hidden = true;
      if ($('#panel-ai')) $('#panel-ai').hidden = false;
      $$('#panel-ai > *').forEach((el) => {
        if (!el.classList.contains('ai-run')) el.hidden = true;
      });
      if ($('#aiBtn')) $('#aiBtn').hidden = true;
      if ($('#aiStatus')) $('#aiStatus').hidden = true;
      if (Array.isArray(data.slot_template)) {
        const grid = $('#individualTypesGrid');
        if (grid) {
          data.slot_template.forEach((ty, i) => {
            const s = grid.querySelector('select[data-slot="' + i + '"]');
            if (s) s.value = ty;
          });
        }
      }
      // saveQuiz() bank bo'lmasa saqlashning o'ziga yo'l qo'ymaydi (server/quizzes.js),
      // shuning uchun mode==='individual' bo'lgan har qanday saqlangan test
      // aynan o'sha bank bilan tayyor hisoblanadi — qayta AI chaqirish shart emas.
      const status = $('#saveLinkStatus');
      savedIndividual = {
        slug: data.slug,
        title: data.title || '',
        grade: data.grade || '',
        subject: data.subject || '',
        topic: data.topic || '',
        bookTitle: data.book_title || '',
        bookFile: data.book_file || '',
        pageFrom: data.page_from || null,
        pageTo: data.page_to || null,
        source: data.source || null
      };
      const parts = [];
      if (data.grade) parts.push(data.grade + '-sinf');
      if (data.subject) parts.push(data.subject);
      if (data.topic) parts.push(data.topic);
      if (status)
        status.textContent =
          'Saqlangan individual test yuklandi' +
          (parts.length ? ' (' + parts.join(' · ') + ')' : '') +
          ' — “Individual test boshlash” tugmasini bosing.';
      return;
    }

    // Oddiy (fixed) test — savollar ro'yxati o'zi "tayyor holat": ko'rib
    // chiqish + "O'yinni boshlash" tugmasi. "Havola bilan saqlash" kerak
    // emas (allaqachon saqlangan) — buning o'rniga "O'zgarishlarni saqlash"
    // ISHLAYDI (qayerdan ochilgan bo'lishidan qat'i nazar: admin panel,
    // "Saqlangan testlar" ro'yxati yoki to'g'ridan-to'g'ri /t/<slug>
    // havolasi) — aks holda o'qituvchi savol o'chirib/qo'shib, saqlay
    // olmay qolardi (egalik server tomonida allaqachon tekshiriladi).
    if ($('#saveLinkBtn')) $('#saveLinkBtn').hidden = true;
    if ($('#individualBlock')) $('#individualBlock').hidden = true;
    if ($('#individualTypesWrap')) $('#individualTypesWrap').hidden = true;
    state.quiz.title = data.title || '';
    state.quiz.questions = (Array.isArray(data.questions) ? data.questions : []).map(QT.normalize);
    editingSlug = data.slug || null;
    if ($('#updateQuizBtn')) $('#updateQuizBtn').hidden = !editingSlug;
    if (editingSlug && $('#saveLinkStatus')) {
      const parts = [];
      if (data.grade) parts.push(data.grade + '-sinf');
      if (data.subject) parts.push(data.subject);
      if (data.topic) parts.push(data.topic);
      $('#saveLinkStatus').textContent =
        'Tahrirlash rejimi' + (parts.length ? ' — ' + parts.join(' · ') : '') +
        '. Savollarni o‘zgartirib “O‘zgarishlarni saqlash”ni bosing; havola (/t/' + data.slug + ') o‘zgarmaydi.';
    }
    openId = null;
    lastAiPayload = null;
    if ($('#moreAiQBtn')) $('#moreAiQBtn').hidden = true;
    switchTab('manual');
    render();
  }


  /* =========================================================================
     Alohida bo'lim: Bob yoki bir nechta mavzudan test yaratish
     ========================================================================= */
  let openMultiTopic = null;

  function initMultiTopicFeature() {
    const wrap = $('#multiTopicWrap');
    if (!wrap) return;
    const sourceTabs = $('#multiSourceTabs');
    const subjSel = $('#multiSubjSel');
    const gradeSel = $('#multiGradeSel');
    const groupSel = $('#multiGroupSel');
    const savedSourceSel = $('#multiSavedSourceSel');
    const subjField = $('#multiSubjField');
    const gradeField = $('#multiGradeField');
    const groupField = $('#multiGroupField');
    const savedSourceField = $('#multiSavedSourceField');
    const filtersForm = $('#multiFiltersForm');
    const customWrap = $('#multiCustomWrap');
    const customText = $('#multiCustomText');
    const listEl = $('#multiTopicList');
    const status = $('#multiTopicStatus');
    const bar = $('#multiActionBar');
    const countPill = $('#multiSelectedCount');
    const hintPill = $('#multiSelectedHint');
    const createBtn = $('#multiDoCreateBtn');
    const clearBtn = $('#multiDoClearBtn');

    let curSource = 'book'; // 'book' | 'yillik' | 'togarak' | 'saved' | 'custom'
    const selected = new Map();

    function updateMultiBar(overrideCount) {
      const count = overrideCount !== undefined ? overrideCount : selected.size;
      if (count === 0) {
        if (bar) bar.hidden = true;
        if (createBtn) createBtn.disabled = true;
        return;
      }
      if (bar) bar.hidden = false;
      if (count >= 2) {
        if (createBtn) createBtn.disabled = false;
        if (countPill) countPill.textContent = count + ' ta mavzu tanlandi';
        const total = count * 5;
        const btnCount = total - 2;
        if (hintPill) {
          hintPill.textContent =
            total + ' ta savol: ' + btnCount + ' ta test (1000 ball) + 1 ta yozma (2000 ball) + 1 ta moslashtirish (3000 ball)';
        }
      } else {
        if (createBtn) createBtn.disabled = true;
        if (countPill) countPill.textContent = '1 ta mavzu tanlandi';
        if (hintPill) hintPill.textContent = 'Kamida 2 ta mavzu tanlang (har biridan 5 tadan savol)';
      }
    }

    async function loadAllTocs() {
      if (!bookTocLoaded) await loadBookToc();
      if (!yillikTocLoaded) await loadYillikToc();
      if (!togarakTocLoaded) await loadTogarakToc();
    }

    async function populateSubjects() {
      await loadAllTocs();
      const subjects = new Set();
      if (curSource === 'book' && bookToc) {
        Object.keys(bookToc).forEach((s) => subjects.add(s));
      } else if (curSource === 'yillik' && yillikToc) {
        Object.keys(yillikToc).forEach((s) => subjects.add(s));
      } else if (curSource === 'togarak' && togarakToc) {
        Object.keys(togarakToc).forEach((s) => subjects.add(s));
      } else if (curSource === 'saved') {
        // Saqlangan testlardan fanlarni yig'amiz
        try {
          const r = await fetch('/api/quizzes/list');
          const d = await r.json();
          if (d.ok && Array.isArray(d.quizzes)) {
            d.quizzes.forEach((q) => { if (q.subject) subjects.add(q.subject); });
          }
        } catch (_) {}
      } else {
        if (bookToc) Object.keys(bookToc).forEach((s) => subjects.add(s));
        if (yillikToc) Object.keys(yillikToc).forEach((s) => subjects.add(s));
      }

      const sorted = Array.from(subjects).sort();
      subjSel.innerHTML =
        (curSource === 'saved' ? '<option value="">— barcha fanlar —</option>' : '<option value="">— fan tanlang —</option>') +
        sorted.map((s) => '<option value="' + esc(s) + '">' + esc(s) + '</option>').join('');
    }

    function onSubjChange() {
      const subject = subjSel.value;
      selected.clear();
      updateMultiBar();

      if (curSource === 'togarak') {
        groupSel.innerHTML = '<option value="">— guruh tanlang —</option>';
        if (!subject || !togarakToc || !togarakToc[subject]) return;
        const groups = togarakToc[subject];
        Object.keys(groups).forEach((key) => {
          const opt = document.createElement('option');
          opt.value = key;
          opt.textContent = togarakGroupLabel(groups[key]);
          groupSel.appendChild(opt);
        });
        if (groupSel.options.length > 1) {
          groupSel.selectedIndex = 1;
          renderMultiList();
        }
        return;
      }

      gradeSel.innerHTML = (curSource === 'saved' ? '<option value="">— barcha sinflar —</option>' : '<option value="">— sinf tanlang —</option>');
      listEl.innerHTML = '';

      if (!subject && curSource !== 'saved') {
        gradeSel.disabled = true;
        return;
      }

      const grades = new Set();
      if (curSource === 'book' && bookToc && bookToc[subject]) {
        Object.keys(bookToc[subject]).forEach((g) => grades.add(Number(g)));
      } else if (curSource === 'yillik' && yillikToc && yillikToc[subject]) {
        Object.keys(yillikToc[subject]).forEach((g) => grades.add(Number(g)));
      } else if (curSource === 'saved') {
        [5, 6, 7, 8, 9, 10, 11].forEach((g) => grades.add(g));
      } else {
        if (bookToc && bookToc[subject]) Object.keys(bookToc[subject]).forEach((g) => grades.add(Number(g)));
        if (yillikToc && yillikToc[subject]) Object.keys(yillikToc[subject]).forEach((g) => grades.add(Number(g)));
      }

      const sortedGrades = Array.from(grades).sort((a, b) => a - b);
      gradeSel.disabled = false;
      sortedGrades.forEach((g) => {
        const opt = document.createElement('option');
        opt.value = String(g);
        opt.textContent = g + '-sinf';
        gradeSel.appendChild(opt);
      });

      if (curSource === 'saved') {
        renderMultiList();
      } else if (sortedGrades.length) {
        gradeSel.value = String(sortedGrades[0]);
        renderMultiList();
      }
    }

    async function switchMultiSource(src) {
      curSource = src;
      selected.clear();
      updateMultiBar();
      listEl.innerHTML = '';
      if (status) status.textContent = '';

      if (sourceTabs) {
        $$('button', sourceTabs).forEach((b) => b.classList.toggle('is-on', b.dataset.msource === src));
      }

      if (src === 'custom') {
        if (filtersForm) filtersForm.hidden = true;
        if (customWrap) customWrap.hidden = false;
        if (customText) {
          customText.focus();
          parseCustomText();
        }
        return;
      }

      if (filtersForm) filtersForm.hidden = false;
      if (customWrap) customWrap.hidden = true;

      if (src === 'togarak') {
        if (subjField) subjField.hidden = false;
        if (gradeField) gradeField.hidden = true;
        if (groupField) groupField.hidden = false;
        if (savedSourceField) savedSourceField.hidden = true;
      } else if (src === 'saved') {
        if (subjField) subjField.hidden = false;
        if (gradeField) gradeField.hidden = false;
        gradeSel.disabled = false;
        if (groupField) groupField.hidden = true;
        if (savedSourceField) savedSourceField.hidden = false;
      } else {
        if (subjField) subjField.hidden = false;
        if (gradeField) gradeField.hidden = false;
        if (groupField) groupField.hidden = true;
        if (savedSourceField) savedSourceField.hidden = true;
      }

      await populateSubjects();
      onSubjChange();
    }

    function parseCustomText() {
      if (!customText) return;
      const lines = customText.value
        .split('\n')
        .map((s) => s.replace(/^[0-9]+[.\-\)]\s*/, '').trim())
        .filter((s) => s.length >= 3);
      updateMultiBar(lines.length);
    }

    async function renderMultiList() {
      const subject = subjSel.value;
      const grade = gradeSel.value;
      selected.clear();
      updateMultiBar();

      if (curSource === 'custom') return;

      if (curSource === 'saved') {
        listEl.innerHTML = '<p class="hint">Saqlangan testlar yuklanmoqda...</p>';
        try {
          const token = state.session ? state.session.token : '';
          const params = [];
          if (subject) params.push('subject=' + encodeURIComponent(subject));
          if (grade) params.push('grade=' + encodeURIComponent(grade));
          if (token) params.push('token=' + encodeURIComponent(token));
          const r = await fetch('/api/quizzes/list' + (params.length ? '?' + params.join('&') : ''));
          const d = await r.json();
          let quizzes = d.ok && Array.isArray(d.quizzes) ? d.quizzes : [];
          const srcFilter = savedSourceSel ? savedSourceSel.value : '';
          if (srcFilter) {
            quizzes = quizzes.filter((q) => q.source === srcFilter);
          }
          if (!quizzes.length) {
            listEl.innerHTML = '<p class="hint">Saqlangan testlar topilmadi. Boshqa fan/manba tanlang yoki "Darslik" / "Yillik reja" / "Mavzular" bo‘limidan foydalaning.</p>';
            return;
          }
          listEl.innerHTML = quizzes.map((q, idx) => {
            const key = 's:' + (q.slug || idx);
            const parts = [];
            if (q.grade) parts.push(q.grade + '-sinf');
            if (q.subject) parts.push(esc(q.subject));
            if (q.source) parts.push(esc(q.source));
            return (
              '<label class="multi-topic-item">' +
                '<input type="checkbox" class="multi-chk" data-key="' + esc(key) + '" data-title="' + esc(q.title || q.topic || 'Test') + '" data-source="saved" data-slug="' + esc(q.slug) + '" />' +
                '<span class="multi-topic-name"><b>' + esc(q.title || q.topic || 'Test') + '</b>' + (parts.length ? ' <span class="hint">(' + parts.join(' · ') + ')</span>' : '') + '</span>' +
                '<span class="badge-saved">⚡ Saqlangan</span>' +
              '</label>'
            );
          }).join('');
        } catch (e) {
          listEl.innerHTML = '<p class="hint">Saqlangan testlarni yuklab bo‘lmadi.</p>';
        }
        return;
      }

      if (curSource === 'togarak') {
        const groupKey = groupSel.value;
        if (!subject || !groupKey || !togarakToc || !togarakToc[subject] || !togarakToc[subject][groupKey]) {
          listEl.innerHTML = '<p class="hint">Fan va to‘garak guruhini tanlang.</p>';
          return;
        }
        listEl.innerHTML = '<p class="hint">To‘garak mashg‘ulotlari yuklanmoqda...</p>';
        const group = togarakToc[subject][groupKey];
        const cached = await resolveTogarakRanges(subject, groupKey, group);
        const { list, ranges, files } = cached;
        const html = [];
        let lastSi = -1;
        list.forEach((item, i) => {
          if (item.si !== lastSi) {
            html.push('<div class="topic-group-title">' + esc(item.section.title || ('Bo‘lim ' + (item.si + 1))) + '</div>');
            lastSi = item.si;
          }
          const lesson = item.lesson;
          const range = ranges[i];
          const file = files[i];
          const label = lesson.n + '-mashg‘ulot: ' + lesson.topic;
          const key = 'tg:' + item.si + ':' + item.li;
          const testSlug = range && file ? savedSlugFor('fixed', file, range.from, range.to) : savedSlugForTopic('fixed', subject, lesson.topic);
          const indivSlug = range && file ? savedSlugFor('individual', file, range.from, range.to) : savedSlugForTopic('individual', subject, lesson.topic);
          const slug = indivSlug || testSlug || null;
          html.push(
            '<label class="multi-topic-item">' +
              '<input type="checkbox" class="multi-chk" data-key="' + esc(key) + '" data-title="' + esc(lesson.topic) + '" data-source="togarak" data-slug="' + esc(slug || '') + '" data-file="' + esc(file || '') + '" />' +
              '<span class="multi-topic-name">' + esc(label) + '</span>' +
              (slug ? '<span class="badge-saved">⚡ Saqlangan test bor</span>' : '') +
            '</label>'
          );
        });
        listEl.innerHTML = html.join('') || '<p class="hint">Mashg‘ulotlar topilmadi.</p>';
        return;
      }

      if (!subject || !grade) {
        listEl.innerHTML = '<p class="hint">Fan va sinfni tanlang.</p>';
        return;
      }

      listEl.innerHTML = '<p class="hint">Mavzular yuklanmoqda...</p>';
      await loadSavedMap(subject, grade);

      if (curSource === 'book') {
        const books = bookToc && bookToc[subject] && bookToc[subject][grade] ? bookToc[subject][grade] : [];
        if (!books.length) {
          listEl.innerHTML = '<p class="hint">Bu sinf uchun darslik topilmadi.</p>';
          return;
        }
        const html = [];
        books.forEach((book, bi) => {
          (book.chapters || []).forEach((ch, ci) => {
            const subs = bookSubtopics(ch);
            if (!subs.length) return;
            html.push('<div class="multi-chap-group" data-chap-idx="' + bi + '-' + ci + '">');
            html.push(
              '<div class="multi-chap-head">' +
                '<span><b>' + (ci + 1) + '-bob:</b> ' + esc(ch.title) + '</span>' +
                '<button type="button" class="btn btn-quiet btn-xs multi-chap-toggle" data-target="c-' + bi + '-' + ci + '">Bobni tanlash</button>' +
              '</div>'
            );
            subs.forEach((t, ti) => {
              const key = 'b:' + bi + ':' + ci + ':' + ti;
              const nextTopic = subs[ti + 1];
              const from = t.page;
              const to = nextTopic ? nextTopic.page : ch.page && book.chapters[ci + 1] ? book.chapters[ci + 1].page : null;
              const testSlug = book.file ? savedSlugFor('fixed', book.file, from, to) : null;
              const indivSlug = book.file ? savedSlugFor('individual', book.file, from, to) : null;
              const slug = indivSlug || testSlug || null;
              const pageTxt = t.page ? t.page + '-bet' : '';
              html.push(
                '<label class="multi-topic-item" data-group="c-' + bi + '-' + ci + '">' +
                  '<input type="checkbox" class="multi-chk" data-key="' + esc(key) + '" data-title="' + esc(t.title) + '" data-source="book" data-slug="' + esc(slug || '') + '" data-file="' + esc(book.file || '') + '" data-from="' + (from || '') + '" data-to="' + (to || '') + '" />' +
                  '<span class="multi-topic-name">' + esc(t.title) + '</span>' +
                  (slug ? '<span class="badge-saved">⚡ Saqlangan test bor</span>' : '') +
                  (pageTxt ? '<span class="topic-row-page">' + esc(pageTxt) + '</span>' : '') +
                '</label>'
              );
            });
            html.push('</div>');
          });
        });
        listEl.innerHTML = html.join('') || '<p class="hint">Mavzular topilmadi.</p>';
      } else if (curSource === 'yillik') {
        const entry = yillikToc && yillikToc[subject] && yillikToc[subject][grade];
        if (!entry) {
          listEl.innerHTML = '<p class="hint">Bu sinf uchun yillik reja topilmadi.</p>';
          return;
        }
        const file = bookFileFor(subject, grade, entry.book);
        const { list, ranges } = await resolveYillikRanges(subject, grade, entry, file);
        const html = [];
        let lastSi = -1;
        list.forEach((item, i) => {
          if (item.si !== lastSi) {
            html.push('<div class="topic-group-title">' + esc(item.section.section) + '</div>');
            lastSi = item.si;
          }
          const lesson = item.lesson;
          if (lesson.assessment) return;
          const range = ranges[i];
          const label = lesson.n + '-dars: ' + lesson.topic;
          const key = 'y:' + item.si + ':' + item.li;
          const testSlug = range && file ? savedSlugFor('fixed', file, range.from, range.to) : savedSlugForTopic('fixed', subject, lesson.topic);
          const indivSlug = range && file ? savedSlugFor('individual', file, range.from, range.to) : savedSlugForTopic('individual', subject, lesson.topic);
          const slug = indivSlug || testSlug || null;
          const pageTxt = range ? (range.from + '–' + (range.to - 1) + '-bet') : '';
          html.push(
            '<label class="multi-topic-item">' +
              '<input type="checkbox" class="multi-chk" data-key="' + esc(key) + '" data-title="' + esc(lesson.topic) + '" data-source="yillik" data-slug="' + esc(slug || '') + '" data-file="' + esc(file || '') + '" data-from="' + (range ? range.from : '') + '" data-to="' + (range ? range.to : '') + '" />' +
              '<span class="multi-topic-name">' + esc(label) + '</span>' +
              (slug ? '<span class="badge-saved">⚡ Saqlangan test bor</span>' : '') +
              (pageTxt ? '<span class="topic-row-page">' + esc(pageTxt) + '</span>' : '') +
            '</label>'
          );
        });
        listEl.innerHTML = html.join('') || '<p class="hint">Reja darslari topilmadi.</p>';
      }
    }

    listEl.addEventListener('change', (e) => {
      const chk = e.target.closest('.multi-chk');
      if (!chk) return;
      const key = chk.dataset.key;
      const row = chk.closest('.multi-topic-item');
      if (chk.checked) {
        selected.set(key, {
          key: key,
          title: chk.dataset.title,
          slug: chk.dataset.slug || null,
          source: chk.dataset.source,
          file: chk.dataset.file || null,
          from: chk.dataset.from ? parseInt(chk.dataset.from, 10) : null,
          to: chk.dataset.to ? parseInt(chk.dataset.to, 10) : null,
          subject: subjSel.value,
          grade: gradeSel.value
        });
        if (row) row.classList.add('is-selected');
      } else {
        selected.delete(key);
        if (row) row.classList.remove('is-selected');
      }
      updateMultiBar();
    });

    listEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.multi-chap-toggle');
      if (!btn) return;
      e.preventDefault();
      const targetGroup = btn.dataset.target;
      const items = $$('.multi-topic-item[data-group="' + targetGroup + '"] .multi-chk', listEl);
      if (!items.length) return;
      const allChecked = items.every((c) => c.checked);
      items.forEach((c) => {
        c.checked = !allChecked;
        const key = c.dataset.key;
        const row = c.closest('.multi-topic-item');
        if (c.checked) {
          selected.set(key, {
            key: key,
            title: c.dataset.title,
            slug: c.dataset.slug || null,
            source: c.dataset.source,
            file: c.dataset.file || null,
            from: c.dataset.from ? parseInt(c.dataset.from, 10) : null,
            to: c.dataset.to ? parseInt(c.dataset.to, 10) : null,
            subject: subjSel.value,
            grade: gradeSel.value
          });
          if (row) row.classList.add('is-selected');
        } else {
          selected.delete(key);
          if (row) row.classList.remove('is-selected');
        }
      });
      btn.textContent = allChecked ? 'Bobni tanlash' : 'Tanlovni bekor qilish';
      updateMultiBar();
    });

    if (customText) {
      customText.addEventListener('input', parseCustomText);
    }

    if (sourceTabs) {
      sourceTabs.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-msource]');
        if (!btn) return;
        switchMultiSource(btn.dataset.msource);
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        selected.clear();
        $$('.multi-chk', listEl).forEach((c) => (c.checked = false));
        $$('.multi-topic-item', listEl).forEach((r) => r.classList.remove('is-selected'));
        $$('.multi-chap-toggle', listEl).forEach((b) => (b.textContent = 'Bobni tanlash'));
        if (customText) customText.value = '';
        updateMultiBar();
      });
    }

    if (createBtn) {
      createBtn.addEventListener('click', async () => {
        let items = [];
        if (curSource === 'custom') {
          const lines = (customText ? customText.value : '')
            .split('\n')
            .map((s) => s.replace(/^[0-9]+[.\-\)]\s*/, '').trim())
            .filter((s) => s.length >= 3);
          if (lines.length < 2) return;
          items = lines.map((title) => ({
            title: title,
            subject: subjSel.value || '',
            grade: gradeSel.value || ''
          }));
        } else {
          if (selected.size < 2) return;
          items = Array.from(selected.values());
        }

        const origText = createBtn.textContent;
        createBtn.disabled = true;
        createBtn.textContent = 'Savollar yig‘ilmoqda...';
        if (status) status.textContent = items.length + ' ta mavzudan savollar yig‘ilmoqda, kuting...';

        try {
          const subjName = subjSel.value;
          const grName = gradeSel.value;
          const finalTitle =
            subjName + (grName ? ' (' + grName + '-sinf)' : '') + ': ' + items.length + ' ta mavzudan individual oraliq test';

          await assembleIndividualQuizFromItems(items, finalTitle);
        } catch (err) {
          console.error('[multi create err]', err);
          QZ.toast('Test yaratishda xatolik: ' + err.message, 'bad');
          if (status) status.textContent = 'Xatolik: ' + err.message;
        } finally {
          createBtn.disabled = false;
          createBtn.textContent = origText;
        }
      });
    }

    subjSel.addEventListener('change', onSubjChange);
    gradeSel.addEventListener('change', renderMultiList);
    if (groupSel) groupSel.addEventListener('change', renderMultiList);
    if (savedSourceSel) savedSourceSel.addEventListener('change', renderMultiList);

    openMultiTopic = async function() {
      await loadAllTocs();
      await populateSubjects();
      onSubjChange();
    };

    wrap.addEventListener('toggle', () => {
      if (wrap.open) openMultiTopic();
    });
  }

  QZ.editor = {
    init: init,
    render: render,
    seed: seed,
    icon: icon,
    addType: addType,
    loadSaved: loadSaved,
    resetView: resetView,
    openSavedBrowse: function(force) { if (openSavedBrowse) openSavedBrowse(force); },
    openMultiTopic: function() { if (openMultiTopic) openMultiTopic(); },
    getPreviousTopicSource: getPreviousTopicSource
  };
})();
