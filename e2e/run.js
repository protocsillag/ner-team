#!/usr/bin/env node
'use strict';
// Teljes E2E forgatókönyv N játékossal: node e2e/run.js --players 4 [--content dir] [--levels 3]
const path = require('path');
const L = require('./lib');
const { sleep, log, assert, waitFor } = L;

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : def;
}

async function main() {
  const N = Number(arg('players', 4));
  const contentDir = path.resolve(arg('content', path.join(L.ROOT, 'content')));
  const targetLevel = Number(arg('levels', N >= 10 ? 2 : 3));
  const errors = [];
  const t0 = Date.now();
  log(`E2E: ${N} játékos, tartalom: ${path.relative(L.ROOT, contentDir) || '.'}, cél: ${targetLevel}. szint`);

  const srv = await L.startServer({ contentDir, env: { NER_FIXED_TARGET: String(3 * N + 6), NER_FIRST_EVENT_DELAY: '1500', NER_EVENT_RATE: '3' } });
  const browser = await L.launchBrowser();
  const results = [];
  const ok = (m) => { results.push(m); log('  ✔ ' + m); };
  try {
    // ---- Host + QR ----
    const host = await L.openHost(browser, srv.base, { solo: N === 1, errors });
    const qrOk = await host.$eval('#h-qr', (i) => i.complete && i.naturalWidth > 50);
    assert(qrOk, 'QR-kód betöltődik');
    const url = await host.$eval('#h-url', (e) => e.textContent);
    assert(/^http:\/\/127\.0\.0\.1:\d+\/join$/.test(url), 'join URL a hoston: ' + url);
    assert(await host.$eval('#h-start', (b) => b.disabled), 'Indítás gomb tiltva üres lobbinál');
    ok('host lobbi: QR + join URL + tiltott Indítás');

    // ---- Telefonok csatlakoznak ----
    const names = ['Viktor', 'Lőrinc', 'Árpád', 'Szilárd', 'Katalin', 'Judit', 'Antal', 'György', 'Péter', 'Gergely'];
    const phones = [];
    for (let i = 0; i < N; i++) {
      const p = await L.openPhone(browser, srv.base, { errors, label: 'phone' + i });
      await L.joinPhone(p, names[i] || 'Játékos' + i);
      phones.push(p);
    }
    await waitFor(async () => (await L.hostView(host)).players.length === N, { msg: 'minden játékos látszik a hoston' });
    const chips = await host.$$eval('#h-players .chip', (l) => l.map((e) => e.textContent));
    assert(chips.length === N && chips[0] === names[0], 'játékoslista a hoston: ' + chips.join(','));
    ok(`${N} telefon csatlakozott, a host listázza őket`);

    if (N >= 10) {
      const extra = await L.openPhone(browser, srv.base, { errors, label: 'phone11' });
      await extra.fill('#name', 'Tizenegyedik');
      await extra.click('#join-btn');
      await extra.waitForSelector('#scr-msg.active');
      const t = await extra.textContent('#msg-text');
      assert(/Megtelt|Legfeljebb 10/.test(t), '11. játékos elutasítva: ' + t);
      ok('a 11. játékost magyar üzenettel elutasítja: "' + t + '"');
      await extra.context().close();
    }

    // ---- Indítás ----
    assert(!(await host.$eval('#h-start', (b) => b.disabled)), 'Indítás gomb engedélyezve');
    await host.click('#h-start');
    await host.waitForSelector('#h-play.active');
    for (const p of phones) await p.waitForSelector('#scr-play.active');
    const counts = [];
    for (const p of phones) counts.push(await p.$$eval('#panel .card', (l) => l.length));
    const v0 = await L.phoneView(phones[0]);
    assert(counts.every((c) => c === v0.panel.length && c >= 1), 'panelek kirajzolva: ' + counts.join(','));
    const allIds = [];
    for (const p of phones) allIds.push(...(await p.$$eval('#panel .card', (l) => l.map((e) => e.dataset.controlId))));
    assert(new Set(allIds).size === allIds.length, 'minden vezérlő egyszer szerepel');
    for (const p of phones) {
      const txt = await p.textContent('#cmd-text');
      assert(txt && txt.length > 3 && txt !== '…', 'van parancs: ' + txt);
    }
    // nincs görgetés / kilógás a panelen
    for (const p of phones) {
      const overflow = await p.evaluate(() => {
        const bad = [];
        const sc = document.querySelector('#scr-play');
        if (sc.scrollHeight > sc.clientHeight + 1) bad.push('scr-play görgethető');
        document.querySelectorAll('#panel .card').forEach((c) => { const r = c.getBoundingClientRect(); const pr = document.querySelector('#panel').getBoundingClientRect(); if (r.bottom > pr.bottom + 1 || r.right > pr.right + 1) bad.push('kártya kilóg: ' + c.dataset.controlId); });
        return bad;
      });
      assert(!overflow.length, overflow.join('; '));
    }
    ok(`játék elindult: ${counts[0]} vezérlő/telefon, egyedi kiosztás, mindenkinek van parancsa, nincs kilógás`);

    // ---- Botok játszanak, szintek lépnek ----
    const bots = L.createBots(phones, contentDir);
    bots.start();
    let sawEvent = false;
    let maxHostLevel = 1;
    await waitFor(async () => {
      const hv = await L.hostView(host);
      if (hv.players.some((p) => p.event)) sawEvent = true;
      maxHostLevel = Math.max(maxHostLevel, hv.level);
      return hv.level >= targetLevel && hv.state === 'playing';
    }, { timeout: 240000, interval: 300, msg: `${targetLevel}. szint elérése` });
    await bots.stop();
    const hv1 = await L.hostView(host);
    assert(hv1.stats.completed >= (targetLevel - 1) * (3 * N + 6), 'parancsok teljesítve: ' + hv1.stats.completed);
    ok(`botok valódi UI-mozdulatokkal teljesítettek ${hv1.stats.completed} parancsot (${bots.stats.ops} mozdulat), elérték a(z) ${hv1.level}. szintet; Kész gomb: ${bots.stats.readies}×; véletlen események: ${hv1.stats.eventsStarted} (host látta: ${sawEvent ? 'igen' : 'nem'}), bot által elhárítva: ${bots.stats.cleared}`);
    if (bots.stats.unknown) log('  ! ismeretlen parancsszöveg: ' + bots.stats.unknown);
    if (bots.stats.errors.length) log('  ! bot-hibák (nem fatális): ' + bots.stats.errors.slice(0, 5).join(' | '));
    const panelSize = await phones[0].$$eval('#panel .card', (l) => l.length);
    log(`  panelméret a(z) ${hv1.level}. szinten: ${panelSize}`);

    // ---- Események ----
    await host.evaluate(() => window.__nerHost.socket.emit('debug:options', { eventRate: 0 }));
    const ids = [];
    for (const p of phones) ids.push((await L.phoneView(p)).me.id);
    const trigger = (i, type, duration) => host.evaluate(([pid, t, d]) => window.__nerHost.socket.emit('debug:event', { playerId: pid, type: t, duration: d }), [ids[i], type, duration]);
    // a parancsok ne fogyasszák el az életet az eseményteszt alatt
    await host.evaluate(() => window.__nerHost.socket.emit('debug:options', { cmdTimeScale: 10 }));
    const waitNoEvent = (p) => waitFor(async () => !(await L.phoneView(p)).event, { timeout: 20000, msg: 'esemény vége' });
    for (const p of phones) await waitNoEvent(p);
    const p0 = phones[0]; const p1 = phones[N > 1 ? 1 : 0];

    // 1. Ellenzéki összefogás – rázás
    let cleared0 = (await L.hostView(host)).stats.eventsCleared;
    await trigger(0, 'osszefogas', 30000);
    await p0.waitForSelector('#ov-osszefogas:not(.hidden)');
    await host.waitForSelector('#h-alert:not(.hidden)');
    const alertTxt = await host.textContent('#h-alert');
    assert(/összefogás/i.test(alertTxt), 'host esemény-jelzés: ' + alertTxt);
    const signs = await p0.$$eval('#ov-osszefogas .sign', (l) => l.length);
    assert(signs > 3, 'táblák a képernyőn');
    await L.shakePhone(p0, 7);
    await waitFor(async () => !(await L.phoneView(p0)).event, { timeout: 5000, msg: 'rázással eltűnik az összefogás' });
    await p0.waitForSelector('#ov-osszefogas.hidden', { state: 'attached' });
    assert((await L.hostView(host)).stats.eventsCleared === cleared0 + 1, 'host statisztika: elhárítva');
    ok('Ellenzéki összefogás: megjelenik (host is jelzi), rázással (DeviceMotion) eltüntethető');

    // 2. Ellenzéki összefogás – koppintás tartalék
    await trigger(N > 1 ? 1 : 0, 'osszefogas', 30000);
    await p1.waitForSelector('#ov-osszefogas:not(.hidden)');
    await L.tapOverlay(p1, 5);
    assert((await L.phoneView(p1)).event, '5 koppintás még kevés');
    await L.tapOverlay(p1, 6);
    await waitFor(async () => !(await L.phoneView(p1)).event, { timeout: 5000, msg: 'koppintással eltűnik' });
    ok('Ellenzéki összefogás: ~10 gyors koppintással is eltüntethető (5 még kevés)');

    // 3. Árad a Tisza – törlés ujjal (touch)
    await trigger(0, 'tisza', 30000);
    await p0.waitForSelector('#ov-tisza:not(.hidden)');
    const blocked = await p0.evaluate(() => { const c = document.querySelector('#panel .card'); const r = c.getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!el.closest('#ov-tisza'); });
    assert(blocked, 'a víz eltakarja a vezérlőket');
    // egy rövid húzás még kevés
    const b = await (await p0.$('#ov-tisza canvas')).boundingBox();
    await (async () => { const cdp = await p0.context().newCDPSession(p0); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 20, y: b.y + 40 }] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: b.x + 120, y: b.y + 40 }] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await cdp.detach(); })();
    await sleep(300);
    assert((await L.phoneView(p0)).event, 'egy rövid törlés még kevés');
    await L.wipe(p0, { touch: true });
    await waitFor(async () => !(await L.phoneView(p0)).event, { timeout: 5000, msg: 'letörölve' });
    ok('Árad a Tisza: eltakarja a pultot, ujjal (touch) letörölhető ~70%-ig');

    // 4. Árad a Tisza – egérrel is
    await trigger(N > 1 ? 1 : 0, 'tisza', 30000);
    await p1.waitForSelector('#ov-tisza:not(.hidden)');
    await L.wipe(p1, { touch: false });
    await waitFor(async () => !(await L.phoneView(p1)).event, { timeout: 5000, msg: 'egérrel letörölve' });
    ok('Árad a Tisza: egérrel/pointerrel is letörölhető');

    // 5. EU-eljárás – lassítás
    await trigger(0, 'eu_eljaras', 5000);
    await p0.waitForSelector('#ov-eu:not(.hidden)');
    assert(await p0.evaluate(() => document.body.classList.contains('eu-frozen')), 'befagyott pult');
    const v = await L.phoneView(p0);
    const tg = v.panel.find((c) => c.type === 'toggle') || v.panel.find((c) => c.type === 'dial' || c.type === 'slider');
    if (tg) {
      const before = await p0.$eval(`[data-control-id="${tg.id}"]`, (e) => e.dataset.value);
      const ctrl = L.createBots([p0], contentDir).byId.get(tg.id);
      const target = tg.type === 'toggle' ? !tg.state : (tg.state + 1) % tg.values.length;
      await L.operate(p0, ctrl, target);
      await sleep(400);
      const mid = await p0.$eval(`[data-control-id="${tg.id}"]`, (e) => ({ v: e.dataset.value, pending: e.classList.contains('pending') }));
      const srvMid = (await L.phoneView(p0)).panel.find((c) => c.id === tg.id).state;
      assert(mid.v === before && mid.pending, 'EU: a mozdulat késleltetve, a vezérlő "befagyott"');
      assert(srvMid === tg.state, 'EU: a szerver még nem kapta meg');
      await sleep(1600);
      const after = (await L.phoneView(p0)).panel.find((c) => c.id === tg.id).state;
      assert(after === target, `EU: 1,5 mp után végrehajtódik (${after} vs ${target})`);
    }
    await waitFor(async () => !(await L.phoneView(p0)).event, { timeout: 8000, msg: 'EU-eljárás lejár' });
    await p0.waitForSelector('#ov-eu.hidden', { state: 'attached' });
    ok('EU jogállamisági eljárás: befagyott pult, ~1,5 mp késleltetés, majd magától lejár');

    // ---- Tap-to-step a tekerőn ----
    const vd = await L.phoneView(p0);
    const dial = vd.panel.find((c) => c.type === 'dial');
    if (dial) {
      await L.tapDial(p0, dial.id);
      await waitFor(async () => (await L.phoneView(p0)).panel.find((c) => c.id === dial.id).state === (dial.state + 1) % dial.values.length, { timeout: 3000, msg: 'koppintás léptet' });
      ok('tekerő: koppintással a következő állásra lép');
    }

    // ---- Visszacsatlakozás ----
    const panelBefore = (await L.phoneView(p1)).panel.map((c) => c.id).join(',');
    await p1.reload();
    await p1.waitForSelector('#scr-play.active', { timeout: 10000 });
    await waitFor(async () => { const vv = await L.phoneView(p1); return vv && vv.panel.map((c) => c.id).join(',') === panelBefore; }, { timeout: 5000, msg: 'ugyanaz a panel visszalépés után' });
    const hvR = await L.hostView(host);
    assert(hvR.players.length === N && hvR.players.every((p) => p.connected), 'mindenki csatlakozva');
    ok('újratöltés után a telefon tokennel visszalép, ugyanazzal a pulttal');

    // ---- Tétlenség → életerő fogy → vége ----
    const h0 = (await L.hostView(host)).health;
    const dmg = Math.max(3, Math.round(30 / N));
    await host.evaluate((d) => window.__nerHost.socket.emit('debug:options', { cmdTimeScale: 0.25, timeoutDamage: d }), dmg);
    await waitFor(async () => (await L.hostView(host)).health < h0, { timeout: 30000, msg: 'életerő csökken tétlenségnél' });
    const hMid = await host.evaluate(() => ({ w: parseFloat(document.querySelector('#h-health').style.width), st: window.__nerHost.view.state }));
    assert(hMid.st !== 'playing' || hMid.w < 100, 'host életerő-sáv csökken: ' + JSON.stringify(hMid));
    ok(`tétlenségnél az életerő csökken (${h0} → ${(await L.hostView(host)).health})`);
    await host.waitForSelector('#h-over.active', { timeout: 60000 });
    for (const p of phones) await p.waitForSelector('#scr-over.active', { timeout: 10000 });
    const lvlTxt = await host.textContent('#ho-level');
    const msgTxt = await host.textContent('#ho-msg');
    assert(Number(lvlTxt) >= targetLevel && msgTxt.length > 5, 'game over adatok');
    ok(`játék vége a hoston és ${N} telefonon (elért szint: ${lvlTxt})`);

    // ---- Új játék ----
    await phones[0].click('#newgame-btn');
    await host.waitForSelector('#h-lobby.active');
    for (const p of phones) await p.waitForSelector('#scr-lobby.active');
    assert((await L.hostView(host)).players.length === N, 'játékosok a lobbiban maradnak');
    ok('"Új játék" → mindenki visszakerül a lobbiba');

    assert(!errors.length, 'JS-hibák: ' + errors.join(' | '));
    ok('nincs JavaScript-hiba egyik oldalon sem');
    log(`KÉSZ: ${N} játékos – ${results.length} ellenőrzés sikeres (${Math.round((Date.now() - t0) / 1000)} mp)`);
    return results.length;
  } finally {
    await browser.close().catch(() => {});
    await srv.stop();
  }
}

if (require.main === module) {
  main().then(() => process.exit(0)).catch((e) => { console.error('\nE2E HIBA:', e.message); process.exit(1); });
}
module.exports = { main };
