// Vezérlők (gomb, kapcsoló, tekerő, csúszka, választó, tartás, húzás, koppintásszám, ráhúzás,
// aláírás, tekerés, számbillentyűzet) – DOM + Pointer Events (érintés és egér is).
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

  // ===================== Új, pillanatnyi vezérlők =====================
  const sfx = (k) => { if (window.NerSound && NerSound[k]) NerSound[k](); };
  const svgNS = 'http://www.w3.org/2000/svg';
  function s(tag, attrs) { const e = document.createElementNS(svgNS, tag); for (const k in attrs || {}) e.setAttribute(k, attrs[k]); return e; }
  /** Egysoros szöveg kicsinyítése, amíg kifér (szót nem tördelünk). */
  function fitLine(el, max, min) {
    if (!el || !el.isConnected) return;
    let size = max;
    el.style.fontSize = size + 'px';
    if (!el.clientWidth) return;
    while (size > min && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)) { size -= 0.5; el.style.fontSize = size + 'px'; }
  }
  /** Egy csoport közös betűmérete: a legkisebb, amire mindegyik kifér. */
  function fitGroup(els, max, min) {
    let size = max;
    for (const el of els) { fitLine(el, size, min); const f = parseFloat(el.style.fontSize) || max; if (f < size) size = f; }
    for (const el of els) el.style.fontSize = size + 'px';
  }
  function capture(el, e) { try { el.setPointerCapture(e.pointerId); } catch (_) {} }
  function bump(el, cls, ms) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); setTimeout(() => el.classList.remove(cls), ms || 400); }

  /**
   * Megyetérkép: a kért 5 megye élénk színű és feliratos, a többi halvány. Egy megye telefonon
   * csak kb. 20 px, ezért minden koppintás a legközelebbi kiemelt megyének számít – a halvány
   * megyék annak a színárnyalatát kapják, amelyikhez tartoznak.
   */
  function makeChoiceMap(ctrl, commit, card, body) {
    const H = window.NerHungary;
    const targets = H.resolve(ctrl.values);
    const svg = s('svg', { viewBox: `0 0 ${H.width} ${H.height}`, class: 'hu-map', preserveAspectRatio: 'xMidYMid meet', role: 'group', 'aria-label': ctrl.label });
    svg.appendChild(s('polygon', { points: H.outlinePoints, class: 'hu-shadow', transform: 'translate(0.8 1.4)' }));
    const regs = [];
    for (const c of H.shapes) {
      const t = targets.indexOf(c);
      const i = t >= 0 ? t : H.nearest(targets, c.c.x, c.c.y);
      const p = s('polygon', { points: c.points, class: `hu-reg r${i} ` + (t >= 0 ? 'target' : 'pale'), 'data-i': i, 'data-county': c.id });
      if (t >= 0) regs[t] = p;
      svg.appendChild(p);
    }
    svg.appendChild(s('polyline', { points: H.danube, class: 'hu-river' }));
    svg.appendChild(s('polyline', { points: H.tisza, class: 'hu-river' }));
    svg.appendChild(s('polygon', { points: H.balaton, class: 'hu-lake' }));
    svg.appendChild(s('polygon', { points: H.budapest, class: 'hu-bp' }));
    svg.appendChild(s('polygon', { points: H.outlinePoints, class: 'hu-border' }));
    // Feliratok a megye közepén; a hosszúak kisebbek, a kilógók beljebb, az egymásra lógók lejjebb kerülnek.
    const labs = ctrl.values.map((v, i) => {
      const size = Math.min(7.4, 66 / v.length);
      const half = v.length * size * 0.33; // becsült fél szélesség
      return { v, i, size, half, x: Math.max(half, Math.min(H.width - half, targets[i].c.x)), y: targets[i].c.y };
    }).sort((a, b) => a.y - b.y);
    labs.forEach((l, k) => {
      for (const o of labs.slice(0, k)) if (Math.abs(o.x - l.x) < o.half + l.half && l.y - o.y < (o.size + l.size) / 2 + 1) l.y = o.y + (o.size + l.size) / 2 + 1;
    });
    labs.sort((a, b) => a.i - b.i).forEach((l) => {
      const t = s('text', { x: l.x, y: l.y, class: 'hu-lab', 'data-i': l.i, 'font-size': l.size, 'text-anchor': 'middle', 'dominant-baseline': 'middle' });
      t.textContent = l.v;
      svg.appendChild(t);
    });
    body.appendChild(svg);
    svg.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const reg = e.target.closest && e.target.closest('.hu-lab, .hu-reg'); // a felirat is a saját megyéjének számít
      let i;
      if (reg) i = Number(reg.getAttribute('data-i'));
      else { // a határon kívül vagy folyóra koppintott: a legközelebbi kiemelt megye
        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
        i = H.nearest(targets, p.x, p.y);
      }
      bump(regs[i], 'hit', 450);
      commit(i);
    });
  }

  function makeChoice(ctrl, commit) {
    const { card, body, tape } = baseCard(ctrl);
    if (ctrl.layout === 'map') {
      makeChoiceMap(ctrl, commit, card, body);
      return { el: card, tape, setState() {}, isBusy: () => false };
    }
    const wrap = h('div', 'choice');
    wrap.dataset.n = String(ctrl.values.length);
    const texts = [];
    ctrl.values.forEach((v, i) => {
      const b = h('button', 'opt');
      b.type = 'button';
      b.dataset.i = i;
      if (ctrl.icons && ctrl.icons[i]) b.appendChild(h('span', 'opt-ico', ctrl.icons[i]));
      const t = h('span', 'opt-txt', v);
      texts.push(t);
      b.appendChild(t);
      b.addEventListener('pointerdown', () => b.classList.add('down'));
      const up = () => b.classList.remove('down');
      b.addEventListener('pointerup', up); b.addEventListener('pointerleave', up); b.addEventListener('pointercancel', up);
      b.addEventListener('click', (e) => { e.preventDefault(); bump(b, 'hit', 450); commit(i); });
      wrap.appendChild(b);
    });
    body.appendChild(wrap);
    return { el: card, tape, setState() {}, isBusy: () => false,
      fit() {
        // ha egy sorban csak olvashatatlanul kicsin férne ki, két sorba törjük (az ikon helyén)
        wrap.classList.remove('two-line');
        fitGroup(texts, 16, 9);
        if (texts.some((t) => t.scrollWidth > t.clientWidth)) { wrap.classList.add('two-line'); fitGroup(texts, 14, 8); }
      } };
  }

  function makeHold(ctrl, commit) {
    const { card, body, tape } = baseCard(ctrl);
    const ms = ctrl.ms || 1800;
    const btn = h('button', 'hold-btn');
    btn.type = 'button';
    btn.setAttribute('aria-label', ctrl.label);
    const ring = s('svg', { viewBox: '0 0 100 100', class: 'ring' });
    ring.appendChild(s('circle', { cx: 50, cy: 50, r: 45, class: 'ring-bg' }));
    const fg = s('circle', { cx: 50, cy: 50, r: 45, class: 'ring-fg', pathLength: 100, 'stroke-dasharray': 100, 'stroke-dashoffset': 100 });
    ring.appendChild(fg);
    btn.appendChild(ring);
    btn.appendChild(h('span', 'hold-ico', ctrl.icon || '✋'));
    const txt = h('span', 'hold-txt', 'TARTSD');
    btn.appendChild(txt);
    body.appendChild(btn);
    let t0 = 0; let pid = null; let raf = 0; let done = false;
    function set(p) { fg.setAttribute('stroke-dashoffset', String(100 - 100 * Math.min(1, p))); card.style.setProperty('--hold', Math.min(1, p).toFixed(3)); }
    function loop() {
      if (pid == null) return;
      const p = (performance.now() - t0) / ms;
      set(p);
      if (p >= 1 && !done) {
        done = true;
        card.classList.remove('holding'); card.classList.add('held');
        txt.textContent = 'KÉSZ!';
        commit(null);
        setTimeout(() => { card.classList.remove('held'); txt.textContent = 'TARTSD'; if (pid == null) set(0); }, 600);
        return;
      }
      raf = requestAnimationFrame(loop);
    }
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (pid != null) return;
      capture(btn, e);
      pid = e.pointerId; t0 = performance.now(); done = false;
      card.classList.add('holding');
      sfx('click');
      raf = requestAnimationFrame(loop);
    });
    const end = (e) => {
      if (e.pointerId !== pid) return;
      pid = null; cancelAnimationFrame(raf);
      card.classList.remove('holding');
      if (!done) { set(0); bump(card, 'reset', 300); }
      else setTimeout(() => set(0), 600);
    };
    btn.addEventListener('pointerup', end);
    btn.addEventListener('pointercancel', end);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    return { el: card, tape, setState() {}, isBusy: () => pid != null };
  }

  const ARROWS = { up: '▲', down: '▼', left: '◀', right: '▶' };
  function makeSwipe(ctrl, commit) {
    const { card, body, tape } = baseCard(ctrl);
    const pad = h('div', 'swipe-pad');
    const dirs = ctrl.dirs || ['right'];
    pad.dataset.dirs = dirs.join(' ');
    pad.setAttribute('aria-label', ctrl.label);
    const vert = dirs.some((d) => d === 'up' || d === 'down');
    const horiz = dirs.some((d) => d === 'left' || d === 'right');
    if (vert) pad.appendChild(h('div', 'sw-track sw-v'));
    if (horiz) pad.appendChild(h('div', 'sw-track sw-h'));
    const labs = [];
    dirs.forEach((d, i) => {
      const a = h('span', 'sw-arrow sw-' + d, ARROWS[d]);
      pad.appendChild(a);
      if (ctrl.values) { const l = h('span', 'sw-lab sw-lab-' + d, ctrl.values[i]); labs.push(l); pad.appendChild(l); }
    });
    if (!ctrl.values) pad.classList.add('single');
    const token = h('div', 'sw-token', ctrl.icon || '👉');
    pad.appendChild(token);
    body.appendChild(pad);
    let drag = null;
    function place(dx, dy) { token.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`; }
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (drag) return;
      capture(pad, e);
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      token.classList.remove('fly', 'back');
      card.classList.add('active');
    });
    pad.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const r = pad.getBoundingClientRect();
      const dx = Math.max(-r.width / 2, Math.min(r.width / 2, e.clientX - drag.x));
      const dy = Math.max(-r.height / 2, Math.min(r.height / 2, e.clientY - drag.y));
      place(dx, dy);
    });
    const end = (e, cancel) => {
      if (!drag || e.pointerId !== drag.id) return;
      const d0 = drag; drag = null;
      card.classList.remove('active');
      const r = pad.getBoundingClientRect();
      const dx = e.clientX - d0.x; const dy = e.clientY - d0.y;
      const horizMove = Math.abs(dx) >= Math.abs(dy);
      const dist = horizMove ? Math.abs(dx) : Math.abs(dy);
      const need = Math.max(24, 0.28 * (horizMove ? r.width : r.height));
      const dir = horizMove ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
      const idx = dirs.indexOf(dir);
      if (!cancel && dist >= need && idx >= 0) {
        const fx = { left: [-r.width, 0], right: [r.width, 0], up: [0, -r.height], down: [0, r.height] }[dir];
        token.classList.add('fly');
        place(fx[0], fx[1]);
        sfx('whoosh');
        commit(ctrl.values ? idx : 0);
        setTimeout(() => { token.classList.remove('fly'); token.classList.add('back'); place(0, 0); }, 320);
      } else {
        if (!cancel && dist >= need) { bump(card, 'miss', 600); }
        token.classList.add('back');
        place(0, 0);
      }
    };
    pad.addEventListener('pointerup', (e) => end(e, false));
    pad.addEventListener('pointercancel', (e) => end(e, true));
    return { el: card, tape, setState() {}, isBusy: () => !!drag, fit() { fitGroup(labs, 13, 8); } };
  }

  /** Számláló, ami tétlenség után beküldi az értékét (koppintásszám, tekerés). */
  function idleSubmitter(ms, onSubmit) {
    let t = 0;
    return { flush() { if (!t) return; clearTimeout(t); t = 0; onSubmit(); }, kick() { clearTimeout(t); t = setTimeout(() => { t = 0; onSubmit(); }, ms); }, cancel() { clearTimeout(t); t = 0; }, get pending() { return !!t; } };
  }

  const TAP_IDLE_MS = 2000; // rövidebb szünet (pl. visszakérdezés) még nem zárja le a számolást
  function makeTapcount(ctrl, commit) {
    const { card, body, tape } = baseCard(ctrl);
    const wrap = h('div', 'tapc');
    const btn = h('button', 'tap-btn');
    btn.type = 'button';
    btn.setAttribute('aria-label', ctrl.label);
    btn.appendChild(h('span', 'tap-ico', ctrl.icon || '👆'));
    // a számláló egyben „Kész” gomb: azonnal beküldi; különben 2 mp szünet után magától megy el
    const cnt = h('button', 'tap-count');
    cnt.type = 'button';
    cnt.setAttribute('aria-label', 'Kész');
    const num = h('b', null, '0');
    cnt.appendChild(num);
    const done = h('small', null, 'KÉSZ');
    cnt.appendChild(done);
    cnt.appendChild(h('i', 'tap-idle'));
    wrap.appendChild(btn); wrap.appendChild(cnt);
    body.appendChild(wrap);
    let n = 0; let sentT = 0;
    const sub = idleSubmitter(TAP_IDLE_MS, () => {
      const v = n; n = 0;
      cnt.classList.remove('armed');
      if (v > 0) { cnt.classList.add('sent'); commit(v); sentT = setTimeout(() => { cnt.classList.remove('sent'); if (!n) num.textContent = '0'; }, 450); }
    });
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      clearTimeout(sentT); cnt.classList.remove('sent'); // új számolás azonnal indulhat
      n++;
      num.textContent = String(n);
      bump(btn, 'stamp', 160);
      bump(cnt, 'pop', 200);
      sfx('click');
      const fly = h('span', 'tap-fly', ctrl.icon || '👆');
      wrap.appendChild(fly);
      setTimeout(() => fly.remove(), 600);
      cnt.classList.remove('armed'); void cnt.offsetWidth; cnt.classList.add('armed'); // a visszaszámláló csík újraindul
      sub.kick();
    });
    cnt.addEventListener('pointerdown', (e) => { e.preventDefault(); sub.flush(); });
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    return { el: card, tape, setState() {}, isBusy: () => sub.pending };
  }

  function makeDrag(ctrl, commit) {
    const { card, body, tape } = baseCard(ctrl);
    const wrap = h('div', 'dragc');
    const home = h('div', 'drag-home');
    const item = h('div', 'drag-item', ctrl.icon || '💰');
    home.appendChild(item);
    home.appendChild(h('span', 'drag-hint', 'húzd ➜'));
    const targets = h('div', 'drag-targets');
    const labels = [];
    const drops = ctrl.values.map((v, i) => {
      const d = h('div', 'drop');
      d.dataset.i = i;
      if (ctrl.icons && ctrl.icons[i]) d.appendChild(h('span', 'drop-ico', ctrl.icons[i]));
      const l = h('span', 'drop-txt', v);
      labels.push(l);
      d.appendChild(l);
      targets.appendChild(d);
      return d;
    });
    wrap.appendChild(home); wrap.appendChild(targets);
    body.appendChild(wrap);
    let drag = null;
    function over(x, y) {
      for (let i = 0; i < drops.length; i++) {
        const r = drops[i].getBoundingClientRect();
        if (x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 6 && y <= r.bottom + 4) return i;
      }
      return -1;
    }
    home.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (drag) return;
      capture(home, e);
      item.classList.remove('back', 'drop-in');
      item.style.transform = '';
      const r = item.getBoundingClientRect();
      drag = { id: e.pointerId, ox: r.left + r.width / 2, oy: r.top + r.height / 2, hit: -1 };
      item.classList.add('dragging');
      card.classList.add('active');
      move(e);
    });
    function move(e) {
      if (!drag || e.pointerId !== drag.id) return;
      item.style.transform = `translate(${e.clientX - drag.ox}px, ${e.clientY - drag.oy}px) scale(1.1)`;
      const hit = over(e.clientX, e.clientY);
      if (hit !== drag.hit) { drag.hit = hit; drops.forEach((d, i) => d.classList.toggle('hover', i === hit)); if (hit >= 0) sfx('click'); }
    }
    home.addEventListener('pointermove', move);
    const end = (e, cancel) => {
      if (!drag || e.pointerId !== drag.id) return;
      const hit = cancel ? -1 : over(e.clientX, e.clientY);
      drag = null;
      card.classList.remove('active');
      item.classList.remove('dragging');
      drops.forEach((d) => d.classList.remove('hover'));
      if (hit >= 0) {
        item.classList.add('drop-in');
        bump(drops[hit], 'hit', 500);
        commit(hit);
        setTimeout(() => { if (drag) return; item.classList.remove('drop-in'); item.classList.add('back'); item.style.transform = ''; }, 260);
      } else { item.classList.add('back'); item.style.transform = ''; }
    };
    home.addEventListener('pointerup', (e) => end(e, false));
    home.addEventListener('pointercancel', (e) => end(e, true));
    const overflowing = () => labels.some((l) => l.scrollWidth > l.clientWidth);
    return {
      el: card, tape, setState() {}, isBusy: () => !!drag,
      fit() {
        // ha az ikonokkal nem fér ki a felirat, az ikonok eltűnnek
        wrap.classList.remove('noico');
        fitGroup(labels, 15, 9);
        if (overflowing()) { wrap.classList.add('noico'); fitGroup(labels, 15, 8); }
      },
    };
  }

  function makeSign(ctrl, commit) {
    const { card, body, tape } = baseCard(ctrl);
    const pad = h('div', 'sign-pad');
    pad.setAttribute('aria-label', ctrl.label);
    const hint = h('span', 'sign-hint', ctrl.hint || 'Aláírás');
    pad.appendChild(hint);
    pad.appendChild(h('span', 'sign-x', '✗'));
    pad.appendChild(h('div', 'sign-line'));
    const cv = h('canvas');
    pad.appendChild(cv);
    const meter = h('div', 'sign-meter'); const mi = h('i'); meter.appendChild(mi); pad.appendChild(meter);
    const stamp = h('div', 'sign-stamp', 'ALÁÍRVA');
    pad.appendChild(stamp);
    body.appendChild(pad);
    // done: kész az aláírás; a vonás hátralévő részét (felengedésig) figyelmen kívül hagyjuk
    let ctx = null; let len = 0; let minX = Infinity; let maxX = -Infinity; let last = null; let pid = null; let done = false; let resetT = 0;
    const fade = idleSubmitter(1400, () => reset());
    function size() {
      const r = pad.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      cv.width = Math.max(1, Math.round(r.width * dpr)); cv.height = Math.max(1, Math.round(r.height * dpr));
      ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#1b3fa0'; ctx.lineWidth = 3;
    }
    function reset() {
      len = 0; minX = Infinity; maxX = -Infinity; done = false;
      if (ctx) ctx.clearRect(0, 0, cv.width, cv.height);
      mi.style.width = '0%';
      pad.classList.remove('signed');
    }
    function progress() {
      const r = pad.getBoundingClientRect();
      const p = Math.min(len / (1.8 * r.width), (maxX - minX) / (0.45 * r.width), 1);
      return Math.max(0, p);
    }
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (pid != null) return;
      if (done) { clearTimeout(resetT); reset(); } // új aláírás azonnal kezdhető
      capture(pad, e);
      if (!ctx || cv.width !== Math.round(pad.getBoundingClientRect().width * (window.devicePixelRatio || 1))) { size(); len = 0; }
      pid = e.pointerId; fade.cancel();
      const r = pad.getBoundingClientRect();
      last = { x: e.clientX - r.left, y: e.clientY - r.top };
      minX = Math.min(minX, last.x); maxX = Math.max(maxX, last.x);
      card.classList.add('active');
    });
    pad.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pid || done) return;
      const r = pad.getBoundingClientRect();
      const p = { x: e.clientX - r.left, y: e.clientY - r.top };
      const d = Math.hypot(p.x - last.x, p.y - last.y);
      if (d < 1) return;
      ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      len += d; minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      last = p;
      const pr = progress();
      mi.style.width = (pr * 100).toFixed(0) + '%';
      if (pr >= 1) {
        done = true;
        pad.classList.add('signed');
        sfx('clack');
        commit(null);
        resetT = setTimeout(() => { if (pid == null) reset(); }, 700);
      }
    });
    const end = (e) => {
      if (e.pointerId !== pid) return;
      pid = null; card.classList.remove('active');
      if (!done) fade.kick();
      else { clearTimeout(resetT); resetT = setTimeout(reset, 500); }
    };
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);
    return { el: card, tape, setState() {}, isBusy: () => pid != null, fit() { size(); reset(); fitLine(hint, 15, 9); } };
  }

  function makeCrank(ctrl, commit) {
    const { card, body, tape } = baseCard(ctrl);
    const wrap = h('div', 'crankc');
    const wheel = h('div', 'crank-wheel');
    wheel.setAttribute('aria-label', ctrl.label);
    const rotor = h('div', 'crank-rotor');
    rotor.appendChild(h('div', 'crank-arm'));
    rotor.appendChild(h('div', 'crank-handle'));
    for (let i = 0; i < 8; i++) { const sp = h('i', 'crank-spoke'); sp.style.setProperty('--a', i * 45 + 'deg'); rotor.appendChild(sp); }
    wheel.appendChild(rotor);
    wheel.appendChild(h('div', 'crank-hub', ctrl.icon || '⚙️'));
    const cnt = h('div', 'crank-count');
    const num = h('b', null, '0');
    cnt.appendChild(num); cnt.appendChild(h('small', null, 'kör'));
    wrap.appendChild(wheel); wrap.appendChild(cnt);
    body.appendChild(wrap);
    let total = 0; let lastA = null; let pid = null; let turns = 0;
    const angle = (e) => { const r = wheel.getBoundingClientRect(); return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI; };
    const sub = idleSubmitter(800, () => {
      const v = turns;
      total = 0; turns = 0;
      rotor.classList.add('back'); rotor.style.transform = 'rotate(0deg)';
      if (v > 0) { cnt.classList.add('sent'); commit(v); setTimeout(() => { cnt.classList.remove('sent'); num.textContent = String(turns); }, 450); } else num.textContent = '0';
    });
    wheel.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (pid != null) return;
      capture(wheel, e);
      pid = e.pointerId; lastA = angle(e); sub.cancel();
      rotor.classList.remove('back');
      card.classList.add('active');
    });
    wheel.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pid) return;
      const a = angle(e);
      let d = a - lastA;
      if (d > 180) d -= 360; if (d < -180) d += 360;
      lastA = a; total += d;
      rotor.style.transform = `rotate(${total}deg)`;
      const t = Math.floor((Math.abs(total) + 25) / 360);
      if (t !== turns) { turns = t; num.textContent = String(t); bump(cnt, 'pop', 200); sfx('clack'); }
    });
    const end = (e) => {
      if (e.pointerId !== pid) return;
      pid = null; card.classList.remove('active');
      sub.kick();
    };
    wheel.addEventListener('pointerup', end);
    wheel.addEventListener('pointercancel', end);
    return { el: card, tape, setState() {}, isBusy: () => pid != null || sub.pending };
  }

  function makeKeypad(ctrl, commit) {
    const { card, body, tape } = baseCard(ctrl);
    const len = ctrl.codeLength || 3;
    const wrap = h('div', 'keyp');
    const disp = h('div', 'kp-disp');
    const slots = [];
    for (let i = 0; i < len; i++) { const sl = h('span', 'kp-slot', '_'); slots.push(sl); disp.appendChild(sl); }
    const keys = h('div', 'kp-keys');
    let code = ''; let sentT = 0;
    function render() { slots.forEach((sl, i) => { sl.textContent = code[i] || '_'; sl.classList.toggle('on', i < code.length); }); }
    for (let d = 1; d <= (ctrl.digits || 6); d++) {
      const k = h('button', 'kp-key', String(d));
      k.type = 'button';
      k.dataset.d = String(d);
      k.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (sentT) { clearTimeout(sentT); sentT = 0; code = ''; disp.classList.remove('sent'); } // új kód azonnal kezdhető
        bump(k, 'down', 140);
        sfx('click');
        code += String(d);
        render();
        if (code.length >= len) {
          disp.classList.add('sent');
          commit(code);
          sentT = setTimeout(() => { sentT = 0; code = ''; disp.classList.remove('sent'); render(); }, 450);
        }
      });
      keys.appendChild(k);
    }
    wrap.appendChild(disp); wrap.appendChild(keys);
    body.appendChild(wrap);
    return { el: card, tape, setState() {}, isBusy: () => code.length > 0 && !sentT };
  }

  const makers = { button: makeButton, toggle: makeToggle, dial: makeDial, slider: makeSlider, choice: makeChoice, hold: makeHold, swipe: makeSwipe, tapcount: makeTapcount, drag: makeDrag, sign: makeSign, crank: makeCrank, keypad: makeKeypad };
  const MOMENTARY = ['button', 'choice', 'hold', 'swipe', 'tapcount', 'drag', 'sign', 'crank', 'keypad'];
  function create(ctrl, commit) {
    const m = makers[ctrl.type];
    if (!m) return null;
    const c = m(ctrl, commit);
    c.id = ctrl.id; c.type = ctrl.type;
    return c;
  }
  window.NerControls = { create, dialAngle, fitLine, isMomentary: (t) => MOMENTARY.includes(t) };
})();
