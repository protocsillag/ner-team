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
  // Linux: rendszer-Chrome; macOS / Windows: telepített Google Chrome; végül a Playwright saját Chromiuma
  const linuxChrome = '/usr/bin/google-chrome';
  if (fs.existsSync(linuxChrome)) return chromium.launch({ ...opts, executablePath: linuxChrome });
  try { return await chromium.launch({ ...opts, channel: 'chrome' }); } catch (e) { return chromium.launch(opts); }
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

async function touchPath(page, pts, delay = 0, holdMs = 0) {
  const cdp = await page.context().newCDPSession(page);
  const tp = (p) => [{ x: p.x, y: p.y, id: 1, radiusX: 8, radiusY: 8, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(pts[0]) });
  for (let i = 1; i < pts.length; i++) { if (delay) await sleep(delay); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(pts[i]) }); }
  if (holdMs) await sleep(holdMs);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

async function mousePath(page, pts, delay = 0, holdMs = 0) {
  await page.mouse.move(pts[0].x, pts[0].y);
  await page.mouse.down();
  for (let i = 1; i < pts.length; i++) { if (delay) await sleep(delay); await page.mouse.move(pts[i].x, pts[i].y); }
  if (holdMs) await sleep(holdMs);
  await page.mouse.up();
}

/** Húzás pontsoron át. delay: várakozás lépésenként (lassú húzás), holdMs: megállás elengedés előtt. */
async function dragPath(page, pts, touch, delay = 0, holdMs = 0) { return touch ? touchPath(page, pts, delay, holdMs) : mousePath(page, pts, delay, holdMs); }

const SWEEP = 240;
const dialAngle = (i, n) => (n <= 1 ? 0 : -SWEEP / 2 + (i * SWEEP) / (n - 1));

const MOMENTARY = ['button', 'choice', 'hold', 'swipe', 'tapcount', 'drag', 'sign', 'crank', 'keypad'];
const center = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
async function boxOf(page, sel) { const e = await page.$(sel); if (!e) throw new Error('nincs elem: ' + sel); const b = await e.boundingBox(); if (!b) throw new Error('nem látható: ' + sel); return b; }
async function tapSel(page, sel, touch) {
  const p = center(await boxOf(page, sel));
  if (touch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y);
}
const lerp = (a, b, n) => { const pts = []; for (let k = 0; k <= n; k++) pts.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }); return pts; };

/**
 * Pillanatnyi vezérlő mozdulata. value: a parancs értéke (index vagy null).
 * opts.wrong: szándékosan rossz mozdulat (más opció / más darabszám / más kód / rossz irány).
 * opts.partial: félbehagyott mozdulat (tartás idő előtt elengedve, túl rövid aláírás / tekerés).
 */
async function gesture(page, ctrl, value, { touch = false, wrong = false, partial = false, confirm = true } = {}) {
  const sel = `[data-control-id="${ctrl.id}"]`;
  const n = ctrl.values ? ctrl.values.length : 0;
  const idx = ctrl.values ? (wrong ? (value + 1) % n : value) : null;
  switch (ctrl.type) {
    case 'button': await tapSel(page, `${sel} .push`, touch); return true;
    case 'choice':
      if (ctrl.layout === 'map') {
        const labs = await page.$$(`${sel} .hu-lab`);
        const p = center(await labs[idx].boundingBox());
        if (touch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y);
      } else await tapSel(page, `${sel} .opt[data-i="${idx}"]`, touch);
      return true;
    case 'hold': {
      const p = center(await boxOf(page, `${sel} .hold-btn`));
      const ms = partial ? (ctrl.ms || 1800) * 0.4 : (ctrl.ms || 1800) + 250;
      await dragPath(page, [p], touch, 0, ms);
      return true;
    }
    case 'swipe': {
      const b = await boxOf(page, `${sel} .swipe-pad`);
      const dirs = ctrl.dirs;
      let dir = dirs[ctrl.values ? idx : 0];
      if (wrong && !ctrl.values) dir = { up: 'down', down: 'up', left: 'right', right: 'left' }[dir];
      const f = partial ? 0.1 : 0.42;
      const d = { up: [0, -b.height * f], down: [0, b.height * f], left: [-b.width * f, 0], right: [b.width * f, 0] }[dir];
      const c = center(b);
      await dragPath(page, lerp(c, { x: c.x + d[0], y: c.y + d[1] }, 6), touch, 15);
      return true;
    }
    case 'tapcount': {
      const k = Number(ctrl.values[idx]);
      const p = center(await boxOf(page, `${sel} .tap-btn`));
      for (let i = 0; i < k; i++) { if (touch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y); await sleep(110); }
      if (confirm) await tapSel(page, `${sel} .tap-count`, touch); // „Kész” gomb; nélküle 2 mp után magától küldi
      return true;
    }
    case 'drag': {
      const a = center(await boxOf(page, `${sel} .drag-home`)); // nem a tárgy: az az előző dobás után még visszafelé csúszhat
      const t = center(await boxOf(page, `${sel} .drop[data-i="${idx}"]`));
      await dragPath(page, lerp(a, t, 10), touch, 20, 80);
      return true;
    }
    case 'sign': {
      const b = await boxOf(page, `${sel} .sign-pad`);
      const pts = [];
      const passes = partial ? 1 : 3;
      const x0 = b.x + 10; const x1 = b.x + b.width - 10;
      const w = partial ? (x1 - x0) * 0.3 : x1 - x0;
      for (let p = 0; p < passes; p++) {
        for (let k = 0; k <= 14; k++) {
          const t = k / 14;
          const x = p % 2 ? x0 + w * (1 - t) : x0 + w * t;
          pts.push({ x, y: b.y + b.height * (0.45 + 0.18 * Math.sin(k * 1.3 + p)) });
        }
      }
      await dragPath(page, pts, touch, 8);
      return true;
    }
    case 'crank': {
      const b = await boxOf(page, `${sel} .crank-wheel`);
      const c = center(b); const r = b.width * 0.36;
      const turns = partial ? 0.5 : Number(ctrl.values[idx]);
      const total = 360 * turns + (partial ? 0 : 20);
      const pts = [];
      for (let a = -90; a <= -90 + total; a += 20) pts.push({ x: c.x + r * Math.cos((a * Math.PI) / 180), y: c.y + r * Math.sin((a * Math.PI) / 180) });
      await dragPath(page, pts, touch, 6);
      return true;
    }
    case 'keypad': {
      const code = ctrl.values[idx].replace(/[^0-9]/g, '');
      for (const d of code) { await tapSel(page, `${sel} .kp-key[data-d="${d}"]`, touch); await sleep(60); }
      return true;
    }
    default: return false;
  }
}

/** Egy vezérlő működtetése valódi UI-interakcióval. Visszaadja, hogy történt-e mozdulat. */
async function operate(page, ctrl, value, { touch = false } = {}) {
  const sel = `[data-control-id="${ctrl.id}"]`;
  const card = await page.$(sel);
  if (!card) return false;
  if (MOMENTARY.includes(ctrl.type)) return gesture(page, ctrl, value, { touch });
  const cur = await card.getAttribute('data-value');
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
    const ids = ['ov-osszefogas', 'ov-tisza', 'ov-eu', 'ov-pride'];
    for (const id of ids) { const e = document.getElementById(id); if (e && !e.classList.contains('hidden') && !e.classList.contains('clearing')) return id; }
    return null;
  });
}

/** A legfelső (megfogható) tüntetőtábla adatai, vagy null, ha nincs több. */
async function topSign(page) {
  return page.evaluate(() => {
    const ov = document.getElementById('ov-osszefogas');
    const or = ov.getBoundingClientRect();
    const signs = [...ov.querySelectorAll('.sign:not(.gone)')];
    for (const s of signs.reverse()) {
      const b = s.querySelector('.board').getBoundingClientRect();
      const x = b.left + b.width / 2; const y = b.top + b.height / 2;
      const hit = document.elementFromPoint(x, y);
      if (hit && hit.closest('.sign') === s) return { x, y, left: signs.length, ov: { left: or.left, right: or.right, top: or.top, bottom: or.bottom } };
    }
    return signs.length ? { x: null, left: signs.length } : null;
  });
}
const signsLeft = (page) => page.$$eval('#ov-osszefogas .sign:not(.gone)', (l) => l.length);

/**
 * Egy tábla eltávolítása valódi húzással.
 * mode: 'fling' = gyors pöccintés a közelebbi oldal felé; 'drag' = lassú húzás a képernyő szélén túlra;
 * 'short' = lassú, rövid húzás a pulton belül (ettől NEM szabad eltűnnie).
 */
async function flingSign(page, { touch = false, mode = 'fling' } = {}) {
  const t = await topSign(page);
  if (!t || t.x == null) return false;
  const vw = page.viewportSize().width;
  const dir = t.x < (t.ov.left + t.ov.right) / 2 ? -1 : 1;
  const pts = [{ x: t.x, y: t.y }];
  if (mode === 'fling') {
    for (let k = 1; k <= 5; k++) pts.push({ x: t.x + dir * 30 * k, y: t.y - 6 * k });
    await dragPath(page, pts, touch);
  } else if (mode === 'drag') {
    const edge = dir < 0 ? 1 : vw - 1;
    const n = Math.max(4, Math.ceil(Math.abs(edge - t.x) / 15));
    for (let k = 1; k <= n; k++) pts.push({ x: t.x + ((edge - t.x) * k) / n, y: t.y });
    await dragPath(page, pts, touch, 50, 150);
  } else {
    for (let k = 1; k <= 4; k++) pts.push({ x: t.x + dir * 10 * k, y: t.y + 5 * k });
    await dragPath(page, pts, touch, 60, 150);
  }
  return true;
}

/** Minden tábla lesöprése. Visszaadja a mozdulatok számát. */
async function flingAll(page, { touch = false, mode = 'fling' } = {}) {
  let n = 0;
  for (let k = 0; k < 20; k++) {
    if (!(await signsLeft(page))) break;
    if (await flingSign(page, { touch: touch === 'alt' ? k % 2 === 0 : touch, mode })) n++;
    else await sleep(50);
    await sleep(30);
  }
  return n;
}

/** EU-csillagok állapota: [{ n, x, y, done }] a számuk sorrendjében. */
async function euStars(page) {
  return page.$$eval('#ov-eu .eu-star', (l) => l.map((b) => { const r = b.getBoundingClientRect(); return { n: Number(b.dataset.n), x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, done: b.classList.contains('done') }; }).sort((a, b) => a.n - b.n));
}

async function tapAt(page, x, y, touch) {
  if (touch) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
}

/** A mérföldkövek megkoppintása sorrendben (a még nem teljesítettektől). */
async function tapStars(page, { touch = true, upTo = 99 } = {}) {
  const stars = await euStars(page);
  for (const s of stars) {
    if (s.done || s.n > upTo) continue;
    await tapAt(page, s.x, s.y, touch);
    await sleep(40);
  }
}

async function wipe(page, { touch = true } = {}) {
  const el = await page.$('#ov-tisza canvas');
  const b = el && await el.boundingBox();
  if (!b) return; // közben eltűnt (pl. szintváltás)
  const rows = 9;
  const pts = [];
  for (let r = 0; r <= rows; r++) {
    const y = b.y + 10 + ((b.height - 20) * r) / rows;
    const xs = r % 2 ? [b.x + b.width - 8, b.x + 8] : [b.x + 8, b.x + b.width - 8];
    for (let k = 0; k <= 10; k++) pts.push({ x: xs[0] + ((xs[1] - xs[0]) * k) / 10, y });
  }
  await dragPath(page, pts, touch);
}

/** A Pride-felvonulók adatai (a pulton belül láthatók közül a még le nem pecsételtek). */
async function marchers(page) {
  return page.evaluate(() => {
    const or = document.getElementById('ov-pride').getBoundingClientRect();
    return [...document.querySelectorAll('#ov-pride .marcher:not(.stamped)')].map((m) => { const r = m.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, right: or.right - r.right, visible: r.left + r.width / 2 > or.left + 4 && r.left + r.width / 2 < or.right - 12 }; });
  });
}

/** Felvonulók lepecsételése (mindig a jobb szélhez legközelebbit). max: legfeljebb ennyit. */
async function stampMarchers(page, { touch = true, max = 99 } = {}) {
  let n = 0;
  const t0 = Date.now();
  while (n < max && Date.now() - t0 < 12000) {
    const all = await marchers(page);
    if (!all.length) break;
    const m = all.filter((x) => x.visible).sort((a, b) => a.right - b.right)[0];
    if (!m) { await sleep(60); continue; }
    await tapAt(page, m.x + 2, m.y, touch);
    if ((await marchers(page)).length < all.length) n++;
  }
  return n;
}

async function clearOwnEvent(page) {
  const ov = await activeOverlay(page);
  if (ov === 'ov-osszefogas') { await flingAll(page, { touch: 'alt' }); return ov; }
  if (ov === 'ov-eu') { await tapStars(page, { touch: true }); return ov; }
  if (ov === 'ov-tisza') { await wipe(page, { touch: true }); return ov; }
  if (ov === 'ov-pride') { await stampMarchers(page, { touch: true }); return ov; }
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
  const stats = { solved: 0, ops: 0, cleared: 0, readies: 0, unknown: 0, transitions: 0, errors: [] };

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
        if (ov) { await locks[i].run(() => clearOwnEvent(page)); stats.cleared++; await sleep(300); continue; }
        const cmd = await page.$eval('#cmd-text', (e) => ({ text: e.textContent, id: e.dataset.cmdId || '' }));
        if (!cmd.id || cmd.id === lastDone) { await sleep(120); continue; }
        const m = byText.get(cmd.text);
        if (!m) { stats.unknown++; await sleep(200); continue; }
        const j = await findPhone(m.id);
        if (j < 0) { await sleep(150); continue; }
        const target = phones[j];
        const tov = await activeOverlay(target);
        if (tov) { await sleep(200); continue; } // a gazdája majd elhárítja
        const ctrl = byId.get(m.id);
        opCount++;
        const did = await locks[j].run(() => operate(target, ctrl, m.value, { touch: opCount % 2 === 0 }));
        if (did) stats.ops++;
        lastDone = cmd.id;
        // várunk, hogy a parancs lecserélődjön
        const t0 = Date.now();
        while (running && Date.now() - t0 < 4000) {
          const id = await page.$eval('#cmd-text', (e) => e.dataset.cmdId || '').catch(() => '');
          if (id !== cmd.id) { stats.solved++; break; }
          await sleep(100);
        }
      } catch (e) {
        if (running) {
          // szintváltás / katasztrófa közben eltűnő vezérlő: várt eset, nem hiba
          if (/^(nincs elem|nem látható)|Cannot read properties of null|not attached|Timeout \d+ms/.test(String(e.message).replace(/^\S+: (?=Timeout)/, ''))) { stats.transitions++; await sleep(200); continue; }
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

module.exports = { gesture, MOMENTARY, dragPath, ROOT, sleep, log, startServer, launchBrowser, openHost, openPhone, joinPhone, hostView, phoneView, waitFor, assert, operate, tapDial, activeOverlay, topSign, signsLeft, flingSign, flingAll, euStars, tapAt, tapStars, marchers, stampMarchers, tapSel, wipe, clearOwnEvent, createBots, ensureDir, dialAngle };
