// Katasztrófa-minijátékok a telefonon (csak érintés, mozgásérzékelő nélkül):
//  - Ellenzéki összefogás: a tüntetőtáblákat le kell söpörni/hajítani a képernyőről.
//  - EU jogállamisági eljárás: a 8 csillag-mérföldkövet sorrendben kell megkoppintani.
//  - Árad a Tisza: le kell törölni a vizet az ujjal.
//  - Budapest Pride: a vonuló alakokra BETILTVA pecsétet kell ütni, mielőtt átérnek.
(function () {
  'use strict';
  const SIGN_COUNT = 7;
  const FLING_SPEED = 0.6; // px/ms – ennél gyorsabb elengedés = elhajítás
  const FLING_MIN_DIST = 30; // px – ennyit legalább el kell húzni a hajításhoz
  const STAR_COUNT = 8;
  const HINT_IDLE_MS = 2500; // ennyi tétlenség után az ujj újra mutatja a következő csillagot
  const MARCHER_COUNT = 8;
  const MARCH_LANES = 3;
  const MARCH_CROSS_MS = 5200; // ennyi idő alatt ér át egy felvonuló
  const WIPE_NEEDED = 0.7;
  const CLEAR_HIDE_MS = 700; // ennyi ideig látszik a "megoldva" animáció

  let opts = null;
  let current = null; // a futó esemény (szerverről)
  let cleanup = null;
  let solved = false;

  function $(sel) { return document.querySelector(sel); }
  function show(el, on) { el.classList.toggle('hidden', !on); }
  function sound(name) { if (window.NerSound && NerSound[name]) NerSound[name](); }

  function init(o) { opts = o; }

  function setMeter(ov, frac) {
    const i = ov.querySelector('.ov-meter i');
    if (i) i.style.width = Math.max(0, Math.min(1, frac)) * 100 + '%';
  }

  function bumpEl(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }

  /** Közös: overlay megnyitása / lezárása. A lezárás megoldáskor késleltetve rejt (animáció). */
  function openOverlay(ov, ev) {
    ov.dataset.gen = String((Number(ov.dataset.gen) || 0) + 1);
    ov.querySelector('.ov-title').textContent = ev.title;
    ov.querySelector('.ov-sub').textContent = ev.subtitle;
    ov.classList.remove('clearing', 'solved');
    setMeter(ov, 0);
    show(ov, true);
  }
  function closeOverlay(ov, wasSolved) {
    const gen = ov.dataset.gen;
    const hide = () => { if (ov.dataset.gen !== gen) return; show(ov, false); ov.classList.remove('clearing', 'solved'); };
    if (wasSolved) setTimeout(hide, CLEAR_HIDE_MS); else hide();
  }
  function markSolved(ov, ev) {
    if (solved) return;
    solved = true;
    ov.classList.add('clearing');
    sound('cleared');
    opts.onClear(ev.id);
  }

  // ---------- Ellenzéki összefogás: táblák lesöprése ----------
  function startOsszefogas(ev) {
    const ov = $('#ov-osszefogas');
    openOverlay(ov, ev);
    const box = ov.querySelector('.ov-signs');
    box.innerHTML = '';
    const texts = ev.texts && ev.texts.length ? ev.texts : ['Elég volt!'];
    const W = ov.clientWidth; const H = ov.clientHeight;
    const titleH = ov.querySelector('.ov-title-box').offsetHeight + 16;
    const signW = Math.min(170, Math.round(W * 0.44));
    const signH = 96; // tábla + nyél (közelítőleg)
    const areaH = Math.max(signH, H - titleH);
    const cols = 2; const rows = Math.ceil(SIGN_COUNT / cols);
    const rowStep = rows > 1 ? (areaH - signH) / (rows - 1) : 0;
    let left = 0;
    const counter = ov.querySelector('.ov-count');
    const updateCount = () => { counter.textContent = `Még ${left} tábla`; setMeter(ov, 1 - left / SIGN_COUNT); };

    for (let i = 0; i < SIGN_COUNT; i++) {
      const s = document.createElement('div');
      s.className = 'sign s' + (i % 4);
      const board = document.createElement('div');
      board.className = 'board';
      board.textContent = texts[i % texts.length];
      s.appendChild(board);
      s.appendChild(Object.assign(document.createElement('div'), { className: 'stick' }));
      const row = Math.floor(i / cols); const col = i % cols;
      // az utolsó páratlan tábla középre kerül
      const lastAlone = i === SIGN_COUNT - 1 && SIGN_COUNT % cols === 1;
      const baseX = lastAlone ? (W - signW) / 2 : (col === 0 ? W * 0.04 : W * 0.96 - signW);
      const x = baseX + (Math.random() * 16 - 8);
      const y = 6 + row * rowStep + (Math.random() * 10 - 5);
      s.style.width = signW + 'px';
      s.style.left = Math.round(Math.max(0, Math.min(W - signW, x))) + 'px';
      s.style.top = Math.round(Math.max(0, y)) + 'px';
      s.style.setProperty('--r', (Math.random() * 20 - 10).toFixed(1) + 'deg');
      s.style.animationDelay = (-Math.random() * 2).toFixed(2) + 's';
      s.style.zIndex = String(10 + i);
      box.appendChild(s);
      left++;
      attachDrag(s);
    }
    updateCount();

    let zTop = 100;
    function attachDrag(s) {
      let drag = null; // { id, x0, y0, dx, dy, hist: [{x,y,t}] }
      const transform = (dx, dy) => `translate(${dx}px, ${dy}px) rotate(calc(var(--r) + ${(dx * 0.08).toFixed(1)}deg))`;
      s.addEventListener('pointerdown', (e) => {
        if (drag || s.classList.contains('gone')) return;
        e.preventDefault(); e.stopPropagation();
        try { s.setPointerCapture(e.pointerId); } catch (_) {}
        drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, hist: [{ x: e.clientX, y: e.clientY, t: performance.now() }] };
        s.classList.add('dragging');
        s.style.zIndex = String(++zTop);
        s.style.transform = transform(0, 0);
      });
      s.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        e.preventDefault();
        drag.dx = e.clientX - drag.x0; drag.dy = e.clientY - drag.y0;
        const now = performance.now();
        drag.hist.push({ x: e.clientX, y: e.clientY, t: now });
        while (drag.hist.length > 2 && now - drag.hist[0].t > 100) drag.hist.shift();
        s.style.transform = transform(drag.dx, drag.dy);
      });
      const release = (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const d = drag; drag = null;
        const now = performance.now();
        d.hist.push({ x: e.clientX, y: e.clientY, t: now });
        while (d.hist.length > 2 && now - d.hist[0].t > 100) d.hist.shift();
        const h0 = d.hist[0]; const h1 = d.hist[d.hist.length - 1];
        const dt = Math.max(1, h1.t - h0.t);
        let vx = (h1.x - h0.x) / dt; let vy = (h1.y - h0.y) / dt;
        const speed = Math.hypot(vx, vy);
        const dist = Math.hypot(d.dx, d.dy);
        // a tábla közepe kívül van-e a pult területén?
        const or = ov.getBoundingClientRect(); const sr = s.getBoundingClientRect();
        const cx = (sr.left + sr.right) / 2; const cy = (sr.top + sr.bottom) / 2;
        const outside = cx < or.left || cx > or.right || cy < or.top || cy > or.bottom;
        const flung = e.type === 'pointerup' && speed >= FLING_SPEED && dist >= FLING_MIN_DIST;
        if (outside || flung) {
          if (!flung || speed < 0.01) { vx = d.dx; vy = d.dy; }
          const n = Math.hypot(vx, vy) || 1;
          const far = Math.max(or.width, or.height) * 1.6;
          s.classList.remove('dragging');
          s.classList.add('gone');
          s.style.transform = `translate(${(d.dx + (vx / n) * far).toFixed(0)}px, ${(d.dy + (vy / n) * far).toFixed(0)}px) rotate(${vx >= 0 ? 160 : -160}deg)`;
          setTimeout(() => s.remove(), 450);
          left--;
          updateCount();
          if (left <= 0) markSolved(ov, ev); else sound('whoosh');
        } else {
          s.classList.remove('dragging');
          s.classList.add('snap');
          s.style.transform = '';
          setTimeout(() => s.classList.remove('snap'), 260);
        }
      };
      s.addEventListener('pointerup', release);
      s.addEventListener('pointercancel', release);
    }
    return () => closeOverlay(ov, solved);
  }

  // ---------- EU jogállamisági eljárás: mérföldkövek sorrendben ----------
  function startEu(ev) {
    const ov = $('#ov-eu');
    openOverlay(ov, ev);
    document.body.classList.add('eu-frozen');
    sound('freeze');
    const ring = ov.querySelector('.eu-stars');
    ring.innerHTML = '';
    // véletlen sorrend a kör mentén: a játékosnak meg kell keresnie a következő számot
    const order = [];
    for (let i = 1; i <= STAR_COUNT; i++) order.push(i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const stars = order.map((num, pos) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'eu-star';
      b.dataset.n = String(num);
      b.dataset.pos = String(pos);
      b.setAttribute('aria-label', num + '. mérföldkő');
      b.appendChild(Object.assign(document.createElement('span'), { className: 'num', textContent: String(num) }));
      ring.appendChild(b);
      return b;
    });
    const nextEl = ov.querySelector('.eu-next');
    const finger = ov.querySelector('.eu-finger');
    // a „1-től 8-ig” rész nem törhet ketté
    const goal = ov.querySelector('.eu-goal');
    goal.textContent = 'Koppints a csillagokra ';
    goal.appendChild(Object.assign(document.createElement('span'), { className: 'nobr', textContent: `1-től ${STAR_COUNT}-ig!` }));
    let next = 1; let hintT = 0;
    /** Ujj a következő csillagon: az elején azonnal, később csak tétlenség után. */
    function showHint() {
      const b = stars.find((s) => Number(s.dataset.n) === next);
      if (!b || solved) return;
      finger.style.left = b.offsetLeft + b.offsetWidth / 2 + 'px';
      finger.style.top = b.offsetTop + b.offsetHeight / 2 + 'px';
      show(finger, true);
    }
    function hintLater() { show(finger, false); clearTimeout(hintT); hintT = setTimeout(showHint, HINT_IDLE_MS); }

    function layout() {
      const W = ov.clientWidth; const H = ov.clientHeight;
      const top = ov.querySelector('.eu-box').offsetHeight + 12;
      const avail = H - top - 6;
      const size = Math.max(56, Math.min(84, Math.round(Math.min(W, avail) / 4.6)));
      const r = Math.max(60, Math.min(W / 2 - size / 2 - 6, avail / 2 - size / 2 - 2));
      const cx = W / 2; const cy = top + avail / 2;
      ring.style.setProperty('--size', size + 'px');
      nextEl.style.left = cx + 'px'; nextEl.style.top = cy + 'px';
      stars.forEach((b, pos) => {
        const a = (pos / STAR_COUNT) * Math.PI * 2;
        b.style.left = (cx + Math.sin(a) * r - size / 2).toFixed(1) + 'px';
        b.style.top = (cy - Math.cos(a) * r - size / 2).toFixed(1) + 'px';
      });
    }
    function render() {
      stars.forEach((b) => { const n = Number(b.dataset.n); b.classList.toggle('done', n < next); b.classList.toggle('next', n === next); });
      nextEl.querySelector('b').textContent = next <= STAR_COUNT ? String(next) : '✓';
      nextEl.querySelector('.eu-count').textContent = `${next - 1} / ${STAR_COUNT}`;
      setMeter(ov, (next - 1) / STAR_COUNT);
    }
    const onTap = (e) => {
      const b = e.target.closest('.eu-star');
      if (!b || solved) return;
      e.preventDefault();
      const n = Number(b.dataset.n);
      if (n < next) return; // már teljesítve
      hintLater();
      if (n === next) {
        next++;
        b.classList.remove('wrong'); void b.offsetWidth; b.classList.add('ok');
        sound('good');
        render();
        if (next > STAR_COUNT) {
          nextEl.classList.add('unlocked');
          ov.querySelector('.eu-caption').textContent = '✅ Források feloldva!';
          ov.classList.add('solved');
          clearTimeout(hintT);
          markSolved(ov, ev);
        }
      } else {
        // rossz sorrend: egy mérföldkő visszavonva, a csillag megrázkódik
        if (next > 1) next--;
        b.classList.remove('wrong'); void b.offsetWidth; b.classList.add('wrong');
        ov.classList.remove('bump'); void ov.offsetWidth; ov.classList.add('bump');
        sound('fail');
        render();
      }
    };
    ov.addEventListener('pointerdown', onTap);

    const capEl = ov.querySelector('.eu-caption');
    const caps = ev.texts && ev.texts.length ? ev.texts : ['Forrás felfüggesztve'];
    let ci = 0;
    capEl.textContent = '🔒 ' + caps[0];
    const capTimer = setInterval(() => { if (solved) return; ci = (ci + 1) % caps.length; capEl.textContent = '🔒 ' + caps[ci]; }, 2200);
    nextEl.classList.remove('unlocked');
    layout();
    render();
    showHint();
    const onResize = () => { layout(); hintLater(); };
    window.addEventListener('resize', onResize);
    return () => {
      clearInterval(capTimer); clearTimeout(hintT);
      show(finger, false);
      ov.removeEventListener('pointerdown', onTap);
      window.removeEventListener('resize', onResize);
      document.body.classList.remove('eu-frozen');
      closeOverlay(ov, solved);
    };
  }

  // ---------- Árad a Tisza: letörlés ----------
  function startTisza(ev) {
    const ov = $('#ov-tisza');
    openOverlay(ov, ev);
    const canvas = ov.querySelector('canvas');
    const rect = ov.getBoundingClientRect();
    const W = Math.max(50, Math.round(rect.width)); const H = Math.max(50, Math.round(rect.height));
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.globalCompositeOperation = 'source-over';
    const grd = ctx.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, 'rgba(70,130,170,0.96)');
    grd.addColorStop(0.5, 'rgba(40,95,140,0.97)');
    grd.addColorStop(1, 'rgba(25,60,100,0.98)');
    ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
    // hullámok
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 3;
    for (let y = 20; y < H; y += 26) {
      ctx.beginPath();
      for (let x = 0; x <= W; x += 8) ctx.lineTo(x, y + Math.sin((x + y) / 22) * 5);
      ctx.stroke();
    }
    // cseppek
    const caps = ev.texts && ev.texts.length ? ev.texts : [];
    for (let i = 0; i < 60; i++) {
      const x = Math.random() * W; const y = Math.random() * H; const r = 4 + Math.random() * 14;
      const g = ctx.createRadialGradient(x - r / 3, y - r / 3, 1, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.65)'); g.addColorStop(0.4, 'rgba(180,220,255,0.25)'); g.addColorStop(1, 'rgba(255,255,255,0.05)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    caps.slice(0, 3).forEach((c, i) => ctx.fillText(c, W / 2, H * (0.6 + 0.12 * i)));
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = '#000'; ctx.fillStyle = '#000';
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(44, Math.min(W, H) * 0.16);

    let last = null; let lastCheck = 0;
    const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) }; };
    function wipedFraction() {
      const data = ctx.getImageData(0, 0, W, H).data;
      let clear = 0; let total = 0;
      const step = 6;
      for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) { total++; if (data[(y * W + x) * 4 + 3] < 60) clear++; }
      return total ? clear / total : 1;
    }
    function check(force) {
      const now = performance.now();
      if (!force && now - lastCheck < 120) return;
      lastCheck = now;
      const f = wipedFraction();
      setMeter(ov, f / WIPE_NEEDED);
      if (f >= WIPE_NEEDED) markSolved(ov, ev);
    }
    const down = (e) => { e.preventDefault(); try { canvas.setPointerCapture(e.pointerId); } catch (_) {} last = pos(e); ctx.beginPath(); ctx.arc(last.x, last.y, ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill(); check(); };
    const move = (e) => {
      if (!last) return;
      e.preventDefault();
      const p = pos(e);
      ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      last = p;
      check();
    };
    const up = () => { last = null; check(true); };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    return () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      closeOverlay(ov, solved);
    };
  }

  // ---------- Budapest Pride: BETILTVA pecsét a felvonulókra ----------
  const MARCHERS = ['💃', '🕺', '🧑‍🎤', '👩‍🎤', '👨‍🎤', '🧑‍🦱', '👵', '🧑‍🦽'];
  function startPride(ev) {
    const ov = $('#ov-pride');
    openOverlay(ov, ev);
    const street = ov.querySelector('.pride-street');
    street.innerHTML = '';
    const counter = ov.querySelector('.pride-count');
    const capEl = ov.querySelector('.pride-caption');
    const caps = ev.texts && ev.texts.length ? ev.texts : ['Gyülekezési törvény módosítva'];
    let ci = 0;
    capEl.textContent = '📜 ' + caps[0];
    const capTimer = setInterval(() => { if (!solved) { ci = (ci + 1) % caps.length; capEl.textContent = '📜 ' + caps[ci]; } }, 2600);

    const W = ov.clientWidth; const H = ov.clientHeight;
    const top = ov.querySelector('.ov-title-box').offsetHeight + 14;
    const laneH = (H - top - 6) / MARCH_LANES;
    const size = Math.max(64, Math.min(104, Math.round(Math.min(laneH * 0.92, W / 3.6))));
    const loop = W + size * 1.3; // egy kör hossza: a jobb szélen kiérő balról újra bejön
    const speed = loop / MARCH_CROSS_MS;
    const perLane = Math.ceil(MARCHER_COUNT / MARCH_LANES);
    let stamped = 0;
    const updateCount = () => { counter.textContent = `${stamped} / ${MARCHER_COUNT} betiltva`; setMeter(ov, stamped / MARCHER_COUNT); };

    const marchers = [];
    for (let i = 0; i < MARCHER_COUNT; i++) {
      const lane = i % MARCH_LANES; const k = Math.floor(i / MARCH_LANES);
      const el = document.createElement('div');
      el.className = 'marcher';
      el.dataset.i = String(i);
      el.style.width = el.style.height = size + 'px';
      el.style.setProperty('--size', size + 'px');
      el.style.setProperty('--d', (-i * 0.13).toFixed(2) + 's');
      const fig = document.createElement('div'); fig.className = 'm-fig';
      fig.appendChild(Object.assign(document.createElement('i'), { className: 'm-flag' }));
      fig.appendChild(Object.assign(document.createElement('span'), { className: 'm-body', textContent: MARCHERS[i % MARCHERS.length] }));
      el.appendChild(fig);
      el.appendChild(Object.assign(document.createElement('b'), { className: 'm-stamp', textContent: 'BETILTVA' }));
      street.appendChild(el);
      // sávonként eltolva indulnak: az elsők már az elején látszanak a bal szélen
      marchers.push({ el, x: size * (0.1 + lane * 0.35) - (k * loop) / perLane, y: top + lane * laneH + (laneH - size) / 2, out: false });
    }
    const place = (m) => { m.el.style.transform = `translate(${m.x.toFixed(1)}px, ${m.y.toFixed(1)}px)`; };
    let raf = 0; let last = performance.now();
    function step(now) {
      const dt = Math.min(100, Math.max(0, now - last)); last = now;
      for (const m of marchers) {
        if (m.out) continue;
        m.x += speed * dt;
        if (m.x > W) { m.x -= loop; bumpEl(ov, 'crossed'); } // átért: balról újra jön
        place(m);
      }
      raf = requestAnimationFrame(step);
    }
    marchers.forEach(place);
    raf = requestAnimationFrame(step);

    const onTap = (e) => {
      if (solved) return;
      e.preventDefault();
      const r = ov.getBoundingClientRect();
      const x = e.clientX - r.left; const y = e.clientY - r.top;
      // a legközelebbi alak kapja a pecsétet; mozgó célpont, ezért a találati kör nagyobb a figuránál
      let best = null; let bd = size * 0.75;
      for (const m of marchers) {
        if (m.out) continue;
        const d = Math.hypot(m.x + size / 2 - x, m.y + size / 2 - y);
        if (d < bd) { bd = d; best = m; }
      }
      if (!best) return;
      best.out = true;
      best.el.classList.add('stamped');
      const el = best.el;
      setTimeout(() => el.classList.add('gone'), 650);
      stamped++;
      updateCount();
      sound('clack');
      if (stamped >= MARCHER_COUNT) {
        capEl.textContent = '✅ ' + (ev.cleared || 'Betiltva!');
        ov.classList.add('solved');
        markSolved(ov, ev);
      }
    };
    ov.addEventListener('pointerdown', onTap);
    updateCount();
    return () => {
      cancelAnimationFrame(raf); clearInterval(capTimer);
      ov.removeEventListener('pointerdown', onTap);
      closeOverlay(ov, solved);
    };
  }

  const starters = { osszefogas: startOsszefogas, eu_eljaras: startEu, tisza: startTisza, pride: startPride };

  function stop() {
    if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } }
    cleanup = null; current = null; solved = false;
    document.body.dataset.event = '';
  }

  /** Állapotfrissítéskor hívjuk az aktuális eseménnyel (vagy null-lal). */
  function update(ev) {
    if (!ev) { if (current) stop(); return; }
    if (current && current.id === ev.id) return;
    stop();
    const s = starters[ev.type];
    if (!s) return;
    current = ev;
    solved = false;
    document.body.dataset.event = ev.type;
    sound('alarm');
    cleanup = s(ev);
  }

  window.NerDisasters = {
    init, update, stop,
    current: () => current,
  };
})();
