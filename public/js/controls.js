// Vezérlők (gomb, kapcsoló, tekerő, csúszka) – DOM + Pointer Events.
(function () {
  'use strict';

  function h(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  const SWEEP = 240; // tekerő teljes szöge (fok)
  function dialAngle(i, n) { return n <= 1 ? 0 : -SWEEP / 2 + (i * SWEEP) / (n - 1); }

  function baseCard(ctrl) {
    const card = h('div', 'card card-' + ctrl.type);
    card.dataset.controlId = ctrl.id;
    card.dataset.type = ctrl.type;
    let hsh = 0; for (const ch of ctrl.id) hsh = (hsh * 31 + ch.charCodeAt(0)) >>> 0;
    card.classList.add('v' + (hsh % 4));
    const tape = h('div', 'tape');
    const tt = h('span', 'tape-text', ctrl.label);
    tape.appendChild(tt);
    card.appendChild(tape);
    const body = h('div', 'body');
    card.appendChild(body);
    const lock = h('div', 'lock', '🔒');
    card.appendChild(lock);
    return { card, body, tape: tt };
  }

  function makeButton(ctrl, commit) {
    const { card, body, tape } = baseCard(ctrl);
    const btn = h('button', 'push');
    btn.type = 'button';
    btn.setAttribute('aria-label', ctrl.label);
    btn.appendChild(h('span', 'push-cap'));
    body.appendChild(btn);
    btn.addEventListener('pointerdown', () => btn.classList.add('down'));
    const up = () => btn.classList.remove('down');
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointerleave', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('click', (e) => { e.preventDefault(); commit(null); });
    return { el: card, tape, setState() {}, isBusy: () => false };
  }

  function makeToggle(ctrl, commit) {
    const { card, body, tape } = baseCard(ctrl);
    let state = !!ctrl.state;
    const wrap = h('button', 'toggle');
    wrap.type = 'button';
    wrap.setAttribute('aria-label', ctrl.label);
    const labels = h('div', 'tg-labels');
    labels.appendChild(h('span', 'tg-on', ctrl.onLabel || 'BE'));
    labels.appendChild(h('span', 'tg-off', ctrl.offLabel || 'KI'));
    const sw = h('div', 'switch');
    sw.appendChild(h('div', 'lever'));
    const lamp = h('div', 'lamp');
    wrap.appendChild(lamp);
    wrap.appendChild(sw);
    wrap.appendChild(labels);
    body.appendChild(wrap);
    function render() { card.dataset.value = state ? '1' : '0'; card.classList.toggle('on', state); }
    wrap.addEventListener('click', (e) => { e.preventDefault(); commit(!state); });
    render();
    return { el: card, tape, setState(v) { state = !!v; render(); }, getState: () => state, isBusy: () => false };
  }

  function valueList(values, reverse) {
    const ol = h('ol', 'vals' + (reverse ? ' rev' : ''));
    values.forEach((v, i) => {
      const li = h('li');
      li.dataset.i = i;
      li.appendChild(h('b', 'num', String(i + 1)));
      li.appendChild(h('span', 'vtxt', v));
      ol.appendChild(li);
    });
    return ol;
  }

  function makeDial(ctrl, commit) {
    const { card, body, tape } = baseCard(ctrl);
    const n = ctrl.values.length;
    let state = ctrl.state | 0;
    let preview = null; let drag = null;
    const wrap = h('div', 'dial');
    const zone = h('div', 'knob-zone');
    const face = h('div', 'dial-face');
    for (let i = 0; i < n; i++) {
      const t = h('span', 'tick', String(i + 1));
      t.dataset.i = i;
      t.style.setProperty('--a', dialAngle(i, n) + 'deg');
      face.appendChild(t);
    }
    const knob = h('div', 'knob');
    knob.appendChild(h('i', 'pointer'));
    zone.appendChild(face);
    zone.appendChild(knob);
    const list = valueList(ctrl.values, false);
    wrap.appendChild(zone);
    wrap.appendChild(list);
    body.appendChild(wrap);

    function render() {
      const idx = preview != null ? preview : state;
      knob.style.transform = `rotate(${dialAngle(idx, n)}deg)`;
      card.dataset.value = String(state);
      list.querySelectorAll('li').forEach((li) => li.classList.toggle('cur', +li.dataset.i === idx));
      face.querySelectorAll('.tick').forEach((t) => t.classList.toggle('cur', +t.dataset.i === idx));
    }
    function idxFromPoint(x, y) {
      const r = zone.getBoundingClientRect();
      const cx = r.left + r.width / 2; const cy = r.top + r.height / 2;
      const a = (Math.atan2(x - cx, cy - y) * 180) / Math.PI; // 0 = fel, + = jobbra
      let best = 0; let bd = Infinity;
      for (let i = 0; i < n; i++) { const d = Math.abs(dialAngle(i, n) - a); if (d < bd) { bd = d; best = i; } }
      return best;
    }
    zone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { zone.setPointerCapture(e.pointerId); } catch (_) {}
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
      card.classList.add('active');
    });
    zone.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 10) drag.moved = true;
      if (drag.moved) {
        const i = idxFromPoint(e.clientX, e.clientY);
        if (i !== (preview != null ? preview : state)) { preview = i; render(); if (window.NerSound) NerSound.click(); }
      }
    });
    const end = (e, cancel) => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag; drag = null;
      card.classList.remove('active');
      let target = null;
      if (!cancel) target = d.moved ? (preview != null ? preview : state) : (state + 1) % n;
      preview = null;
      render();
      if (target != null && target !== state) commit(target);
    };
    zone.addEventListener('pointerup', (e) => end(e, false));
    zone.addEventListener('pointercancel', (e) => end(e, true));
    render();
    return { el: card, tape, setState(v) { state = v | 0; render(); }, getState: () => state, isBusy: () => !!drag };
  }

  function makeSlider(ctrl, commit) {
    const { card, body, tape } = baseCard(ctrl);
    const n = ctrl.values.length;
    let state = ctrl.state | 0;
    let preview = null; let drag = null;
    const wrap = h('div', 'slider');
    const zone = h('div', 'track-zone');
    zone.appendChild(h('div', 'track'));
    for (let i = 0; i < n; i++) {
      const s = h('span', 'stop');
      s.style.top = (((n - 1 - i) + 0.5) / n) * 100 + '%';
      zone.appendChild(s);
    }
    const thumb = h('div', 'thumb');
    zone.appendChild(thumb);
    const list = valueList(ctrl.values, true);
    wrap.appendChild(zone);
    wrap.appendChild(list);
    body.appendChild(wrap);

    function render() {
      const idx = preview != null ? preview : state;
      thumb.style.top = (((n - 1 - idx) + 0.5) / n) * 100 + '%';
      card.dataset.value = String(state);
      list.querySelectorAll('li').forEach((li) => li.classList.toggle('cur', +li.dataset.i === idx));
    }
    function idxFromY(y) {
      const r = wrap.getBoundingClientRect();
      const rel = Math.min(0.999, Math.max(0, (y - r.top) / r.height));
      return n - 1 - Math.floor(rel * n);
    }
    wrap.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { wrap.setPointerCapture(e.pointerId); } catch (_) {}
      drag = { id: e.pointerId };
      card.classList.add('active');
      const i = idxFromY(e.clientY);
      if (i !== state) { preview = i; render(); }
    });
    wrap.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const i = idxFromY(e.clientY);
      if (i !== (preview != null ? preview : state)) { preview = i; render(); if (window.NerSound) NerSound.click(); }
    });
    const end = (e, cancel) => {
      if (!drag || e.pointerId !== drag.id) return;
      drag = null;
      card.classList.remove('active');
      const target = cancel ? null : preview;
      preview = null;
      render();
      if (target != null && target !== state) commit(target);
    };
    wrap.addEventListener('pointerup', (e) => end(e, false));
    wrap.addEventListener('pointercancel', (e) => end(e, true));
    render();
    return { el: card, tape, setState(v) { state = v | 0; render(); }, getState: () => state, isBusy: () => !!drag };
  }

  const makers = { button: makeButton, toggle: makeToggle, dial: makeDial, slider: makeSlider };
  function create(ctrl, commit) {
    const m = makers[ctrl.type];
    if (!m) return null;
    const c = m(ctrl, commit);
    c.id = ctrl.id; c.type = ctrl.type;
    return c;
  }
  window.NerControls = { create, dialAngle };
})();
