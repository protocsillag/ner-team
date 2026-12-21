// NER-team telefonos kliens.
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const TOKEN_KEY = 'ner-token';
  const NAME_KEY = 'ner-name';
  const EU_DELAY = 1500;

  const socket = io({ transports: ['websocket', 'polling'], reconnectionDelay: 500, reconnectionDelayMax: 3000 });
  let token = localStorage.getItem(TOKEN_KEY) || '';
  let myId = null;
  let view = null;
  let offset = 0; // szerveridő - helyi idő
  let panelKey = '';
  let controls = new Map();
  const pending = new Map(); // controlId -> timeout (EU-késleltetés)
  let lastScreen = '';
  let lastCmdId = null;
  let lastTickSec = -1;
  let wakeLock = null;
  let joining = false;

  const serverNow = () => Date.now() + offset;

  // ---------- képernyők ----------
  function showScreen(name) {
    if (lastScreen === name) return;
    lastScreen = name;
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.dataset.screen === name));
    document.body.dataset.screen = name;
    if (name !== 'play') { NerDisasters.stop(); }
  }

  function msg(title, text, btnText, onBtn) {
    $('#msg-title').textContent = title;
    $('#msg-text').textContent = text;
    $('#msg-btn').textContent = btnText || 'Újra';
    $('#msg-btn').onclick = onBtn || (() => showScreen('join'));
    showScreen('msg');
  }

  // ---------- belépés ----------
  function applyTexts(texts) {
    if (!texts) return;
    document.querySelectorAll('[data-text]').forEach((el) => { const k = el.dataset.text; if (texts[k]) el.textContent = texts[k]; });
    document.querySelectorAll('.health-name').forEach((el) => { el.textContent = texts.healthName || 'Kétharmad'; });
  }
  fetch('/api/info').then((r) => r.json()).then((info) => applyTexts(info.texts)).catch(() => {});

  const nameInput = $('#name');
  nameInput.value = localStorage.getItem(NAME_KEY) || '';

  const needsMotionPermission = typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function';
  function requestMotion() {
    if (!needsMotionPermission) return;
    try {
      DeviceMotionEvent.requestPermission().then((r) => {
        localStorage.setItem('ner-motion', r);
        $('#motion-btn').classList.toggle('hidden', r === 'granted');
      }).catch(() => {});
    } catch (e) { /* nem baj */ }
  }
  if (needsMotionPermission) $('#motion-btn').classList.remove('hidden');
  $('#motion-btn').addEventListener('click', requestMotion);

  function doJoin(name, tok) {
    if (joining) return;
    joining = true;
    socket.emit('join', { name, token: tok }, (res) => {
      joining = false;
      if (!res || !res.ok) {
        if (tok && !name) { // ismeretlen token: új belépés kell
          localStorage.removeItem(TOKEN_KEY); token = '';
          showScreen('join');
          return;
        }
        $('#join-error').textContent = (res && res.error) || 'Nem sikerült belépni.';
        if (res && (res.code === 'full' || res.code === 'running')) msg(res.code === 'full' ? 'Megtelt a csapat' : 'A játék már folyik', res.error, 'Újrapróbálom', () => showScreen('join'));
        return;
      }
      token = res.token; myId = res.id;
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(NAME_KEY, res.name);
      $('#join-error').textContent = '';
    });
  }

  $('#join-form').addEventListener('submit', (e) => {
    e.preventDefault();
    NerSound.unlock();
    requestMotion();
    const name = nameInput.value.trim();
    if (!name) { $('#join-error').textContent = 'Adj meg egy nevet!'; return; }
    nameInput.blur();
    doJoin(name, token);
  });

  $('#leave-btn').addEventListener('click', () => {
    socket.emit('leave');
    localStorage.removeItem(TOKEN_KEY); token = ''; myId = null; view = null;
    showScreen('join');
  });
  $('#ready-btn').addEventListener('click', () => { NerSound.click(); socket.emit('ready'); $('#ready-btn').disabled = true; $('#ready-btn').textContent = 'Várunk a többiekre…'; });
  $('#newgame-btn').addEventListener('click', () => { NerSound.click(); socket.emit('newgame'); });

  const muteBtn = $('#mute-btn');
  function renderMute() { muteBtn.textContent = NerSound.isMuted() ? '🔇' : '🔊'; muteBtn.classList.toggle('muted', NerSound.isMuted()); }
  muteBtn.addEventListener('click', () => { NerSound.setMuted(!NerSound.isMuted()); NerSound.unlock(); renderMute(); });
  renderMute();

  // ---------- kapcsolat ----------
  const conn = $('#conn');
  socket.on('connect', () => {
    conn.classList.add('hidden');
    if (token) doJoin('', token);
  });
  socket.on('disconnect', () => { if (view) conn.classList.remove('hidden'); });
  socket.on('kicked', (d) => {
    localStorage.removeItem(TOKEN_KEY); token = ''; myId = null; view = null;
    msg('Kikerültél', (d && d.reason) || 'Csatlakozz újra!', 'Belépés', () => showScreen('join'));
  });
  socket.on('left', () => showScreen('join'));

  // ---------- vezérlők ----------
  function flashCard(id, cls) {
    const c = controls.get(id); if (!c) return;
    c.el.classList.remove(cls); void c.el.offsetWidth; c.el.classList.add(cls);
    setTimeout(() => c.el.classList.remove(cls), 700);
  }

  function sendAction(id, value) {
    socket.emit('action', { controlId: id, value });
  }

  function commit(id, value) {
    const c = controls.get(id);
    if (!c) return;
    NerSound.unlock();
    if (c.type === 'button') NerSound.clack(); else NerSound.click();
    if (NerDisasters.isEu()) {
      // EU-eljárás: minden mozdulat 1,5 mp-et késik, a vezérlő "befagy"
      if (pending.has(id)) return;
      c.el.classList.add('pending');
      NerSound.freeze();
      pending.set(id, setTimeout(() => {
        pending.delete(id);
        c.el.classList.remove('pending');
        if (c.type !== 'button') c.setState(value);
        sendAction(id, value);
      }, EU_DELAY));
      return;
    }
    if (c.type !== 'button') c.setState(value);
    flashCard(id, 'pressed');
    sendAction(id, value);
  }

  function buildPanel(panel) {
    const el = $('#panel');
    for (const t of pending.values()) clearTimeout(t);
    pending.clear();
    el.innerHTML = '';
    controls = new Map();
    const n = panel.length;
    el.dataset.count = String(n);
    for (const ctrl of panel) {
      const c = NerControls.create(ctrl, (v) => commit(ctrl.id, v));
      if (!c) continue;
      controls.set(ctrl.id, c);
      el.appendChild(c.el);
    }
    requestAnimationFrame(fitAll);
  }

  function fitAll() {
    for (const c of controls.values()) NerFit.fitText(c.tape, 15, 10);
    document.querySelectorAll('#panel .vals').forEach((e) => NerFit.fitList(e, 13, 8));
    NerFit.fitText($('#cmd-text'), 24, 13);
  }
  window.addEventListener('resize', () => requestAnimationFrame(fitAll));

  function updatePanel(panel) {
    const key = panel.map((c) => c.id).join(',');
    if (key !== panelKey) { panelKey = key; buildPanel(panel); }
    for (const ctrl of panel) {
      const c = controls.get(ctrl.id);
      if (c && !c.isBusy() && !pending.has(ctrl.id)) c.setState(ctrl.state);
    }
  }

  // ---------- parancs + időzítő ----------
  function renderCommand(cmd) {
    const t = $('#cmd-text');
    const box = $('#cmd');
    if (!cmd) {
      if (lastCmdId !== null) { t.textContent = '…'; t.dataset.cmdId = ''; lastCmdId = null; box.classList.remove('urgent'); }
      return;
    }
    if (cmd.id !== lastCmdId) {
      lastCmdId = cmd.id;
      t.textContent = cmd.text;
      t.dataset.cmdId = cmd.id;
      box.classList.remove('new'); void box.offsetWidth; box.classList.add('new');
      NerFit.fitText(t, 24, 13);
    }
  }

  function frame() {
    if (view && view.state === 'playing' && view.command) {
      const c = view.command;
      const left = Math.max(0, c.expiresAt - serverNow());
      const frac = c.duration ? left / c.duration : 0;
      const bar = $('#cmd-timer');
      bar.style.width = (frac * 100).toFixed(1) + '%';
      const urgent = frac < 0.3;
      $('#cmd').classList.toggle('urgent', urgent);
      const sec = Math.ceil(left / 1000);
      if (urgent && sec !== lastTickSec && sec > 0) { lastTickSec = sec; NerSound.tick(); }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // ---------- állapot ----------
  function renderChips(ul, players, showReady) {
    ul.innerHTML = '';
    for (const p of players) {
      const li = document.createElement('li');
      li.className = 'chip' + (p.id === myId ? ' me' : '') + (p.connected ? '' : ' off') + (showReady && p.ready ? ' ready' : '');
      li.textContent = (showReady ? (p.ready ? '✔ ' : '… ') : '') + p.name;
      ul.appendChild(li);
    }
  }

  async function keepAwake(on) {
    try {
      if (on && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
      if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
    } catch (e) { wakeLock = null; }
  }

  socket.on('state', (v) => {
    view = v;
    offset = v.now - Date.now();
    if (v.me) myId = v.me.id;
    applyTexts(v.texts);
    const st = v.state;
    if (st === 'lobby') {
      showScreen('lobby');
      $('#lobby-name').textContent = v.me.name;
      renderChips($('#lobby-players'), v.players, false);
      $('#lobby-count').textContent = v.players.length;
      panelKey = '';
    } else if (st === 'playing') {
      showScreen('play');
      $('#hud-level').textContent = v.level;
      $('#hud-health').style.width = Math.max(0, (v.health / v.maxHealth) * 100) + '%';
      $('#hud-health-label').textContent = (v.texts.healthName || 'Kétharmad') + ' ' + Math.round(v.health) + '%';
      $('#hud-progress').style.width = Math.min(100, (v.progress / Math.max(1, v.target)) * 100) + '%';
      $('#hud-progress-label').textContent = 'Haladás ' + v.progress + '/' + v.target;
      document.body.classList.toggle('low-health', v.health <= 30);
      updatePanel(v.panel);
      renderCommand(v.command);
      NerDisasters.update(v.event);
      keepAwake(true);
    } else if (st === 'interlevel') {
      showScreen('inter');
      $('#inter-level').textContent = v.level;
      $('#inter-msg').textContent = v.message;
      const rb = $('#ready-btn');
      rb.disabled = !!v.me.ready;
      rb.textContent = v.me.ready ? 'Várunk a többiekre…' : 'Kész';
      renderChips($('#inter-players'), v.players.filter((p) => p.connected), true);
      panelKey = '';
    } else if (st === 'gameover') {
      showScreen('over');
      $('#over-msg').textContent = v.message;
      $('#over-level').textContent = v.level;
      $('#over-done').textContent = v.stats.completed;
      $('#over-failed').textContent = v.stats.failed;
      $('#over-mine').textContent = v.me.stats.completed;
      $('#over-cleared').textContent = v.stats.eventsCleared;
      panelKey = '';
      keepAwake(false);
    }
  });

  socket.on('fx', (fx) => {
    switch (fx.kind) {
      case 'success': NerSound.success(); flash('ok'); break;
      case 'good': NerSound.good(); break;
      case 'fail': NerSound.fail(); flash('bad'); break;
      case 'levelup': NerSound.levelup(); break;
      case 'gameover': NerSound.gameover(); break;
      default: break;
    }
  });

  function flash(kind) {
    const f = $('#flash');
    f.className = 'flash'; void f.offsetWidth; f.className = 'flash ' + kind;
  }

  NerDisasters.init({ serverNow, onClear: (id) => socket.emit('event:clear', { eventId: id }) });

  // iOS: dupla koppintásos zoom és gesztusok tiltása
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => e.preventDefault());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (!socket.connected) socket.connect();
      else if (token) doJoin('', token);
      if (view && view.state === 'playing') { wakeLock = null; keepAwake(true); }
    }
  });

  // Ha van token, a socket 'connect' eseménye automatikusan visszaléptet.
  if (!token) showScreen('join');
  else { showScreen('join'); $('#join-btn').textContent = 'Visszalépés…'; setTimeout(() => { $('#join-btn').textContent = 'Belépek a csapatba'; }, 2500); }

  // tesztekhez
  window.__ner = { get view() { return view; }, socket, serverNow };
})();
