#!/usr/bin/env node
'use strict';
// Képernyőképek készítése a docs/screenshots/ mappába + elrendezés-ellenőrzés (kilógó / levágott szöveg).
const path = require('path');
const L = require('./lib');
const { sleep, log, waitFor } = L;

const OUT = L.ensureDir(path.join(L.ROOT, 'docs', 'screenshots'));
const PHONE = { width: 390, height: 844 };
const SMALL = { width: 360, height: 640 };

/** Szövegek, amelyek kilógnak a dobozukból vagy egymásra lógnak. */
async function layoutProblems(page, label) {
  const probs = await page.evaluate(() => {
    const out = [];
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
    const check = (sel, name) => document.querySelectorAll(sel).forEach((e) => {
      if (!vis(e)) return;
      if (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1) out.push(`${name} levágva: "${e.textContent.trim().slice(0, 40)}" (${e.scrollWidth}x${e.scrollHeight} > ${e.clientWidth}x${e.clientHeight})`);
    });
    check('.screen.active .tape-text', 'címke');
    check('.screen.active .cmd-text', 'parancs');
    check('.screen.active .vals li', 'érték');
    check('.screen.active .opt-txt', 'opció');
    check('.screen.active .drop-txt', 'cél');
    check('.screen.active .sw-lab', 'irány');
    const act = document.querySelector('.screen.active');
    if (act && act.id === 'scr-play') {
      const pr = document.querySelector('#panel').getBoundingClientRect();
      document.querySelectorAll('#panel .card').forEach((c) => {
        const r = c.getBoundingClientRect();
        if (r.bottom > pr.bottom + 1 || r.right > pr.right + 1) out.push('kártya kilóg: ' + c.dataset.controlId);
        c.querySelectorAll('.knob-zone, .push, .switch, .track-zone, .vals, .choice, .hu-map, .hold-btn, .swipe-pad, .tapc, .dragc, .sign-pad, .crankc, .keyp').forEach((k) => {
          const kr = k.getBoundingClientRect();
          if (kr.bottom > r.bottom + 1 || kr.right > r.right + 1 || kr.left < r.left - 1) out.push(`elem kilóg a kártyából: ${c.dataset.controlId} ${k.className}`);
          if (kr.height < 30 && !k.classList.contains('vals')) out.push(`túl kicsi vezérlő: ${c.dataset.controlId} ${k.className} ${Math.round(kr.height)}px`);
        });
      });
      const fs = getComputedStyle(document.querySelector('#cmd-text')).fontSize;
      if (parseFloat(fs) < 14) out.push('parancs betűmérete kicsi: ' + fs);
    }
    if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push('vízszintes görgetés');
    return out;
  });
  for (const p of probs) log(`  ! ${label}: ${p}`);
  return probs;
}

async function shot(page, name, check = true) {
  await sleep(450);
  const file = path.join(OUT, name + '.png');
  await page.screenshot({ path: file });
  log('  📸 ' + path.relative(L.ROOT, file));
  return check ? layoutProblems(page, name) : [];
}

async function coverAllTypes(host, phones, k) {
  for (let i = 0; i < 40; i++) {
    const types = new Set();
    for (const p of phones.slice(0, k)) (await L.phoneView(p)).panel.forEach((c) => types.add(c.type));
    if (types.size >= 8) return true;
    const lvl = (await L.hostView(host)).level;
    await host.evaluate((l) => window.__nerHost.socket.emit('debug:level', { level: l }), lvl);
    await sleep(250);
  }
  return false;
}

/** Katasztrófa-overlay ellenőrzése: csillagok ≥44 px és a képernyőn belül, táblák a pulton belül, címdoboz nem lóg ki. */
async function disasterProblems(page, label) {
  const probs = await page.evaluate(() => {
    const out = [];
    const ov = document.querySelector('.overlay:not(.hidden)');
    if (!ov) return ['nincs látható overlay'];
    const or = ov.getBoundingClientRect();
    const inside = (r, slack = 1) => r.left >= or.left - slack && r.right <= or.right + slack && r.top >= or.top - slack && r.bottom <= or.bottom + slack;
    const tb = ov.querySelector('.ov-title-box').getBoundingClientRect();
    if (!inside(tb)) out.push('címdoboz kilóg');
    ov.querySelectorAll('.ov-title, .ov-sub, .eu-goal, .eu-caption, .ov-count, .pride-caption, .pride-count').forEach((e) => { if (e.scrollWidth > e.clientWidth + 1) out.push('levágott szöveg: ' + e.textContent); });
    ov.querySelectorAll('.eu-star').forEach((s) => {
      const r = s.getBoundingClientRect();
      if (r.width < 44 || r.height < 44) out.push(`kicsi csillag ${s.dataset.n}: ${Math.round(r.width)}px`);
      if (!inside(r)) out.push('csillag kilóg: ' + s.dataset.n);
      if (r.top < tb.bottom - 2 && r.bottom > tb.top && r.right > tb.left && r.left < tb.right) out.push('csillag a címdoboz alatt: ' + s.dataset.n);
    });
    ov.querySelectorAll('.sign').forEach((s) => {
      const r = s.querySelector('.board').getBoundingClientRect();
      if (!inside(r, 12)) out.push('tábla kilóg: ' + s.textContent);
      const b = s.querySelector('.board');
      if (b.scrollHeight > b.clientHeight + 1 || b.scrollWidth > b.clientWidth + 1) out.push('tábla szövege levágva: ' + b.textContent);
    });
    return out;
  });
  for (const p of probs) log(`  ! ${label}: ${p}`);
  return probs;
}

/** Egy tábla félúton megfogva tartása, amíg a képernyőkép elkészül. */
async function holdDrag(page, fn) {
  const t = await L.topSign(page);
  if (!t || t.x == null) return fn();
  await page.mouse.move(t.x, t.y);
  await page.mouse.down();
  for (let k = 1; k <= 6; k++) { await page.mouse.move(t.x + 14 * k, t.y - 8 * k); await sleep(60); }
  const r = await fn();
  await page.mouse.up();
  return r;
}

/** Az új vezérlőtípusok bemutatása: kiválasztott pultok 390×844-en és 360×640-en, mozdulat közben is. */
async function controlShots(browser, errors) {
  const probs = [];
  const srv = await L.startServer({ env: { NER_EVENT_RATE: '0', NER_CMD_TIME_SCALE: '20', NER_FIXED_TARGET: '1000' } });
  try {
    const host = await L.openHost(browser, srv.base, { errors });
    const phones = [];
    const vps = [PHONE, SMALL, PHONE, SMALL];
    for (let i = 0; i < 4; i++) { const p = await L.openPhone(browser, srv.base, { errors, viewport: vps[i], label: 'ctl' + i }); await L.joinPhone(p, ['Viktor', 'Lőrinc', 'Árpád', 'Katalin'][i]); phones.push(p); }
    await host.click('#h-start');
    for (const p of phones) await p.waitForSelector('#scr-play.active');
    await host.evaluate(() => window.__nerHost.socket.emit('debug:level', { level: 3 }));
    await sleep(400);
    const ids = [];
    for (const p of phones) ids.push((await L.phoneView(p)).me.id);
    const SETS = {
      a: ['matolcsy', 'erkely', 'milliardok', 'eresz', 'meszaros_tender', 'tiborcz'],
      b: ['statusztorveny', 'kisvasut', 'belgradi_vasut', 'ceu', 'kegyelem', 'megafon'],
      c: ['meccs', 'lady_mrd', 'gruevszki', 'bekemenet', 'vagyonatiras', 'kubatov'],
      d: ['akkugyar', 'arany_wc', 'hanko', 'kata', 'helikopter', 'rejtekhely'],
    };
    const panel = (i, set) => host.evaluate(([pid, c]) => window.__nerHost.socket.emit('debug:panel', { playerId: pid, controlIds: c }), [ids[i], set]);
    const command = (i, controlId, value) => host.evaluate(([pid, c, v]) => new Promise((r) => window.__nerHost.socket.emit('debug:command', { playerId: pid, controlId: c, value: v }, r)), [ids[i], controlId, value]);
    // kiosztás: 0 = a (390), 1 = b (360), 2 = c (390), 3 = d (360)
    for (const [i, key] of [[0, 'a'], [1, 'b'], [2, 'c'], [3, 'd']]) { await panel(i, SETS[key]); await sleep(250); }
    await command(1, 'matolcsy', 1); await command(0, 'kisvasut', 1); await command(3, 'tiborcz', 0); await command(2, 'hanko', null);
    await sleep(400);
    probs.push(...await shot(phones[0], '18-controls-390-a'));
    probs.push(...await shot(phones[1], '18-controls-360-b'));
    probs.push(...await shot(phones[2], '18-controls-390-c'));
    probs.push(...await shot(phones[3], '18-controls-360-d'));
    // csere: a 360-on, b 390-en
    await panel(1, SETS.a); await sleep(250); await panel(0, SETS.b); await sleep(250);
    probs.push(...await shot(phones[1], '18-controls-360-a'));
    probs.push(...await shot(phones[0], '18-controls-390-b'));

    // mozdulat közben (390, 'b' készlet a 0. telefonon): aláírás félig, kód 2 jegy, tekerés 1 kör, majd ráhúzás közben
    const p0 = phones[0];
    const box = async (sel) => (await p0.$(sel)).boundingBox();
    const sp = await box('[data-control-id="statusztorveny"] .sign-pad');
    const pts = [];
    for (let k = 0; k <= 16; k++) pts.push({ x: sp.x + 22 + ((sp.width * 0.5) * k) / 16, y: sp.y + sp.height * (0.55 + 0.12 * Math.sin(k * 1.4)) });
    await L.dragPath(p0, pts, false, 10);
    for (const d of ['2', '6']) { const b = await box(`[data-control-id="belgradi_vasut"] .kp-key[data-d="${d}"]`); await L.tapAt(p0, b.x + b.width / 2, b.y + b.height / 2, false); }
    const dh = await box('[data-control-id="megafon"] .drag-home');
    const dt = await box('[data-control-id="megafon"] .drop[data-i="0"]');
    await p0.mouse.move(dh.x + dh.width / 2, dh.y + dh.height / 2);
    await p0.mouse.down();
    for (let k = 1; k <= 8; k++) { await p0.mouse.move(dh.x + dh.width / 2 + ((dt.x + dt.width / 2 - dh.x - dh.width / 2) * k) / 10, dh.y + dh.height / 2 + ((dt.y + dt.height / 2 - dh.y - dh.height / 2) * k) / 10); await sleep(20); }
    probs.push(...await shot(p0, '19-controls-in-action-drag-sign-keypad', false));
    await p0.mouse.up();
    // tartás közben + koppintásszámláló (a készlet a 390-en)
    const pa = phones[2];
    await panel(2, SETS.a); await sleep(300);
    const tb = await (await pa.$('[data-control-id="meszaros_tender"] .tap-btn')).boundingBox();
    for (let k = 0; k < 3; k++) { await pa.mouse.click(tb.x + tb.width / 2, tb.y + tb.height / 2); await sleep(90); }
    const hb = await (await pa.$('[data-control-id="milliardok"] .hold-btn')).boundingBox();
    await pa.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await pa.mouse.down();
    await sleep(650);
    await pa.screenshot({ path: path.join(OUT, '19-controls-in-action-hold-tap.png') });
    log('  📸 docs/screenshots/19-controls-in-action-hold-tap.png');
    await pa.mouse.up();
    await sleep(1200);
    // "Rossz!" visszajelzés: Matolcsyt Zalába kérik, de Pestre koppint
    await command(1, 'matolcsy', 1);
    await sleep(300);
    const labs = await pa.$$('[data-control-id="matolcsy"] .hu-lab');
    const lb = await labs[2].boundingBox();
    await pa.mouse.click(lb.x + lb.width / 2, lb.y + lb.height / 2);
    await sleep(180);
    await pa.screenshot({ path: path.join(OUT, '20-controls-rossz.png') });
    log('  📸 docs/screenshots/20-controls-rossz.png');
    // tekerés közben (360, 'd' készlet: helikopter)
    const p3 = phones[3];
    const wb = await (await p3.$('[data-control-id="helikopter"] .crank-wheel')).boundingBox();
    const c = { x: wb.x + wb.width / 2, y: wb.y + wb.height / 2 }; const r = wb.width * 0.36;
    await p3.mouse.move(c.x, c.y - r); await p3.mouse.down();
    for (let a = -90; a <= 330; a += 20) { await p3.mouse.move(c.x + r * Math.cos((a * Math.PI) / 180), c.y + r * Math.sin((a * Math.PI) / 180)); await sleep(10); }
    await p3.screenshot({ path: path.join(OUT, '19-controls-in-action-crank-360.png') });
    log('  📸 docs/screenshots/19-controls-in-action-crank-360.png');
    await p3.mouse.up();
  } finally { await srv.stop(); }
  return probs;
}

async function main() {
  const allProblems = [];
  const browser = await L.launchBrowser();
  const errors = [];
  // ---------- 1. kör: valódi tartalom, 4 telefon ----------
  let srv = await L.startServer({ env: { NER_EVENT_RATE: '0', NER_CMD_TIME_SCALE: '6' } });
  try {
    const host = await L.openHost(browser, srv.base, { errors, viewport: { width: 1440, height: 900 } });
    const names = ['Viktor', 'Lőrinc', 'Árpád', 'Katalin'];
    const phones = [];
    for (let i = 0; i < names.length; i++) phones.push(await L.openPhone(browser, srv.base, { errors, viewport: PHONE, label: 'p' + i }));
    await phones[0].fill('#name', 'Viktor');
    allProblems.push(...await shot(phones[0], '01-phone-join'));
    for (let i = 0; i < phones.length; i++) await L.joinPhone(phones[i], names[i]);
    await waitFor(async () => (await L.hostView(host)).players.length === names.length);
    allProblems.push(...await shot(host, '02-host-lobby', false));
    allProblems.push(...await shot(phones[1], '03-phone-lobby'));

    await host.click('#h-start');
    for (const p of phones) await p.waitForSelector('#scr-play.active');
    await host.evaluate(() => window.__nerHost.socket.emit('debug:level', { level: 3 }));
    await sleep(300);
    if (!(await coverAllTypes(host, phones, 3))) log('  ! nem sikerült minden vezérlőtípust 3 telefonra osztani');
    // egy kis haladás, hogy a sávok ne legyenek üresek
    const bots = L.createBots(phones, path.join(L.ROOT, 'content'));
    bots.start(); await waitFor(async () => (await L.hostView(host)).progress >= 5, { timeout: 30000 }); await bots.stop();
    for (let i = 0; i < 3; i++) allProblems.push(...await shot(phones[i], `04-phone-play-${i + 1}`));

    const ids = [];
    for (const p of phones) ids.push((await L.phoneView(p)).me.id);
    const trig = (i, type) => host.evaluate(([pid, t]) => window.__nerHost.socket.emit('debug:event', { playerId: pid, type: t, duration: 60000 }), [ids[i], type]);
    // Ellenzéki összefogás: kezdő állapot, majd 3 tábla lesöpörve + egy éppen húzott tábla
    await trig(0, 'osszefogas');
    await phones[0].waitForSelector('#ov-osszefogas:not(.hidden)');
    await sleep(800);
    allProblems.push(...await shot(phones[0], '06-event-osszefogas', false), ...await disasterProblems(phones[0], '06-event-osszefogas'));
    for (let k = 0; k < 3; k++) { await L.flingSign(phones[0], { touch: k % 2 === 1 }); await sleep(80); }
    await sleep(500);
    await holdDrag(phones[0], () => shot(phones[0], '06b-event-osszefogas-solving', false));
    // EU-eljárás: kezdő állapot, majd 5 mérföldkő teljesítve + egy rossz koppintás
    await trig(1, 'eu_eljaras');
    await phones[1].waitForSelector('#ov-eu:not(.hidden)');
    await sleep(600);
    allProblems.push(...await shot(phones[1], '07-event-eu-eljaras', false), ...await disasterProblems(phones[1], '07-event-eu-eljaras'));
    await L.tapStars(phones[1], { touch: true, upTo: 5 });
    const wrong = (await L.euStars(phones[1])).find((st) => st.n === 8);
    await L.tapAt(phones[1], wrong.x, wrong.y, true);
    await sleep(120);
    allProblems.push(...await shot(phones[1], '07b-event-eu-eljaras-solving', false));
    // Budapest Pride: menet közben, majd 4 pecsét után
    await trig(3, 'pride');
    await phones[3].waitForSelector('#ov-pride:not(.hidden)');
    await sleep(2600);
    allProblems.push(...await shot(phones[3], '21-event-pride', false), ...await disasterProblems(phones[3], '21-event-pride'));
    await L.stampMarchers(phones[3], { touch: true, max: 4 });
    await phones[3].screenshot({ path: path.join(OUT, '21b-event-pride-solving.png') });
    log('  📸 docs/screenshots/21b-event-pride-solving.png');
    // Árad a Tisza: kezdő állapot, majd részben letörölve
    await trig(2, 'tisza');
    await phones[2].waitForSelector('#ov-tisza:not(.hidden)');
    await sleep(300);
    allProblems.push(...await shot(phones[2], '08-event-tisza', false), ...await disasterProblems(phones[2], '08-event-tisza'));
    const b = await (await phones[2].$('#ov-tisza canvas')).boundingBox();
    const pts = [];
    for (let k = 0; k <= 12; k++) pts.push({ x: b.x + 30 + k * ((b.width - 60) / 12), y: b.y + b.height * 0.55 + Math.sin(k) * 40 });
    await L.dragPath(phones[2], pts, true);
    allProblems.push(...await shot(phones[2], '08b-event-tisza-solving', false));
    allProblems.push(...await shot(host, '05-host-play', false));

    // közös katasztrófa a kivetítőn: mindenkinél egyszerre, ketten már elhárították
    for (const p of phones) await L.clearOwnEvent(p);
    await waitFor(async () => !(await L.hostView(host)).players.some((p) => p.event), { timeout: 15000, msg: 'események vége' });
    await host.evaluate(() => window.__nerHost.socket.emit('debug:teamevent', { type: 'pride', duration: 60000 }));
    await phones[0].waitForSelector('#ov-pride:not(.hidden)');
    await L.clearOwnEvent(phones[0]); await L.clearOwnEvent(phones[1]);
    await waitFor(async () => (await L.hostView(host)).teamEvent.cleared === 2, { timeout: 5000, msg: 'két telefon kész' });
    allProblems.push(...await shot(host, '22-host-team-disaster', false));
    allProblems.push(...await shot(phones[0], '22b-phone-clock-paused'));

    // szint teljesítve
    await host.evaluate(() => window.__nerHost.socket.emit('debug:complete'));
    await phones[0].waitForSelector('#scr-inter.active');
    await phones[1].click('#ready-btn');
    allProblems.push(...await shot(phones[0], '09-phone-levelup'));
    allProblems.push(...await shot(host, '10-host-levelup', false));
    await host.click('#h-continue');
    await phones[0].waitForSelector('#scr-play.active');
    await sleep(500);
    await host.evaluate(() => window.__nerHost.socket.emit('debug:gameover'));
    await phones[0].waitForSelector('#scr-over.active');
    allProblems.push(...await shot(phones[0], '11-phone-gameover'));
    allProblems.push(...await shot(host, '12-host-gameover', false));
  } finally { await srv.stop(); }

  // ---------- 2. kör: hosszú címkék/parancsok, 360×640, 6 vezérlő ----------
  srv = await L.startServer({ contentDir: path.join(L.ROOT, 'test', 'fixtures', 'long'), env: { NER_EVENT_RATE: '0', NER_CMD_TIME_SCALE: '6' } });
  try {
    const host = await L.openHost(browser, srv.base, { errors });
    const phones = [];
    for (let i = 0; i < 3; i++) { const p = await L.openPhone(browser, srv.base, { errors, viewport: SMALL, label: 'small' + i }); await L.joinPhone(p, ['Hosszúnevűjátékos', 'Bé', 'Cé'][i]); phones.push(p); }
    await host.click('#h-start');
    for (const p of phones) await p.waitForSelector('#scr-play.active');
    await host.evaluate(() => window.__nerHost.socket.emit('debug:level', { level: 3 }));
    await sleep(300);
    await coverAllTypes(host, phones, 3);
    // a leghosszabb (45 karakteres) parancs megjelenítése
    for (let k = 0; k < 30; k++) {
      const t = await phones[0].textContent('#cmd-text');
      if (t.length >= 44) break;
      await host.evaluate(() => window.__nerHost.socket.emit('debug:level', { level: 3 }));
      await sleep(200);
    }
    for (let i = 0; i < 3; i++) allProblems.push(...await shot(phones[i], `13-small-360-long-${i + 1}`));
    // katasztrófák kis képernyőn (360×640)
    const sids = [];
    for (const p of phones) sids.push((await L.phoneView(p)).me.id);
    const strig = (i, type) => host.evaluate(([pid, t]) => window.__nerHost.socket.emit('debug:event', { playerId: pid, type: t, duration: 60000 }), [sids[i], type]);
    await strig(0, 'osszefogas'); await strig(1, 'eu_eljaras'); await strig(2, 'tisza');
    await phones[0].waitForSelector('#ov-osszefogas:not(.hidden)');
    await phones[1].waitForSelector('#ov-eu:not(.hidden)');
    await phones[2].waitForSelector('#ov-tisza:not(.hidden)');
    await sleep(800);
    const sn = ['15-small-osszefogas', '16-small-eu-eljaras', '17-small-tisza'];
    for (let i = 0; i < 3; i++) allProblems.push(...await shot(phones[i], sn[i], false), ...await disasterProblems(phones[i], sn[i]));
    await L.tapStars(phones[1], { touch: true, upTo: 4 });
    allProblems.push(...await shot(phones[1], '16b-small-eu-eljaras-solving', false));
    await L.clearOwnEvent(phones[2]);
    await waitFor(async () => !(await L.phoneView(phones[2])).event, { timeout: 5000, msg: 'Tisza vége' });
    await strig(2, 'pride');
    await phones[2].waitForSelector('#ov-pride:not(.hidden)');
    await sleep(2600);
    allProblems.push(...await shot(phones[2], '23-small-pride', false), ...await disasterProblems(phones[2], '23-small-pride'));
    await host.evaluate(() => window.__nerHost.socket.emit('debug:options', { eventRate: 0 }));
    // tablet
    const tab = await L.openPhone(browser, srv.base, { errors, viewport: { width: 768, height: 1024 }, label: 'tablet' });
    await host.evaluate(() => window.__nerHost.socket.emit('debug:gameover'));
    await host.click('#h-newgame');
    await L.joinPhone(tab, 'Tablet');
    await host.click('#h-start');
    await tab.waitForSelector('#scr-play.active');
    await host.evaluate(() => window.__nerHost.socket.emit('debug:level', { level: 3 }));
    allProblems.push(...await shot(tab, '14-tablet-play'));
  } finally { await srv.stop(); }

  allProblems.push(...await controlShots(browser, errors));

  await browser.close();
  if (errors.length) log('JS-hibák: ' + errors.join(' | '));
  log(allProblems.length ? `${allProblems.length} elrendezési probléma` : 'Nincs elrendezési probléma.');
  process.exit(allProblems.length || errors.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
