// NER-team kivetítő (host) nézet.
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const params = new URLSearchParams(location.search);
  const solo = params.get('solo') === '1';
  const socket = io({ transports: ['websocket', 'polling'] });
  let view = null;
  let lastScreen = '';

  const EVENT_ICONS = { osszefogas: '📢', eu_eljaras: '🇪🇺', tisza: '🌊', pride: '🏳️‍🌈' };
  let eventNames = { osszefogas: 'Ellenzéki összefogás', eu_eljaras: 'EU-eljárás', tisza: 'Árad a Tisza', pride: 'Budapest Pride' };

  fetch('/api/info').then((r) => r.json()).then((info) => {
    $('#h-url').textContent = info.joinUrl;
    applyTexts(info.texts);
    if (info.events) for (const k of Object.keys(eventNames)) if (info.events[k] && info.events[k].title) eventNames[k] = info.events[k].title;
  }).catch(() => {});

  function applyTexts(t) {
    if (!t) return;
    document.querySelectorAll('[data-text]').forEach((el) => { if (t[el.dataset.text]) el.textContent = t[el.dataset.text]; });
    document.querySelectorAll('.health-name').forEach((el) => { el.textContent = t.healthName || 'Kétharmad'; });
    $('#h-health-name').textContent = t.healthName || 'Kétharmad';
  }

  function showScreen(name) {
    if (lastScreen === name) return;
    lastScreen = name;
    document.querySelectorAll('.hscreen').forEach((s) => s.classList.toggle('active', s.dataset.screen === name));
  }

  socket.on('connect', () => socket.emit('host:hello', {}));

  $('#h-start').addEventListener('click', () => {
    socket.emit('host:start', { solo }, (r) => { if (r && !r.ok) $('#h-start-note').textContent = r.error; });
  });
  $('#h-continue').addEventListener('click', () => socket.emit('host:continue'));
  $('#h-newgame').addEventListener('click', () => socket.emit('host:newgame'));

  function chip(p, extra) {
    const li = document.createElement('li');
    li.className = 'chip' + (p.connected ? '' : ' off') + (extra || '');
    li.textContent = p.name;
    return li;
  }

  function fmtTime(ms) { const s = Math.round(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

  socket.on('host:state', (v) => {
    view = v;
    applyTexts(v.texts);
    if (v.joinUrl) $('#h-url').textContent = v.joinUrl;
    if (v.state === 'lobby') {
      showScreen('lobby');
      const ul = $('#h-players'); ul.innerHTML = '';
      v.players.forEach((p) => ul.appendChild(chip(p)));
      $('#h-count').textContent = v.players.length;
      $('#h-max').textContent = v.maxPlayers;
      $('#h-empty').classList.toggle('hidden', v.players.length > 0);
      const n = v.players.filter((p) => p.connected).length;
      const min = solo ? 1 : v.minPlayers;
      $('#h-start').disabled = n < min;
      $('#h-start').textContent = solo ? 'Indítás (solo teszt)' : 'Indítás';
      $('#h-start-note').textContent = n < min ? `Legalább ${min} játékos kell (legfeljebb ${v.maxPlayers}).` : `${n} játékos készen áll. Mehet?`;
    } else if (v.state === 'playing') {
      showScreen('play');
      $('#h-level').textContent = v.level;
      const hp = Math.max(0, (v.health / v.maxHealth) * 100);
      $('#h-health').style.width = hp + '%';
      $('#h-health-val').textContent = Math.round(hp) + '%';
      document.body.classList.toggle('low-health', hp <= 30);
      $('#h-progress').style.width = Math.min(100, (v.progress / Math.max(1, v.target)) * 100) + '%';
      $('#h-progress-val').textContent = v.progress + ' / ' + v.target;
      const board = $('#h-board'); board.innerHTML = '';
      const active = [];
      for (const p of v.players) {
        const li = document.createElement('li');
        li.className = 'pcard' + (p.connected ? '' : ' off') + (p.event ? ' ev ev-' + p.event : '');
        const nm = document.createElement('div'); nm.className = 'pname'; nm.textContent = p.name;
        const st = document.createElement('div'); st.className = 'pstat';
        st.textContent = p.connected ? `✔ ${p.stats.completed} végrehajtva` : 'lecsatlakozott…';
        li.appendChild(nm); li.appendChild(st);
        if (p.event) {
          const ev = document.createElement('div'); ev.className = 'pevent';
          ev.textContent = (EVENT_ICONS[p.event] || '⚠') + ' ' + (eventNames[p.event] || p.event);
          li.appendChild(ev);
          active.push(p);
        } else if (p.eventResult) {
          const ev = document.createElement('div'); ev.className = 'pevent ' + p.eventResult;
          ev.textContent = p.eventResult === 'cleared' ? '✔ Elhárította' : '✘ Nem sikerült';
          li.appendChild(ev);
        }
        board.appendChild(li);
      }
      board.dataset.count = v.players.length;
      const alert = $('#h-alert');
      alert.classList.toggle('team', !!v.teamEvent);
      if (v.teamEvent) {
        const t = v.teamEvent;
        const line = (cls, text) => { const d = document.createElement('div'); d.className = cls; d.textContent = text; return d; };
        alert.replaceChildren(
          line('ha-title', (EVENT_ICONS[t.type] || '⚠') + ' ' + t.title),
          line('ha-sub', `MINDENKI egyszerre! ${t.cleared} / ${t.total} telefon elhárította – addig áll az óra`));
        alert.classList.remove('hidden');
      } else if (active.length) {
        const types = [...new Set(active.map((p) => p.event))];
        alert.innerHTML = '';
        for (const t of types) {
          const d = document.createElement('div');
          d.textContent = (EVENT_ICONS[t] || '⚠') + ' ' + String(eventNames[t] || t).replace(/[!.]+$/, '') + ' – ' + active.filter((p) => p.event === t).map((p) => p.name).join(', ');
          alert.appendChild(d);
        }
        alert.classList.remove('hidden');
      } else alert.classList.add('hidden');
      const feed = $('#h-feed'); feed.innerHTML = '';
      (v.feed || []).forEach((f) => { const li = document.createElement('li'); li.textContent = f.text; feed.appendChild(li); });
      $('#hs-done').textContent = v.stats.completed;
      $('#hs-failed').textContent = v.stats.failed;
      $('#hs-events').textContent = v.stats.disasters;
      $('#hs-cleared').textContent = v.stats.eventsCleared + ' / ' + v.stats.eventsStarted;
    } else if (v.state === 'interlevel') {
      showScreen('inter');
      $('#hi-level').textContent = v.level;
      $('#hi-msg').textContent = v.message;
      const ul = $('#hi-players'); ul.innerHTML = '';
      v.players.filter((p) => p.connected).forEach((p) => { const li = chip(p, p.ready ? ' ready' : ''); li.textContent = (p.ready ? '✔ ' : '… ') + p.name; ul.appendChild(li); });
    } else if (v.state === 'gameover') {
      showScreen('over');
      $('#ho-msg').textContent = v.message;
      $('#ho-level').textContent = v.level;
      $('#ho-done').textContent = v.stats.completed;
      $('#ho-cleared').textContent = v.stats.eventsCleared + '/' + v.stats.eventsStarted;
      $('#ho-time').textContent = fmtTime(v.duration);
      const ol = $('#ho-rank'); ol.innerHTML = '';
      [...v.players].sort((a, b) => b.stats.completed - a.stats.completed).forEach((p) => {
        const li = document.createElement('li');
        const n = document.createElement('span'); n.className = 'rn'; n.textContent = p.name;
        const s = document.createElement('span'); s.className = 'rs'; s.textContent = p.stats.completed + ' parancs';
        li.appendChild(n); li.appendChild(s); ol.appendChild(li);
      });
    }
  });

  window.__nerHost = { get view() { return view; }, socket };
})();
