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
    ok(`botok valódi UI-mozdulatokkal teljesítettek ${hv1.stats.completed} parancsot (${bots.stats.ops} mozdulat, ${bots.stats.transitions} szintváltás/katasztrófa miatt megszakadt), elérték a(z) ${hv1.level}. szintet; Kész gomb: ${bots.stats.readies}×; véletlen események: ${hv1.stats.eventsStarted} (host látta: ${sawEvent ? 'igen' : 'nem'}), bot által elhárítva: ${bots.stats.cleared}`);
    if (bots.stats.unknown) log('  ! ismeretlen parancsszöveg: ' + bots.stats.unknown);
    if (bots.stats.errors.length) log('  ! bot-hibák (nem fatális): ' + bots.stats.errors.slice(0, 5).join(' | '));
    const panelSize = await phones[0].$$eval('#panel .card', (l) => l.length);
    log(`  panelméret a(z) ${hv1.level}. szinten: ${panelSize}`);

    // ---- Események ----
    await host.evaluate(() => window.__nerHost.socket.emit('debug:options', { eventRate: 0 }));
    // a botok katasztrófa közben is megállhatnak: az életerőt visszatöltjük, hogy a mérések tiszta lappal induljanak
    const fullHealth = async () => { await host.evaluate(() => window.__nerHost.socket.emit('debug:health', { health: 100 })); await waitFor(async () => (await L.hostView(host)).health === 100, { timeout: 3000, msg: 'életerő visszatöltve' }); };
    log(`  botos játék után: életerő ${hv1.health}, sikertelen katasztrófa ${hv1.stats.eventsFailed}, lejárt parancs ${hv1.stats.failed}`);
    await fullHealth();
    const ids = [];
    for (const p of phones) ids.push((await L.phoneView(p)).me.id);
    const trigger = (i, type, duration) => host.evaluate(([pid, t, d]) => window.__nerHost.socket.emit('debug:event', { playerId: pid, type: t, duration: d }), [ids[i], type, duration]);
    // a parancsok ne fogyasszák el az életet az eseményteszt alatt
    await host.evaluate(() => window.__nerHost.socket.emit('debug:options', { cmdTimeScale: 10 }));
    const waitNoEvent = (p) => waitFor(async () => !(await L.phoneView(p)).event, { timeout: 20000, msg: 'esemény vége' });
    for (const p of phones) await waitNoEvent(p);
    await fullHealth();
    const p0 = phones[0]; const p1 = phones[N > 1 ? 1 : 0];

    const blockedPanel = (p, ovId) => p.evaluate((id) => { const c = document.querySelector('#panel .card'); const r = c.getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(el && el.closest('#' + id)); }, ovId);
    const evOf = async (p) => (await L.phoneView(p)).event;

    // 1. Ellenzéki összefogás – táblák lesöprése egérrel
    let cleared0 = (await L.hostView(host)).stats.eventsCleared;
    await trigger(0, 'osszefogas', 40000);
    await p0.waitForSelector('#ov-osszefogas:not(.hidden)');
    await host.waitForSelector('#h-alert:not(.hidden)');
    const alertTxt = await host.textContent('#h-alert');
    assert(/összefogás/i.test(alertTxt), 'host esemény-jelzés: ' + alertTxt);
    assert(await blockedPanel(p0, 'ov-osszefogas'), 'a táblák eltakarják a pultot');
    const sub0 = await p0.textContent('#ov-osszefogas .ov-sub');
    assert(/Söpörd le/.test(sub0), 'alcím: ' + sub0);
    const signs = await L.signsLeft(p0);
    assert(signs >= 6 && signs <= 8, 'táblák száma 6–8: ' + signs);
    // koppintás és rövid húzás a pulton belül: a tábla visszaugrik, nem tűnik el
    const t0s = await L.topSign(p0);
    await L.tapAt(p0, t0s.x, t0s.y, false);
    await L.flingSign(p0, { touch: false, mode: 'short' });
    await sleep(350);
    assert((await L.signsLeft(p0)) === signs, 'koppintás / rövid húzás nem tünteti el a táblát');
    // lassú húzás a képernyő szélén túlra (egér)
    await L.flingSign(p0, { touch: false, mode: 'drag' });
    await sleep(100);
    assert((await L.signsLeft(p0)) === signs - 1, 'a szélen túlra húzott tábla eltűnik');
    // gyors pöccintés (egér)
    await L.flingSign(p0, { touch: false, mode: 'fling' });
    await sleep(100);
    assert((await L.signsLeft(p0)) === signs - 2, 'a pöccintett tábla elrepül');
    assert(await evOf(p0), 'még nincs vége, amíg maradt tábla');
    const ts0 = Date.now();
    await L.flingAll(p0, { touch: false, mode: 'fling' });
    await waitFor(async () => !(await evOf(p0)), { timeout: 5000, msg: 'minden tábla lesöpörve → összefogás vége' });
    const tSigns = Date.now() - ts0;
    await p0.waitForSelector('#ov-osszefogas.hidden', { state: 'attached', timeout: 3000 });
    assert((await L.hostView(host)).stats.eventsCleared === cleared0 + 1, 'host statisztika: elhárítva');
    ok(`Ellenzéki összefogás: ${signs} tábla takarja a pultot (host is jelzi); koppintásra/rövid húzásra visszaugrik, egérrel szélen túlra húzva és pöccintve eltűnik (a maradék ${tSigns} ms alatt)`);

    // 2. Ellenzéki összefogás – érintéssel (CDP touch): húzás a szélen túl + pöccintés
    await trigger(N > 1 ? 1 : 0, 'osszefogas', 40000);
    await p1.waitForSelector('#ov-osszefogas:not(.hidden)');
    const s1 = await L.signsLeft(p1);
    await L.flingSign(p1, { touch: true, mode: 'short' });
    await sleep(350);
    assert((await L.signsLeft(p1)) === s1, 'érintés: rövid húzásra visszaugrik');
    await L.flingSign(p1, { touch: true, mode: 'drag' });
    await sleep(100);
    assert((await L.signsLeft(p1)) === s1 - 1, 'érintés: szélen túlra húzva eltűnik');
    await L.flingAll(p1, { touch: true, mode: 'fling' });
    await waitFor(async () => !(await evOf(p1)), { timeout: 5000, msg: 'érintéssel lesöpörve' });
    ok('Ellenzéki összefogás: érintéssel (touch) is lesöpörhető – húzás a szélen túlra és pöccintés');

    // 3. EU-eljárás – mérföldkövek sorrendben (érintés)
    cleared0 = (await L.hostView(host)).stats.eventsCleared;
    await trigger(0, 'eu_eljaras', 40000);
    await p0.waitForSelector('#ov-eu:not(.hidden)');
    assert(await p0.evaluate(() => document.body.classList.contains('eu-frozen')), 'befagyott pult');
    assert(await blockedPanel(p0, 'ov-eu'), 'az EU-fagy blokkolja a pultot');
    await host.waitForFunction(() => /EU/.test(document.querySelector('#h-alert').textContent));
    let stars = await L.euStars(p0);
    assert(stars.length === 8, '8 csillag: ' + stars.length);
    assert(stars.every((st) => st.w >= 44 && st.h >= 44), 'csillagok legalább 44 px-esek: ' + stars.map((st) => Math.round(st.w)).join(','));
    const vp0 = p0.viewportSize();
    assert(stars.every((st) => st.x - st.w / 2 >= 0 && st.x + st.w / 2 <= vp0.width && st.y + st.h / 2 <= vp0.height), 'csillagok a képernyőn belül');
    // egyértelmű cél: nagy utasítás, kiemelt következő csillag, mutató ujj, számláló
    const eu = () => p0.evaluate(() => { const f = document.querySelector('.eu-finger'); const nx = [...document.querySelectorAll('.eu-star.next')]; const fr = f.getBoundingClientRect(); const nr = nx[0] && nx[0].getBoundingClientRect(); return { goal: document.querySelector('.eu-goal').textContent, goalPx: parseFloat(getComputedStyle(document.querySelector('.eu-goal')).fontSize), next: nx.map((e) => e.dataset.n).join(), count: document.querySelector('.eu-count').textContent, finger: !f.classList.contains('hidden'), dist: nr ? Math.hypot((fr.left + fr.right - nr.left - nr.right) / 2, (fr.top + fr.bottom - nr.top - nr.bottom) / 2) : 999 }; });
    let g0 = await eu();
    assert(g0.goal === 'Koppints a csillagokra 1-től 8-ig!' && g0.goalPx >= 20, 'nagy utasítás: ' + JSON.stringify(g0));
    assert(g0.next === '1' && g0.count === '0 / 8' && g0.finger && g0.dist < 60, 'az ujj az 1-es csillagra mutat: ' + JSON.stringify(g0));
    // rossz sorrend: 1, 2, majd 5 → visszalép egyet, nincs megoldva
    await L.tapStars(p0, { touch: true, upTo: 2 });
    stars = await L.euStars(p0);
    assert(stars.filter((st) => st.done).length === 2, 'két mérföldkő teljesítve');
    g0 = await eu();
    assert(g0.next === '3' && g0.count === '2 / 8' && !g0.finger, 'számláló és a következő csillag kiemelése: ' + JSON.stringify(g0));
    await sleep(2700);
    g0 = await eu();
    assert(g0.finger && g0.dist < 60, 'tétlenség után az ujj a 3-asra mutat: ' + JSON.stringify(g0));
    const five = stars.find((st) => st.n === 5);
    await L.tapAt(p0, five.x, five.y, true);
    await sleep(150);
    stars = await L.euStars(p0);
    assert(stars.filter((st) => st.done).length === 1, 'rossz koppintás visszavon egy mérföldkövet');
    assert(await evOf(p0), 'rossz koppintásra nincs megoldva');
    const ts1 = Date.now();
    await L.tapStars(p0, { touch: true });
    await waitFor(async () => !(await evOf(p0)), { timeout: 5000, msg: 'mérföldkövek teljesítve → EU-eljárás vége' });
    const tEu = Date.now() - ts1;
    const solvedTxt = await p0.textContent('#ov-eu .eu-caption');
    assert(/Források feloldva/.test(solvedTxt), 'feloldva felirat: ' + solvedTxt);
    await p0.waitForSelector('#ov-eu.hidden', { state: 'attached', timeout: 3000 });
    assert(!(await p0.evaluate(() => document.body.classList.contains('eu-frozen'))), 'kiolvadt a pult');
    assert((await L.hostView(host)).stats.eventsCleared === cleared0 + 1, 'host: EU elhárítva');
    ok(`EU-eljárás: blokkolja a pultot, 8 ≥44 px-es csillag; rossz sorrend visszavon egyet és nem old meg; sorban koppintva (${tEu} ms) "Források feloldva!", a pult kiolvad`);

    // 4. EU-eljárás – egérrel
    await trigger(N > 1 ? 1 : 0, 'eu_eljaras', 40000);
    await p1.waitForSelector('#ov-eu:not(.hidden)');
    await L.tapStars(p1, { touch: false });
    await waitFor(async () => !(await evOf(p1)), { timeout: 5000, msg: 'EU egérrel feloldva' });
    ok('EU-eljárás: egérrel is feloldható');

    // 5. Árad a Tisza – törlés ujjal (touch)
    await trigger(0, 'tisza', 40000);
    await p0.waitForSelector('#ov-tisza:not(.hidden)');
    assert(await blockedPanel(p0, 'ov-tisza'), 'a víz eltakarja a vezérlőket');
    // egy rövid húzás még kevés
    const b = await (await p0.$('#ov-tisza canvas')).boundingBox();
    await L.dragPath(p0, [{ x: b.x + 20, y: b.y + 40 }, { x: b.x + 120, y: b.y + 40 }], true);
    await sleep(300);
    assert(await evOf(p0), 'egy rövid törlés még kevés');
    await L.wipe(p0, { touch: true });
    await waitFor(async () => !(await evOf(p0)), { timeout: 5000, msg: 'letörölve' });
    ok('Árad a Tisza: eltakarja a pultot, ujjal (touch) letörölhető ~70%-ig, egy rövid húzás kevés');

    // 6. Árad a Tisza – egérrel is
    await trigger(N > 1 ? 1 : 0, 'tisza', 40000);
    await p1.waitForSelector('#ov-tisza:not(.hidden)');
    await L.wipe(p1, { touch: false });
    await waitFor(async () => !(await evOf(p1)), { timeout: 5000, msg: 'egérrel letörölve' });
    ok('Árad a Tisza: egérrel/pointerrel is letörölhető');

    // 6b. Budapest Pride – BETILTVA pecsét a mozgó felvonulókra, érintéssel és egérrel
    for (const [i, touch] of [[0, true], [N > 1 ? 1 : 0, false]]) {
      const pp = phones[i];
      cleared0 = (await L.hostView(host)).stats.eventsCleared;
      await trigger(i, 'pride', 40000);
      await pp.waitForSelector('#ov-pride:not(.hidden)');
      assert(await blockedPanel(pp, 'ov-pride'), 'a felvonulás eltakarja a pultot');
      await host.waitForFunction(() => /Pride/.test(document.querySelector('#h-alert').textContent));
      assert(/Pecsételd/.test(await pp.textContent('#ov-pride .ov-sub')), 'Pride utasítás');
      const m0 = await L.marchers(pp);
      assert(m0.length === 8 && m0.every((m) => m.w >= 64), `8 legalább 64 px-es felvonuló: ${m0.length} db, ${Math.round(m0[0].w)} px`);
      await sleep(400);
      const m1 = await L.marchers(pp);
      assert(m1[0].x > m0[0].x + 10, 'a felvonulók haladnak');
      // üres helyre (címdoboz) koppintva nincs pecsét
      const tb = await (await pp.$('#ov-pride .ov-title-box')).boundingBox();
      await L.tapAt(pp, tb.x + tb.width / 2, tb.y + 10, touch);
      assert((await L.marchers(pp)).length === 8, 'mellékoppintás nem pecsétel');
      if (touch) { // aki átér, az balról újra bejön
        await waitFor(() => pp.evaluate(() => document.querySelector('#ov-pride').classList.contains('crossed')), { timeout: 8000, msg: 'átérő felvonuló' });
        assert((await L.marchers(pp)).length === 8, 'az átérő visszajön');
      }
      const tp = Date.now();
      assert((await L.stampMarchers(pp, { touch, max: 3 })) === 3, 'három pecsét');
      assert(/^3 \/ 8/.test(await pp.textContent('#ov-pride .pride-count')), 'Pride számláló');
      assert(await evOf(pp), 'három pecsét még kevés');
      await L.stampMarchers(pp, { touch });
      await waitFor(async () => !(await evOf(pp)), { timeout: 5000, msg: 'Pride betiltva' });
      assert(/Betiltva/.test(await pp.textContent('#ov-pride .pride-caption')), 'Pride záró felirat');
      assert((await L.hostView(host)).stats.eventsCleared === cleared0 + 1, 'host: Pride elhárítva');
      ok(`Budapest Pride: 8 mozgó felvonuló, ${touch ? 'érintéssel' : 'egérrel'} lepecsételhető (${Date.now() - tp} ms), mellékoppintás nem számít`);
      await pp.waitForSelector('#ov-pride.hidden', { state: 'attached', timeout: 3000 });
    }

    // 6c. Közös katasztrófa: minden telefonon ugyanaz, egyszerre; áll az óra; telefononként sebez
    const team = (type, duration) => host.evaluate(([t, d]) => window.__nerHost.socket.emit('debug:teamevent', { type: t, duration: d }), [type, duration]);
    const barW = (p) => p.evaluate(() => parseFloat(document.querySelector('#cmd-timer').style.width));
    for (const type of ['pride', 'eu_eljaras', 'osszefogas', 'tisza']) {
      await team(type, 30000);
      for (const p of phones) await p.waitForSelector('.overlay:not(.hidden)', { timeout: 3000 });
      const evs = []; for (const p of phones) evs.push(await evOf(p));
      assert(evs.every((e) => e && e.type === type && e.startedAt === evs[0].startedAt && e.endsAt === evs[0].endsAt), type + ': minden telefonon azonos típus, kezdet és vég');
      await host.waitForFunction((n) => new RegExp(`MINDENKI.*0 / ${n}`).test(document.querySelector('#h-alert.team').textContent), N);
      const w0 = await barW(p0);
      await sleep(700);
      assert(Math.abs((await barW(p0)) - w0) < 0.2 && (await p0.isVisible('.cmd-paused')), type + ': áll a parancs órája');
      await Promise.all(phones.map((p) => L.clearOwnEvent(p)));
      await waitFor(async () => !(await L.hostView(host)).teamEvent, { timeout: 15000, msg: type + ': mindenki elhárította' });
      await waitFor(async () => !(await p0.isVisible('.cmd-paused')), { timeout: 3000, msg: 'újra jár az óra' });
      for (const p of phones) await waitFor(() => p.evaluate(() => !document.querySelector('.overlay:not(.hidden)')), { timeout: 3000, msg: 'overlay eltűnik' });
    }
    ok(`közös katasztrófa (mind a 4 típus): ${N} telefonon egyszerre indul, azonos ideig tart, közben áll a parancsok órája, a kivetítő közös eseményként jelzi`);
    if (N > 1) {
      // életerő vissza 100-ra, hogy a sebzés pontosan mérhető legyen
      await fullHealth();
      await team('eu_eljaras', 5000);
      await p0.waitForSelector('#ov-eu:not(.hidden)');
      await L.tapStars(p0, { touch: true });
      await waitFor(async () => (await L.hostView(host)).players[0].eventResult === 'cleared', { timeout: 3000, msg: 'p0 elhárította' });
      await p0.waitForSelector('#ov-eu.hidden', { state: 'attached', timeout: 3000 });
      assert(await p0.isVisible('.cmd-paused'), 'amíg más dolgozik rajta, az óra mindenkinél áll');
      await waitFor(async () => !(await L.hostView(host)).teamEvent, { timeout: 8000, msg: 'közös katasztrófa lejár' });
      const per = Math.min(5, Math.max(2, Math.round(25 / N)));
      const hh = (await L.hostView(host)).health;
      assert(hh === 100 - (N - 1) * per, `minden le nem küzdött telefon külön sebez: 100 → ${hh} (várt: ${N - 1} × ${per})`);
      ok(`közös katasztrófa: aki megoldja, az nem sebez; a többi ${N - 1} telefon egyenként ${per}-t (100 → ${hh})`);
      await fullHealth();
    }

    // 7. Megoldatlan katasztrófa lejár → sebez (mind a négy típus)
    for (const type of ['osszefogas', 'eu_eljaras', 'tisza', 'pride']) {
      const hb = await L.hostView(host);
      await trigger(0, type, 2500);
      await p0.waitForSelector('.overlay:not(.hidden)');
      await waitFor(async () => !(await evOf(p0)), { timeout: 8000, msg: type + ' lejár' });
      const ha = await L.hostView(host);
      assert(ha.stats.eventsFailed === hb.stats.eventsFailed + 1, type + ': eventsFailed nő');
      assert(ha.health < hb.health, `${type}: életerő csökken (${hb.health} → ${ha.health})`);
      await waitFor(async () => !(await L.activeOverlay(p0)) && (await p0.evaluate(() => !document.querySelector('.overlay:not(.hidden)'))), { timeout: 3000, msg: type + ' overlay eltűnik' });
    }
    assert(!(await p0.evaluate(() => document.body.classList.contains('eu-frozen'))), 'lejárt EU után kiolvad');
    ok('megoldatlan katasztrófa (mind a négy) lejártakor sebez, és az overlay eltűnik');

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
