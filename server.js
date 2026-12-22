'use strict';
// NER-team szerver: express + socket.io, QR-kód, LAN-cím.

const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const { loadContent } = require('./src/content');
const { Game } = require('./src/game');
const { pickLanIp, listCandidates } = require('./src/net');

function numEnv(name, def) {
  const v = process.env[name];
  if (v === undefined || v === '') return def;
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}

function createServer({ port = numEnv('PORT', 3000), host = '0.0.0.0', contentDir, gameOptions = {}, debug = process.env.NER_DEBUG === '1', quiet = false } = {}) {
  contentDir = contentDir || process.env.CONTENT_DIR || path.join(__dirname, 'content');
  const content = loadContent(contentDir);
  const log = (...a) => { if (!quiet) console.log(...a); };
  for (const p of content.problems) {
    if (p.level === 'error') log('  [tartalom HIBA] ' + p.msg);
  }
  const warnCount = content.problems.filter((p) => p.level === 'warn').length;
  if (warnCount) log(`  [tartalom] ${warnCount} figyelmeztetés – részletek: npm run validate-content`);

  const envOpts = {};
  const map = { NER_FIXED_TARGET: 'fixedTarget', NER_TARGET_SCALE: 'targetScale', NER_CMD_TIME_SCALE: 'cmdTimeScale', NER_EVENT_RATE: 'eventRate', NER_TIMEOUT_DAMAGE: 'timeoutDamage', NER_FIRST_EVENT_DELAY: 'firstEventDelay' };
  for (const [k, o] of Object.entries(map)) { const v = numEnv(k, undefined); if (v !== undefined) envOpts[o] = v; }
  const game = new Game({ content, options: { ...envOpts, ...gameOptions } });

  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, { pingInterval: 10000, pingTimeout: 8000, serveClient: true });

  let lanIp = pickLanIp();
  let actualPort = port;
  const joinUrl = () => `http://${lanIp}:${actualPort}/join`;

  app.disable('x-powered-by');
  app.use((req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'host.html')));
  app.get('/join', (req, res) => res.sendFile(path.join(__dirname, 'public', 'phone.html')));
  app.get('/qr.svg', async (req, res) => {
    try {
      const svg = await QRCode.toString(joinUrl(), { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#14161c', light: '#ffffff' } });
      res.type('image/svg+xml').send(svg);
    } catch (e) { res.status(500).send('QR hiba'); }
  });
  app.get('/api/info', (req, res) => res.json({ joinUrl: joinUrl(), lanIp, port: actualPort, candidates: listCandidates().map((c) => c.address), texts: content.texts, events: content.events, debug }));
  app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

  const sockets = new Map(); // playerId -> Set(socket)
  const hosts = new Set();

  function addSock(pid, s) { if (!sockets.has(pid)) sockets.set(pid, new Set()); sockets.get(pid).add(s); }
  function delSock(pid, s) { const set = sockets.get(pid); if (!set) return 0; set.delete(s); if (!set.size) sockets.delete(pid); return set.size; }

  let scheduled = false;
  function broadcast() {
    if (scheduled) return;
    scheduled = true;
    setImmediate(() => {
      scheduled = false;
      const now = Date.now();
      for (const [pid, set] of sockets) {
        const v = game.viewFor(pid, now);
        for (const s of set) {
          if (v) s.emit('state', v);
          else { s.emit('kicked', { reason: 'Kikerültél a játékból. Csatlakozz újra!' }); }
        }
        if (!v) sockets.delete(pid);
      }
      const hv = { ...game.hostView(now), joinUrl: joinUrl() };
      for (const h of hosts) h.emit('host:state', hv);
    });
  }
  game.on('change', broadcast);
  game.on('fx', (fx) => {
    const set = sockets.get(fx.playerId);
    if (set) for (const s of set) s.emit('fx', fx);
    for (const h of hosts) h.emit('host:fx', fx);
  });

  io.on('connection', (socket) => {
    let playerId = null;
    let isHost = false;

    socket.on('host:hello', (_, ack) => {
      isHost = true; hosts.add(socket);
      if (typeof ack === 'function') ack({ ok: true });
      broadcast();
    });
    socket.on('host:start', (opts, ack) => {
      if (!isHost) return;
      const r = game.start(Date.now(), { solo: !!(opts && opts.solo) });
      if (typeof ack === 'function') ack(r);
    });
    socket.on('host:continue', () => { if (isHost) game.forceContinue(Date.now()); });
    socket.on('host:newgame', () => { if (isHost && game.state === 'gameover') game.newGame(); });
    socket.on('host:kick', (d) => { if (isHost && d && game.state === 'lobby') game.leave(d.id); });

    socket.on('join', (d, ack) => {
      d = d || {};
      const r = game.join(d.name, d.token, Date.now());
      if (!r.ok) { if (typeof ack === 'function') ack({ ok: false, error: r.error, code: r.code }); return; }
      if (playerId && playerId !== r.player.id) delSock(playerId, socket);
      playerId = r.player.id;
      addSock(playerId, socket);
      if (typeof ack === 'function') ack({ ok: true, token: r.player.token, id: r.player.id, name: r.player.name, reconnected: r.reconnected });
      broadcast();
    });
    socket.on('action', (d) => {
      if (!playerId || !d) return;
      game.action(playerId, String(d.controlId), d.value, Date.now());
    });
    socket.on('ready', () => { if (playerId) game.ready(playerId, Date.now()); });
    socket.on('event:clear', (d) => { if (playerId) game.clearEvent(playerId, d && d.eventId, Date.now()); });
    socket.on('newgame', () => { if (playerId && game.state === 'gameover') game.newGame(); });
    socket.on('leave', () => {
      if (!playerId) return;
      const pid = playerId; playerId = null; delSock(pid, socket);
      game.leave(pid, Date.now());
      socket.emit('left');
    });

    if (debug) {
      socket.on('debug:event', (d) => {
        const p = d && game.players.get(d.playerId);
        if (p) game.startEvent(p.id, d.type, Date.now(), d.duration);
      });
      socket.on('debug:teamevent', (d) => { if (d) game.startTeamEvent(d.type, Date.now(), d.duration); });
      socket.on('debug:health', (d) => { if (d && typeof d.health === 'number') { game.health = d.health; game.changed(); } });
      socket.on('debug:progress', () => { if (game.state === 'playing') { game.progress = Math.max(0, game.target - 1); game.changed(); } });
      socket.on('debug:complete', () => { if (game.state === 'playing') { game.levelComplete(Date.now()); game.changed(); } });
      socket.on('debug:gameover', () => { if (game.state === 'playing') { game.health = 0; game.gameOver(Date.now()); game.changed(); } });
      socket.on('debug:level', (d) => { const l = d && Number(d.level); if (l >= 1 && (game.state === 'playing' || game.state === 'interlevel')) game.startLevel(l, Date.now()); });
      socket.on('debug:options', (d) => {
        if (!d || typeof d !== 'object') return;
        Object.assign(game.opts, d);
        if (d.eventRate === 0) game.nextEventAt = Infinity;
        if ('cmdTimeScale' in d) {
          const now = Date.now();
          for (const p of game.connectedPlayers) if (p.command) { const c = game.controlsById.get(p.command.controlId); p.command.duration = game.cmdDuration(game.level, c && c.type); p.command.expiresAt = now + p.command.duration; }
          game.changed();
        }
      });
      socket.on('debug:panel', (d) => { if (d) game.forcePanel(d.playerId, d.controlIds, Date.now()); });
      socket.on('debug:command', (d, ack) => {
        const cmd = d ? game.forceCommand(d.playerId, d.controlId, d.value, Date.now()) : null;
        if (typeof ack === 'function') ack(cmd ? { id: cmd.id, text: cmd.text, value: cmd.value } : null);
      });
      socket.on('debug:dump', (_, ack) => {
        if (typeof ack !== 'function') return;
        ack({ state: game.state, owner: Object.fromEntries(game.owner), controlState: Object.fromEntries(game.controlState), players: game.playerList.map((p) => ({ id: p.id, name: p.name, panel: p.panel, command: p.command, event: p.event })) });
      });
    }

    socket.on('disconnect', () => {
      if (isHost) hosts.delete(socket);
      if (playerId) {
        const left = delSock(playerId, socket);
        if (!left) game.setConnected(playerId, false, Date.now());
      }
    });
  });

  const tick = setInterval(() => game.tick(Date.now()), 200);

  function listen() {
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        actualPort = server.address().port;
        resolve({ port: actualPort, lanIp, joinUrl: joinUrl() });
      });
    });
  }
  function close() {
    clearInterval(tick);
    io.close();
    return new Promise((r) => server.close(() => r()));
  }
  return { app, server, io, game, content, listen, close, joinUrl, setLanIp: (ip) => { lanIp = ip; } };
}

module.exports = { createServer };

if (require.main === module) {
  const srv = createServer();
  srv.listen().then(async ({ port, lanIp, joinUrl }) => {
    const qr = await QRCode.toString(joinUrl, { type: 'terminal', small: true });
    const others = listCandidates().map((c) => c.address).filter((a) => a !== lanIp);
    console.log('');
    console.log('  ███ NER-team szerver fut ███');
    console.log('');
    console.log(`  Kivetítő (ezen a gépen):   http://localhost:${port}/`);
    console.log(`  Telefonok (azonos Wi-Fi):  ${joinUrl}`);
    if (others.length) console.log(`  Más lehetséges címek: ${others.join(', ')}  (váltás: HOST_IP=<cím> npm start)`);
    console.log('');
    console.log(qr);
    console.log('  Ha a telefon nem éri el: engedélyezd a Node.js bejövő kapcsolatait a tűzfalon.');
    console.log('  Leállítás: Ctrl+C');
  }).catch((e) => {
    if (e.code === 'EADDRINUSE') console.error(`A(z) ${e.port || ''} port foglalt. Próbáld: PORT=3001 npm start`);
    else console.error(e);
    process.exit(1);
  });
}
