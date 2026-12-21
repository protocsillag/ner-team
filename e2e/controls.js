#!/usr/bin/env node
'use strict';
// Minden vezérlő végigpróbálása valódi UI-mozdulattal: node e2e/controls.js [--content dir]
// Minden vezérlőre kiad egy parancsot (NER_DEBUG segédekkel), a másik telefonon működteti,
// és ellenőrzi, hogy teljesül. Típusonként érintéssel (CDP touch) ÉS egérrel is; a rossz
// értéket / félbehagyott mozdulatot is kipróbálja (nem teljesíthet, "Rossz!" jelzés).
const path = require('path');
const L = require('./lib');
const { sleep, log, assert, waitFor } = L;
const { loadContent, commandTexts } = require('../src/content');

function arg(name, def) { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; }

async function main() {
  const contentDir = path.resolve(arg('content', path.join(L.ROOT, 'content')));
  const { controls } = loadContent(contentDir);
  const t0 = Date.now();
  log(`Vezérlő-E2E: ${controls.length} vezérlő, tartalom: ${path.relative(L.ROOT, contentDir) || '.'}`);
  const srv = await L.startServer({ contentDir, env: { NER_EVENT_RATE: '0', NER_CMD_TIME_SCALE: '4', NER_FIXED_TARGET: '100000' } });
  const browser = await L.launchBrowser();
  const errors = [];
  const results = [];
  const ok = (m) => { results.push(m); log('  ✔ ' + m); };
  try {
    const host = await L.openHost(browser, srv.base, { errors });
    const vps = [{ width: 390, height: 844 }, { width: 360, height: 640 }];
    const phones = [];
    for (let i = 0; i < 2; i++) { const p = await L.openPhone(browser, srv.base, { errors, viewport: vps[i], label: 'p' + i }); await L.joinPhone(p, ['Viktor', 'Lőrinc'][i]); phones.push(p); }
    await host.click('#h-start');
    for (const p of phones) await p.waitForSelector('#scr-play.active');
    await host.evaluate(() => window.__nerHost.socket.emit('debug:level', { level: 3 }));
    await waitFor(async () => (await L.phoneView(phones[0])).panel.length === 6, { msg: '6 vezérlős pult' });
    const ids = [];
    for (const p of phones) ids.push((await L.phoneView(p)).me.id);
    // diagnosztika: a telefonok által küldött akciók naplója
    for (const p of phones) await p.evaluate(() => { window.__acts = []; const so = window.__ner.socket; const o = so.emit.bind(so); so.emit = (...a) => { if (a[0] === 'action') window.__acts.push(JSON.stringify(a[1])); return o(...a); }; });
    const lastActs = async () => { const out = []; for (const p of phones) out.push(await p.evaluate(() => window.__acts.slice(-4).join(' '))); return out.join(' || '); };
    const emit = (ev, d) => host.evaluate(([e, x]) => new Promise((r) => window.__nerHost.socket.emit(e, x, r)), [ev, d]);
    const emitNoAck = (ev, d) => host.evaluate(([e, x]) => window.__nerHost.socket.emit(e, x), [ev, d]);
    const cmdOf = (p) => p.$eval('#cmd-text', (e) => ({ text: e.textContent, id: e.dataset.cmdId || '' }));
    const progress = async () => (await L.hostView(host)).progress;

    log('  pult kész, indul a vezérlőnkénti teszt');
    const perType = {};
    const touched = {}; // típus → { touch, mouse }
    const minTarget = {};
    let wrongChecks = 0;
    let partialChecks = 0;

    // Egy vezérlő tesztje: owner = akinek a pultján van, commander = aki a parancsot kapja.
    const verbose = !!process.env.E2E_VERBOSE;
    async function check(ctrl, owner, commander, { touch, value }) {
      if (verbose) log(`    ${ctrl.id} (${ctrl.type}) ${touch ? 'touch' : 'mouse'} value=${value}`);
      const cmd = await emit('debug:command', { playerId: ids[commander], controlId: ctrl.id, value });
      assert(cmd, 'parancs kiosztva: ' + ctrl.id);
      const expected = commandTexts(ctrl).find((t) => t.value === cmd.value);
      assert(expected && expected.text === cmd.text, `parancsszöveg (${ctrl.id}): ${cmd.text}`);
      await waitFor(async () => (await cmdOf(phones[commander])).id === cmd.id, { timeout: 5000, msg: 'parancs megjelenik: ' + ctrl.id });
      const shown = (await cmdOf(phones[commander])).text;
      assert(shown === cmd.text, `a telefonon a parancs: "${shown}"`);
      const before = await progress();
      const ts = Date.now();
      await L.operate(phones[owner], ctrl, cmd.value, { touch });
      try {
        await waitFor(async () => (await cmdOf(phones[commander])).id !== cmd.id, { timeout: 5000, interval: 50, msg: `${ctrl.id} (${ctrl.type}, ${touch ? 'érintés' : 'egér'}) teljesül a UI-mozdulattól` });
      } catch (e) {
        await phones[owner].screenshot({ path: path.join(L.ROOT, 'e2e-hiba.png') }).catch(() => {});
        throw new Error(e.message + ` [tulaj: ${owner}, parancsoló: ${commander}, akciók: ${await lastActs()}]` + (errors.length ? " JS-hibák: " + errors.join(" | ") : ""));
      }
      const dt = Date.now() - ts;
      assert((await progress()) === before + 1, 'haladás nő: ' + ctrl.id);
      (perType[ctrl.type] = perType[ctrl.type] || []).push(dt);
      touched[ctrl.type] = touched[ctrl.type] || { touch: 0, mouse: 0 };
      touched[ctrl.type][touch ? 'touch' : 'mouse']++;
      return cmd;
    }

    // Rossz érték / félbehagyott mozdulat: a parancs marad, a kártyán "Rossz!" (ha értelmezhető).
    async function negative(ctrl, owner, commander, { touch, wrong, partial }) {
      const value = ctrl.values ? Math.floor(Math.random() * ctrl.values.length) : null;
      const cmd = await emit('debug:command', { playerId: ids[commander], controlId: ctrl.id, value });
      await waitFor(async () => (await cmdOf(phones[commander])).id === cmd.id, { timeout: 5000, msg: 'parancs megjelenik' });
      const before = await progress();
      const page = phones[owner];
      const sel = `[data-control-id="${ctrl.id}"]`;
      await page.evaluate((s) => { const c = document.querySelector(s); c.dataset.sawMiss = ''; const mo = new MutationObserver(() => { if (c.classList.contains('miss')) c.dataset.sawMiss = '1'; }); mo.observe(c, { attributes: true, attributeFilter: ['class'] }); c._mo = mo; }, sel);
      await L.gesture(page, ctrl, cmd.value, { touch, wrong, partial });
      await sleep(ctrl.type === 'tapcount' || ctrl.type === 'crank' ? 1600 : 700);
      assert((await cmdOf(phones[commander])).id === cmd.id, `${ctrl.id}: ${wrong ? 'rossz érték' : 'félbehagyott mozdulat'} nem teljesít`);
      assert((await progress()) === before, 'haladás nem nő');
      const saw = await page.$eval(sel, (c) => { c._mo.disconnect(); return c.dataset.sawMiss === '1'; });
      if (wrong) assert(saw, `${ctrl.id}: "Rossz!" jelzés a kártyán`);
      // utána a helyes mozdulat még működik
      await L.operate(page, ctrl, cmd.value, { touch: !touch });
      await waitFor(async () => (await cmdOf(phones[commander])).id !== cmd.id, { timeout: 5000, interval: 50, msg: `${ctrl.id} a rossz próbálkozás után teljesíthető` });
      if (wrong) wrongChecks++; else partialChecks++;
    }

    // Kártyák elrendezése: semmi ne lógjon ki, az érintési célok elég nagyok
    async function layout(page) {
      return page.evaluate(() => {
        const bad = []; const sizes = {};
        const pr = document.querySelector('#panel').getBoundingClientRect();
        document.querySelectorAll('#panel .card').forEach((c) => {
          const r = c.getBoundingClientRect();
          if (r.bottom > pr.bottom + 1 || r.right > pr.right + 1) bad.push('kártya kilóg: ' + c.dataset.controlId);
          const body = c.querySelector('.body').getBoundingClientRect();
          c.querySelectorAll('.body *').forEach((e) => {
            if (e.closest('svg') && e.tagName !== 'svg') return;
            if (e.classList.contains('thumb') || e.classList.contains('sw-token') || e.classList.contains('tap-fly') || e.classList.contains('sign-stamp') || e.closest('.crank-rotor')) return;
            const er = e.getBoundingClientRect();
            if (!er.width || !er.height) return;
            if (er.left < body.left - 2 || er.right > body.right + 2 || er.top < body.top - 2 || er.bottom > body.bottom + 2) bad.push(`elem kilóg (${c.dataset.controlId}): ${e.className.baseVal != null ? e.className.baseVal : e.className}`);
          });
          c.querySelectorAll('.tape-text, .opt-txt, .drop-txt, .sw-lab, .vals li .vtxt').forEach((e) => { if (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1) bad.push(`levágott szöveg (${c.dataset.controlId}): ${e.textContent}`); });
          const targets = c.querySelectorAll('.push, .opt, .hold-btn, .swipe-pad, .tap-btn, .drag-home, .drop, .sign-pad, .crank-wheel, .kp-key, .toggle .switch, .knob-zone, .track-zone, .hu-map');
          targets.forEach((e) => {
            const er = e.getBoundingClientRect();
            const k = c.dataset.type + ':' + (e.classList[0] || e.tagName);
            sizes[k] = Math.min(sizes[k] || 999, Math.round(Math.min(er.width, er.height)));
          });
        });
        return { bad, sizes };
      });
    }

    // Vezérlők 6-os csoportokban, felváltva a két telefonon (390 és 360 px széles)
    const chunks = [];
    for (let i = 0; i < controls.length; i += 6) chunks.push(controls.slice(i, i + 6));
    let n = 0;
    for (let ci = 0; ci < chunks.length; ci++) {
      const owner = ci % 2; const other = 1 - owner;
      const chunk = chunks[ci];
      // elrendezés mindkét képernyőméreten (előbb a másik telefonon, aztán a tulajdonosén)
      for (const who of [other, owner]) {
        await emitNoAck('debug:panel', { playerId: ids[who], controlIds: chunk.map((c) => c.id) });
        await waitFor(async () => { const v = await L.phoneView(phones[who]); return chunk.every((c) => v.panel.some((x) => x.id === c.id)); }, { timeout: 5000, msg: 'pult kiosztva' });
        await sleep(250);
        const lay = await layout(phones[who]);
        assert(!lay.bad.length, `elrendezés (${who ? '360×640' : '390×844'}): ` + lay.bad.join('; '));
        for (const [k, v] of Object.entries(lay.sizes)) minTarget[k] = Math.min(minTarget[k] || 999, v);
      }
      for (let k = 0; k < chunk.length; k++) {
        const ctrl = chunk[k];
        const touch = n++ % 2 === 0;
        const value = ctrl.values ? Math.floor(Math.random() * ctrl.values.length) : null;
        // a parancsot hol a másik, hol a saját telefon kapja
        await check(ctrl, owner, k % 3 === 2 ? owner : other, { touch, value });
        // minden típus legyen kipróbálva érintéssel és egérrel is
        const tt = touched[ctrl.type];
        if (!tt.touch || !tt.mouse) await check(ctrl, owner, other, { touch: !touch, value: ctrl.values ? (value + 1) % ctrl.values.length : null });
        // negatív esetek típusonként egyszer
        const negKey = ctrl.type + (ctrl.layout || '') + (ctrl.type === 'swipe' ? (ctrl.values ? 'multi' : 'single') : '');
        if (!negative.done) negative.done = new Set();
        if (!negative.done.has(negKey) && ['choice', 'drag', 'swipe', 'tapcount', 'crank', 'keypad', 'hold', 'sign'].includes(ctrl.type)) {
          negative.done.add(negKey);
          if (['choice', 'drag', 'tapcount', 'crank', 'keypad'].includes(ctrl.type) || (ctrl.type === 'swipe' && ctrl.values)) await negative(ctrl, owner, other, { touch, wrong: true });
          if (ctrl.type === 'swipe' && !ctrl.values) await negative(ctrl, owner, other, { touch, wrong: true });
          if (['hold', 'sign', 'crank', 'swipe'].includes(ctrl.type)) await negative(ctrl, owner, other, { touch, partial: true });
        }
      }
    }
    const summary = Object.entries(perType).map(([t, a]) => `${t}: ${a.length}× (átl. ${Math.round(a.reduce((x, y) => x + y, 0) / a.length)} ms)`).join(', ');
    ok(`mind a ${controls.length} vezérlő teljesíthető valódi UI-mozdulattal – ${summary}`);
    const types = Object.keys(perType);
    for (const t of types) assert(touched[t].touch && touched[t].mouse, t + ': érintéssel és egérrel is');
    ok(`${types.length} típus mindegyike érintéssel (CDP touch) és egérrel is: ${types.join(', ')}`);
    ok(`rossz érték ${wrongChecks}× és félbehagyott mozdulat ${partialChecks}× nem teljesít (rossz értéknél "Rossz!" jelzés), utána a helyes mozdulat működik`);
    log('  legkisebb érintési célok (px): ' + Object.entries(minTarget).map(([k, v]) => `${k}=${v}`).join(', '));
    const tooSmall = Object.entries(minTarget).filter(([k, v]) => v < (/drop/.test(k) ? 24 : 36));
    assert(!tooSmall.length, 'túl kicsi vezérlő: ' + tooSmall.map(([k, v]) => k + '=' + v).join(', '));
    ok('nincs kilógó elem vagy levágott szöveg egyik pulton sem (390×844 és 360×640)');
    assert(!errors.length, 'JS-hibák: ' + errors.join(' | '));
    ok('nincs JavaScript-hiba');
    log(`KÉSZ: vezérlő-E2E – ${results.length} ellenőrzés sikeres (${Math.round((Date.now() - t0) / 1000)} mp)`);
  } finally {
    await browser.close().catch(() => {});
    await srv.stop();
  }
}

if (require.main === module) {
  main().then(() => process.exit(0)).catch((e) => { console.error('\nE2E HIBA:', e.message); process.exit(1); });
}
module.exports = { main };
