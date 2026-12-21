// Katasztrófák a telefonon: Ellenzéki összefogás (rázás / kopogtatás), EU-eljárás (lassítás), Árad a Tisza (törlés).
(function () {
  'use strict';
  const TAPS_NEEDED = 10;
  const SHAKE_VALUE = 2; // egy rázás ennyi kopogtatást ér
  const WIPE_NEEDED = 0.7;

  let opts = null;
  let current = null; // { id, type, ... }
  let cleanup = null;
  let motionHandler = null;

  function $(sel) { return document.querySelector(sel); }
  function show(el, on) { el.classList.toggle('hidden', !on); }

  function init(o) {
    opts = o;
    window.addEventListener('devicemotion', (e) => { if (motionHandler) motionHandler(e); });
  }

  function setMeter(ov, frac) {
    const i = ov.querySelector('.ov-meter i');
    if (i) i.style.width = Math.max(0, Math.min(1, frac)) * 100 + '%';
  }

  // ---------- Ellenzéki összefogás ----------
  function startOsszefogas(ev) {
    const ov = $('#ov-osszefogas');
    ov.querySelector('.ov-title').textContent = ev.title;
    ov.querySelector('.ov-sub').textContent = ev.subtitle;
    const signs = ov.querySelector('.ov-signs');
    signs.innerHTML = '';
    const texts = ev.texts && ev.texts.length ? ev.texts : ['Elég volt!'];
    const count = 9;
    const list = [];
    for (let i = 0; i < count; i++) {
      const s = document.createElement('div');
      s.className = 'sign s' + (i % 4);
      const board = document.createElement('div');
      board.className = 'board';
      board.textContent = texts[i % texts.length];
      s.appendChild(board);
      s.appendChild(Object.assign(document.createElement('div'), { className: 'stick' }));
      const col = i % 3; const row = Math.floor(i / 3);
      s.style.left = (2 + col * 33 + Math.random() * 2) + '%';
      s.style.top = (2 + row * 28 + Math.random() * 5) + '%';
      s.style.setProperty('--r', (Math.random() * 24 - 12).toFixed(1) + 'deg');
      s.style.animationDelay = (-Math.random() * 2).toFixed(2) + 's';
      signs.appendChild(s);
      list.push(s);
    }
    let score = 0;
    let lastShake = 0;
    let done = false;
    const add = (n) => {
      if (done) return;
      const before = Math.floor(score * count / TAPS_NEEDED);
      score += n;
      const after = Math.min(count, Math.floor(score * count / TAPS_NEEDED));
      for (let k = before; k < after; k++) if (list[k]) list[k].classList.add('gone');
      setMeter(ov, score / TAPS_NEEDED);
      ov.classList.remove('bump'); void ov.offsetWidth; ov.classList.add('bump');
      if (score >= TAPS_NEEDED) {
        done = true;
        list.forEach((s) => s.classList.add('gone'));
        if (window.NerSound) NerSound.cleared();
        ov.classList.add('clearing');
        opts.onClear(ev.id);
      } else if (window.NerSound) NerSound.whoosh();
    };
    const onTap = (e) => { e.preventDefault(); add(1); };
    ov.addEventListener('pointerdown', onTap);
    motionHandler = (e) => {
      let mag = 0;
      const a = e.acceleration;
      if (a && a.x != null) mag = Math.hypot(a.x || 0, a.y || 0, a.z || 0);
      else if (e.accelerationIncludingGravity && e.accelerationIncludingGravity.x != null) {
        const g = e.accelerationIncludingGravity;
        mag = Math.abs(Math.hypot(g.x || 0, g.y || 0, g.z || 0) - 9.81) + 2;
      }
      const now = performance.now();
      if (mag > 14 && now - lastShake > 150) { lastShake = now; add(SHAKE_VALUE); }
    };
    setMeter(ov, 0);
    ov.classList.remove('clearing');
    show(ov, true);
    return () => { ov.removeEventListener('pointerdown', onTap); motionHandler = null; show(ov, false); ov.classList.remove('clearing'); };
  }

  // ---------- EU jogállamisági eljárás ----------
  function startEu(ev) {
    const ov = $('#ov-eu');
    ov.querySelector('.ov-title').textContent = ev.title;
    ov.querySelector('.ov-sub').textContent = ev.subtitle;
    const stars = ov.querySelector('.eu-stars');
    stars.innerHTML = '';
    for (let i = 0; i < 12; i++) {
      const s = document.createElement('span');
      s.textContent = '★';
      s.style.setProperty('--a', i * 30 + 'deg');
      stars.appendChild(s);
    }
    const capEl = ov.querySelector('.eu-caption');
    const caps = ev.texts && ev.texts.length ? ev.texts : ['Forrás felfüggesztve'];
    let ci = 0;
    capEl.textContent = '🔒 ' + caps[0];
    const capTimer = setInterval(() => { ci = (ci + 1) % caps.length; capEl.textContent = '🔒 ' + caps[ci]; }, 2200);
    const meterTimer = setInterval(() => {
      const left = ev.endsAt - opts.serverNow();
      setMeter(ov, left / ev.duration);
    }, 200);
    setMeter(ov, 1);
    show(ov, true);
    document.body.classList.add('eu-frozen');
    if (window.NerSound) NerSound.freeze();
    return () => { clearInterval(capTimer); clearInterval(meterTimer); show(ov, false); document.body.classList.remove('eu-frozen'); };
  }

  // ---------- Árad a Tisza ----------
  function startTisza(ev) {
    const ov = $('#ov-tisza');
    ov.querySelector('.ov-title').textContent = ev.title;
    ov.querySelector('.ov-sub').textContent = ev.subtitle;
    const canvas = ov.querySelector('canvas');
    show(ov, true);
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
    caps.forEach((c, i) => ctx.fillText(c, W / 2, H * (0.6 + 0.12 * i)));
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = '#000'; ctx.fillStyle = '#000';
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(44, Math.min(W, H) * 0.16);

    let last = null; let done = false; let lastCheck = 0;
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
      if (f >= WIPE_NEEDED && !done) {
        done = true;
        ov.classList.add('clearing');
        if (window.NerSound) NerSound.cleared();
        opts.onClear(ev.id);
      }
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
    setMeter(ov, 0);
    ov.classList.remove('clearing');
    return () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      show(ov, false); ov.classList.remove('clearing');
    };
  }

  const starters = { osszefogas: startOsszefogas, eu_eljaras: startEu, tisza: startTisza };

  function stop() {
    if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } }
    cleanup = null; current = null;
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
    document.body.dataset.event = ev.type;
    if (window.NerSound) NerSound.alarm();
    cleanup = s(ev);
  }

  window.NerDisasters = {
    init, update, stop,
    isEu: () => !!(current && current.type === 'eu_eljaras'),
    current: () => current,
  };
})();
