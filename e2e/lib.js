'use strict';
// E2E segédfüggvények: szerver indítása, böngésző, telefonok, "emberi" botok valódi UI-interakciókkal.
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const { loadContent, commandTexts } = require('../src/content');

const ROOT = path.join(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function log(...a) { console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a); }

async function startServer({ contentDir, env = {} } = {}) {
  const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    cwd: ROOT,
    env: { ...process.env, PORT: '0', HOST_IP: '127.0.0.1', NER_DEBUG: '1', CONTENT_DIR: contentDir || path.join(ROOT, 'content'), ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  const port = await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('A szerver nem indult el:\n' + out)), 15000);
    const onData = (d) => {
      out += d.toString();
      const m = out.match(/http:\/\/localhost:(\d+)\//);
      if (m) { clearTimeout(to); resolve(Number(m[1])); }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', (d) => { out += d.toString(); });
    child.on('exit', (c) => reject(new Error('A szerver kilépett: ' + c + '\n' + out)));
  });
  return { child, port, base: `http://127.0.0.1:${port}`, output: () => out, stop: () => new Promise((r) => { child.once('exit', r); child.kill('SIGTERM'); setTimeout(r, 2000); }) };
}

async function launchBrowser() {
  const opts = { headless: true, args: ['--autoplay-policy=no-user-gesture-required'] };
  try { return await chromium.launch({ ...opts, executablePath: '/usr/bin/google-chrome' }); } catch (e) {
    try { return await chromium.launch({ ...opts, channel: 'chrome' }); } catch (e2) { return chromium.launch(opts); }
  }
}

function trackErrors(page, label, errors) {
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_CONNECTION_REFUSED|WebSocket/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
}

async function openHost(browser, base, { solo = false, errors = [], viewport = { width: 1366, height: 768 }, dpr = 1 } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, locale: 'hu-HU' });
  const page = await ctx.newPage();
  trackErrors(page, 'host', errors);
  await page.goto(base + '/' + (solo ? '?solo=1' : ''));
  await page.waitForFunction(() => window.__nerHost && window.__nerHost.view);
  return page;
}

async function openPhone(browser, base, { errors = [], viewport = { width: 390, height: 844 }, dpr = 1, label = 'phone' } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, isMobile: true, hasTouch: true, locale: 'hu-HU',
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0 Mobile Safari/537.36' });
  const page = await ctx.newPage();
  trackErrors(page, label, errors);
  await page.goto(base + '/join');
  await page.waitForSelector('#scr-join.active');
  return page;
}

async function joinPhone(page, name) {
  await page.fill('#name', name);
  await page.click('#join-btn');
  await page.waitForSelector('#scr-lobby.active', { timeout: 10000 });
}

const hostView = (host) => host.evaluate(() => window.__nerHost.view);
const phoneView = (p) => p.evaluate(() => window.__ner.view);

async function waitFor(fn, { timeout = 30000, interval = 150, msg = 'feltétel' } = {}) {
  const t0 = Date.now();
  for (;;) {
    const r = await fn();
    if (r) return r;
    if (Date.now() - t0 > timeout) throw new Error('Időtúllépés: ' + msg);
    await sleep(interval);
  }
}

function assert(cond, msg) { if (!cond) throw new Error('Sikertelen ellenőrzés: ' + msg); }

// ---------- UI-interakciók ----------
class Lock { constructor() { this.p = Promise.resolve(); } run(fn) { const r = this.p.then(fn, fn); this.p = r.catch(() => {}); return r; } }

async function touchPath(page, pts) {
  const cdp = await page.context().newCDPSession(page);
  const tp = (p) => [{ x: p.x, y: p.y, id: 1, radiusX: 8, radiusY: 8, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(pts[0]) });
  for (let i = 1; i < pts.length; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(pts[i]) }); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

async function mousePath(page, pts) {
  await page.mouse.move(pts[0].x, pts[0].y);
  await page.mouse.down();
  for (let i = 1; i < pts.length; i++) await page.mouse.move(pts[i].x, pts[i].y);
  await page.mouse.up();
}

async function dragPath(page, pts, touch) { return touch ? touchPath(page, pts) : mousePath(page, pts); }

const SWEEP = 240;
const dialAngle = (i, n) => (n <= 1 ? 0 : -SWEEP / 2 + (i * SWEEP) / (n - 1));

/** Egy vezérlő működtetése valódi UI-interakcióval. Visszaadja, hogy történt-e mozdulat. */
async function operate(page, ctrl, value, { touch = false } = {}) {
  const sel = `[data-control-id="${ctrl.id}"]`;
  const card = await page.$(sel);
  if (!card) return false;
  const cur = await card.getAttribute('data-value');
  if (ctrl.type === 'button') { await page.click(`${sel} .push`, { timeout: 3000 }); return true; }
  if (ctrl.type === 'toggle') {
    if ((value ? '1' : '0') === cur) return false;
    if (touch) { const b = await (await page.$(`${sel} .toggle`)).boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); }
    else await page.click(`${sel} .toggle`, { timeout: 3000 });
    return true;
  }
  const n = ctrl.values.length;
  const from = Number(cur);
  if (from === value) return false;
  if (ctrl.type === 'dial') {
    const b = await (await page.$(`${sel} .knob-zone`)).boundingBox();
    const cx = b.x + b.width / 2; const cy = b.y + b.height / 2; const r = b.width * 0.36;
    const a0 = dialAngle(from, n); const a1 = dialAngle(value, n);
    const pts = [];
    const steps = 8;
    for (let k = 0; k <= steps; k++) {
      const a = ((a0 + ((a1 - a0) * k) / steps) * Math.PI) / 180;
      pts.push({ x: cx + Math.sin(a) * r, y: cy - Math.cos(a) * r });
    }
    // a mozgás elején húzunk egy kicsit, hogy "húzás"-nak ismerje fel (ne koppintásnak)
    pts.splice(1, 0, { x: pts[0].x + 12 * Math.cos((a0 * Math.PI) / 180), y: pts[0].y + 12 * Math.sin((a0 * Math.PI) / 180) });
    await dragPath(page, pts, touch);
    return true;
  }
  if (ctrl.type === 'slider') {
    const b = await (await page.$(`${sel} .slider`)).boundingBox();
    const tz = await (await page.$(`${sel} .track-zone`)).boundingBox();
    const x = tz.x + tz.width / 2;
    const yOf = (i) => b.y + (((n - 1 - i) + 0.5) / n) * b.height;
    const pts = [];
    const steps = 6;
    for (let k = 0; k <= steps; k++) pts.push({ x, y: yOf(from) + ((yOf(value) - yOf(from)) * k) / steps });
    await dragPath(page, pts, touch);
    return true;
  }
  return false;
}

/** Koppintással léptetés a tekerőn (tap-to-step tartalék). */
async function tapDial(page, id) {
  const b = await (await page.$(`[data-control-id="${id}"] .knob-zone`)).boundingBox();
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
}

async function activeOverlay(page) {
  return page.evaluate(() => {
    const ids = ['ov-osszefogas', 'ov-tisza', 'ov-eu'];
    for (const id of ids) { const e = document.getElementById(id); if (e && !e.classList.contains('hidden') && !e.classList.contains('clearing')) return id; }
    return null;
  });
}

async function tapOverlay(page, times = 10) {
  const b = await (await page.$('#ov-osszefogas')).boundingBox();
  for (let i = 0; i < times; i++) {
    await page.touchscreen.tap(b.x + 30 + ((i * 37) % (b.width - 60)), b.y + 30 + ((i * 53) % (b.height - 60)));
    await sleep(40);
  }
}

async function shakePhone(page, shakes = 6) {
  await page.evaluate(async (n) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    for (let i = 0; i < n; i++) {
      const s = i % 2 ? -1 : 1;
      window.dispatchEvent(new DeviceMotionEvent('devicemotion', {
        acceleration: { x: 22 * s, y: 6, z: 3 },
        accelerationIncludingGravity: { x: 22 * s, y: 15.8, z: 3 },
        rotationRate: { alpha: 0, beta: 0, gamma: 0 }, interval: 16,
      }));
      await sleep(200);
    }
  }, shakes);
}

async function wipe(page, { touch = true } = {}) {
  const b = await (await page.$('#ov-tisza canvas')).boundingBox();
  const rows = 9;
  const pts = [];
  for (let r = 0; r <= rows; r++) {
    const y = b.y + 10 + ((b.height - 20) * r) / rows;
    const xs = r % 2 ? [b.x + b.width - 8, b.x + 8] : [b.x + 8, b.x + b.width - 8];
    for (let k = 0; k <= 10; k++) pts.push({ x: xs[0] + ((xs[1] - xs[0]) * k) / 10, y });
  }
  await dragPath(page, pts, touch);
}

async function clearOwnEvent(page) {
  const ov = await activeOverlay(page);
  if (ov === 'ov-osszefogas') { await tapOverlay(page, 11); return ov; }
  if (ov === 'ov-tisza') { await wipe(page, { touch: true }); return ov; }
  return ov;
}

/** Botok: mindegyik telefon elolvassa a parancsát, megkeresi, melyik telefonon van a vezérlő, és ott működteti. */
function createBots(phones, contentDir) {
  const content = loadContent(contentDir);
  const byText = new Map();
  const byId = new Map(content.controls.map((c) => [c.id, c]));
  for (const c of content.controls) for (const t of commandTexts(c)) byText.set(t.text, { id: c.id, value: t.value });
  const locks = phones.map(() => new Lock());
  let running = false;
  const stats = { solved: 0, ops: 0, cleared: 0, readies: 0, unknown: 0, errors: [] };

  async function findPhone(id) {
    for (let i = 0; i < phones.length; i++) {
      if (await phones[i].$(`[data-control-id="${id}"]`)) return i;
    }
    return -1;
  }

  async function botLoop(i) {
    const page = phones[i];
    let lastDone = '';
    let opCount = 0;
    while (running) {
      try {
        const screen = await page.evaluate(() => document.body.dataset.screen);
        if (screen === 'inter') {
          const dis = await page.$eval('#ready-btn', (b) => b.disabled);
          if (!dis) { await locks[i].run(() => page.click('#ready-btn')); stats.readies++; }
          await sleep(200); continue;
        }
        if (screen !== 'play') { await sleep(200); continue; }
        // saját katasztrófa elhárítása
        const ov = await activeOverlay(page);
        if (ov === 'ov-osszefogas' || ov === 'ov-tisza') { await locks[i].run(() => clearOwnEvent(page)); stats.cleared++; await sleep(300); continue; }
        const cmd = await page.$eval('#cmd-text', (e) => ({ text: e.textContent, id: e.dataset.cmdId || '' }));
        if (!cmd.id || cmd.id === lastDone) { await sleep(120); continue; }
        const m = byText.get(cmd.text);
        if (!m) { stats.unknown++; await sleep(200); continue; }
        const j = await findPhone(m.id);
        if (j < 0) { await sleep(150); continue; }
        const target = phones[j];
        const tov = await activeOverlay(target);
        if (tov === 'ov-osszefogas' || tov === 'ov-tisza') { await sleep(200); continue; } // a gazdája majd elhárítja
        const ctrl = byId.get(m.id);
        opCount++;
        const did = await locks[j].run(() => operate(target, ctrl, m.value, { touch: opCount % 2 === 0 }));
        if (did) stats.ops++;
        lastDone = cmd.id;
        // várunk, hogy a parancs lecserélődjön (EU-eljárásnál 1,5 mp késés is lehet)
        const t0 = Date.now();
        while (running && Date.now() - t0 < 4000) {
          const id = await page.$eval('#cmd-text', (e) => e.dataset.cmdId || '').catch(() => '');
          if (id !== cmd.id) { stats.solved++; break; }
          await sleep(100);
        }
      } catch (e) {
        if (running) {
          let ctx = '';
          try { ctx = await page.evaluate(() => document.body.dataset.screen + '/' + (document.body.dataset.event || '-')); } catch (_) {}
          stats.errors.push(String(e.message).split('\n')[0] + ' [' + ctx + ']');
          await sleep(300);
        }
      }
    }
  }

  let loops = [];
  return {
    stats,
    start() { if (running) return; running = true; loops = phones.map((_, i) => botLoop(i)); },
    async stop() { running = false; await Promise.all(loops); loops = []; },
    byText, byId,
  };
}

function ensureDir(d) { fs.mkdirSync(d, { recursive: true }); return d; }

module.exports = { dragPath, ROOT, sleep, log, startServer, launchBrowser, openHost, openPhone, joinPhone, hostView, phoneView, waitFor, assert, operate, tapDial, activeOverlay, tapOverlay, shakePhone, wipe, clearOwnEvent, createBots, ensureDir, dialAngle };
