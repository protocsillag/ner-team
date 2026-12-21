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
    const act = document.querySelector('.screen.active');
    if (act && act.id === 'scr-play') {
      const pr = document.querySelector('#panel').getBoundingClientRect();
      document.querySelectorAll('#panel .card').forEach((c) => {
        const r = c.getBoundingClientRect();
        if (r.bottom > pr.bottom + 1 || r.right > pr.right + 1) out.push('kártya kilóg: ' + c.dataset.controlId);
        c.querySelectorAll('.knob-zone, .push, .switch, .track-zone, .vals').forEach((k) => {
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
    if (types.size >= 4) return true;
    const lvl = (await L.hostView(host)).level;
    await host.evaluate((l) => window.__nerHost.socket.emit('debug:level', { level: l }), lvl);
    await sleep(250);
  }
  return false;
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
    await trig(0, 'osszefogas');
    await phones[0].waitForSelector('#ov-osszefogas:not(.hidden)');
    await sleep(800);
    allProblems.push(...await shot(phones[0], '06-event-osszefogas', false));
    await trig(1, 'eu_eljaras');
    await phones[1].waitForSelector('#ov-eu:not(.hidden)');
    // mutassuk a "befagyott" állapotot egy mozdulat közben
    const v1 = await L.phoneView(phones[1]);
    const tgt = v1.panel.find((c) => c.type === 'toggle' || c.type === 'button');
    if (tgt) {
      const ctrl = bots.byId.get(tgt.id);
      await L.operate(phones[1], ctrl, tgt.type === 'toggle' ? !tgt.state : null);
      await sleep(250);
    }
    allProblems.push(...await shot(phones[1], '07-event-eu-eljaras', false));
    await trig(2, 'tisza');
    await phones[2].waitForSelector('#ov-tisza:not(.hidden)');
    const b = await (await phones[2].$('#ov-tisza canvas')).boundingBox();
    const pts = [];
    for (let k = 0; k <= 12; k++) pts.push({ x: b.x + 30 + k * ((b.width - 60) / 12), y: b.y + b.height * 0.55 + Math.sin(k) * 40 });
    await L.dragPath(phones[2], pts, true);
    allProblems.push(...await shot(phones[2], '08-event-tisza', false));
    allProblems.push(...await shot(host, '05-host-play', false));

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

  await browser.close();
  if (errors.length) log('JS-hibák: ' + errors.join(' | '));
  log(allProblems.length ? `${allProblems.length} elrendezési probléma` : 'Nincs elrendezési probléma.');
  process.exit(allProblems.length || errors.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
