'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { Game, MAX_PLAYERS, cleanName, LOBBY_GRACE_MS, EVENT_DEFS } = require('../src/game');
const { loadContent, isMomentary, normalizeControls, commandTexts, TYPE_TIME_BONUS } = require('../src/content');

const seed = loadContent(path.join(__dirname, '..', 'content'));
const long = loadContent(path.join(__dirname, 'fixtures', 'long'));

// determinisztikus véletlen
function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function mkGame(n, { content = long, options = {}, seedN = 1 } = {}) {
  const g = new Game({ content, rng: mulberry(seedN), options: { eventRate: 0, ...options } });
  const ps = [];
  for (let i = 0; i < n; i++) ps.push(g.join('Játékos' + i, null, 0).player);
  return { g, ps };
}

/** Amit a kliens a mozdulat végén küld egy adott célértékhez (index → darabszám / kód / irány). */
function performed(c, value) {
  if (c.type === 'tapcount' || c.type === 'crank') return Number(c.values[value]);
  if (c.type === 'keypad') return c.values[value].replace(/[^0-9]/g, '');
  if (c.type === 'swipe' && !c.values) return 0;
  return value;
}

/** Teljesíti az adott játékos parancsát a megfelelő játékos nevében. */
function solve(g, p, now) {
  const cmd = p.command;
  const ownerId = g.owner.get(cmd.controlId);
  return g.action(ownerId, cmd.controlId, performed(g.controlsById.get(cmd.controlId), cmd.value), now);
}

test('névtisztítás', () => {
  assert.equal(cleanName('  <b>Fecó</b>  '), 'bFecó/b');
  assert.equal(cleanName('Árvíztűrő tükörfúrógép123'), 'Árvíztűrő tükörf');
  assert.equal(cleanName(''), '');
});

test('csatlakozás: max 10 játékos, a 11. magyar hibaüzenetet kap', () => {
  const { g } = mkGame(MAX_PLAYERS);
  assert.equal(g.playerList.length, 10);
  const r = g.join('Tizenegyedik', null, 0);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'full');
  assert.match(r.error, /Megtelt/);
});

test('azonos nevek megkülönböztetése, üres név elutasítva', () => {
  const g = new Game({ content: seed });
  assert.equal(g.join('Viktor').player.name, 'Viktor');
  assert.equal(g.join('viktor').player.name, 'viktor 2');
  assert.equal(g.join('   ').ok, false);
});

test('indítás: legalább 2 játékos kell, solo módban 1 is elég', () => {
  const { g } = mkGame(1);
  assert.equal(g.start(0).ok, false);
  assert.equal(g.start(0, { solo: true }).ok, true);
  assert.equal(g.state, 'playing');
  assert.equal(g.level, 1);
});

test('játék közben nem lehet új játékos, de a token alapú visszalépés működik', () => {
  const { g, ps } = mkGame(3);
  g.start(0);
  assert.equal(g.join('Késő', null, 1).code, 'running');
  const panelBefore = ps[1].panel.slice();
  g.setConnected(ps[1].id, false, 100);
  assert.equal(ps[1].connected, false);
  assert.equal(ps[1].command, null);
  // senki parancsa nem célozhat lecsatlakozott játékos vezérlőjét
  for (const p of g.connectedPlayers) assert.notEqual(g.owner.get(p.command.controlId), ps[1].id);
  const r = g.join('', ps[1].token, 200);
  assert.equal(r.ok, true);
  assert.equal(r.reconnected, true);
  assert.equal(r.player.id, ps[1].id);
  assert.deepEqual(r.player.panel, panelBefore);
  assert.ok(r.player.command, 'visszalépés után új parancsot kap');
});

test('lobbiban lecsatlakozott játékos a türelmi idő után törlődik', () => {
  const { g, ps } = mkGame(2);
  g.setConnected(ps[0].id, false, 1000);
  g.tick(1000 + LOBBY_GRACE_MS - 1);
  assert.equal(g.playerList.length, 2);
  g.tick(1000 + LOBBY_GRACE_MS + 1);
  assert.equal(g.playerList.length, 1);
});

test('egyedi vezérlőkiosztás, panelméret szintenként nő (4 → 5 → 6)', () => {
  for (const n of [2, 4, 7, 10]) {
    const { g, ps } = mkGame(n);
    g.start(0);
    const all = ps.flatMap((p) => p.panel);
    assert.equal(new Set(all).size, all.length, 'minden vezérlő legfeljebb egyszer szerepel');
    assert.ok(ps.every((p) => p.panel.length === 4));
    for (const lvl of [2, 3, 4]) {
      g.levelComplete(0); g.forceContinue(0);
      assert.equal(g.level, lvl);
      const all2 = ps.flatMap((p) => p.panel);
      assert.equal(new Set(all2).size, all2.length);
      assert.ok(ps.every((p) => p.panel.length === Math.min(6, 3 + lvl)), `szint ${lvl}`);
    }
  }
});

test('kevés vezérlőnél kisebb panelek (graceful degradation)', () => {
  const { g, ps } = mkGame(10, { content: seed });
  assert.equal(g.start(0).ok, true);
  const per = Math.floor(seed.controls.length / 10);
  assert.ok(ps.every((p) => p.panel.length === Math.min(4, per)));
  const tiny = { ...seed, controls: seed.controls.slice(0, 3) };
  const g2 = new Game({ content: tiny, options: { eventRate: 0 } });
  for (let i = 0; i < 4; i++) g2.join('X' + i);
  assert.equal(g2.start(0).ok, false, '4 játékos, 3 vezérlő: nem indulhat');
});

test('a parancs soha nem kéri a már beállított állapotot, és nincs két parancs ugyanarra a vezérlőre', () => {
  for (let s = 1; s <= 30; s++) {
    const { g, ps } = mkGame(2 + (s % 9), { seedN: s });
    g.start(0);
    let now = 0;
    for (let k = 0; k < 150 && g.state === 'playing'; k++) {
      const targets = new Set();
      for (const p of g.connectedPlayers) {
        const cmd = p.command;
        assert.ok(cmd, 'mindenkinek van parancsa');
        assert.ok(!targets.has(cmd.controlId), 'egyedi célvezérlő');
        targets.add(cmd.controlId);
        const c = g.controlsById.get(cmd.controlId);
        if (!isMomentary(c)) assert.notEqual(g.controlState.get(c.id), cmd.value, 'nem a jelenlegi állapotot kéri');
        else assert.equal(g.controlState.get(c.id), null, 'pillanatnyi vezérlőnek nincs állapota');
        assert.ok(g.owner.has(cmd.controlId), 'kiosztott vezérlőre vonatkozik');
      }
      // véletlenszerű "rossz" mozdulatok + egy helyes
      const p = ps[k % ps.length];
      const id = p.panel[k % p.panel.length];
      const c = g.controlsById.get(id);
      const v = c.type === 'toggle' ? !g.controlState.get(id) : (c.type === 'dial' || c.type === 'slider') ? (g.controlState.get(id) + 1) % c.values.length : c.values ? performed(c, k % c.values.length) : performed(c, null);
      assert.equal(g.action(p.id, id, v, now).ok, true);
      if (g.state !== 'playing') break;
      const q = ps[(k * 7) % ps.length];
      if (q.command) solve(g, q, now);
      now += 50;
      if (g.state === 'interlevel') { g.forceContinue(now); }
    }
  }
});

test('a parancsok többnyire más játékos paneljére vonatkoznak', () => {
  const { g, ps } = mkGame(4, { seedN: 5 });
  g.start(0);
  let other = 0; let total = 0;
  for (let k = 0; k < 400; k++) {
    for (const p of ps) {
      if (g.state !== 'playing') { g.forceContinue(0); }
      if (!p.command) continue;
      total++; if (g.owner.get(p.command.controlId) !== p.id) other++;
      solve(g, p, 0);
    }
  }
  assert.ok(other / total > 0.6, `más paneljére: ${other}/${total}`);
  assert.ok(other < total, 'néha a sajátra is');
});

test('csak a saját panelen lévő vezérlőt lehet működtetni, hibás érték elutasítva', () => {
  const { g, ps } = mkGame(2);
  g.start(0);
  const foreign = ps[1].panel[0];
  assert.equal(g.action(ps[0].id, foreign, null, 0).ok, false);
  const dial = ps.flatMap((p) => p.panel.map((id) => ({ p, c: g.controlsById.get(id) }))).find((x) => x.c.type === 'dial' || x.c.type === 'slider');
  if (dial) {
    assert.equal(g.action(dial.p.id, dial.c.id, 99, 0).ok, false);
    assert.equal(g.action(dial.p.id, dial.c.id, 'abc', 0).ok, false);
  }
});

test('siker: haladás nő, új parancs jön; szint teljesítése → interlevel → Kész → következő szint', () => {
  const { g, ps } = mkGame(3, { options: { fixedTarget: 5 } });
  g.start(0);
  const before = ps[0].command.id;
  solve(g, ps[0], 10);
  assert.equal(g.progress, 1);
  assert.notEqual(ps[0].command.id, before);
  for (let i = 0; i < 4; i++) solve(g, ps[i % 3], 20);
  assert.equal(g.state, 'interlevel');
  assert.ok(g.message.length > 0);
  g.ready(ps[0].id, 30); g.ready(ps[1].id, 30);
  assert.equal(g.state, 'interlevel');
  g.setConnected(ps[2].id, false, 31); // a lecsatlakozott játékosra nem várunk
  assert.equal(g.state, 'playing');
  assert.equal(g.level, 2);
  assert.equal(ps[0].panel.length, 5);
});

test('szintcél a játékosszámmal és szinttel nő', () => {
  const g = new Game({ content: long });
  assert.equal(g.targetFor(1, 2), 26);
  assert.equal(g.targetFor(1, 10), 82);
  assert.ok(g.targetFor(3, 4) > g.targetFor(1, 4));
  assert.equal(g.cmdDuration(1), 12000);
  assert.equal(g.cmdDuration(10), 7000);
});

test('időtúllépés: életerő csökken, új parancs; 0-nál játék vége; új játék → lobbi', () => {
  const { g, ps } = mkGame(2, { options: { timeoutDamage: 30 } });
  g.start(0);
  const exp = ps[0].command.expiresAt;
  ps[1].command.expiresAt = exp; // típustól függően eltérhet a parancsidő
  g.tick(exp - 1);
  assert.equal(g.health, 100);
  g.tick(exp);
  assert.equal(g.health, 40, 'két játékos parancsa egyszerre jár le');
  assert.equal(g.stats.failed, 2);
  assert.ok(ps[0].command && ps[0].command.expiresAt > exp);
  ps[1].command.expiresAt = ps[0].command.expiresAt;
  g.tick(ps[0].command.expiresAt);
  assert.equal(g.health, 0);
  assert.equal(g.state, 'gameover');
  assert.ok(g.message.length > 0);
  assert.equal(ps[0].command, null);
  const hv = g.hostView(1);
  assert.equal(hv.state, 'gameover');
  g.newGame();
  assert.equal(g.state, 'lobby');
  assert.equal(g.playerList.length, 2);
  assert.equal(g.health, 100);
});

test('események életciklusa: indul, minden minijáték takarítható, lejárat → sebzés', () => {
  const { g, ps } = mkGame(3, { options: { eventDamage: 5 } });
  g.start(0);
  const e1 = g.startEvent(ps[0].id, 'osszefogas', 0);
  assert.ok(e1 && e1.clearable && e1.texts.length >= 6, 'elég tábla-szöveg');
  assert.equal(g.startEvent(ps[0].id, 'tisza', 0), null, 'egyszerre egy esemény/telefon');
  assert.equal(g.clearEvent(ps[0].id, 'rossz-id', 1), false);
  assert.equal(g.clearEvent(ps[0].id, e1.id, 1), true);
  assert.equal(ps[0].event, null);
  assert.equal(g.stats.eventsCleared, 1);
  assert.equal(g.clearEvent(ps[0].id, e1.id, 2), false, 'kétszer nem lehet elhárítani');

  // EU-eljárás: most már minijáték, takarítható
  const eu = g.startEvent(ps[1].id, 'eu_eljaras', 0);
  assert.equal(eu.clearable, true);
  assert.ok(eu.duration >= 12000 && eu.duration <= 16000, 'EU-időtartam: ' + eu.duration);
  assert.ok(eu.texts.length > 0);
  assert.equal(g.clearEvent(ps[1].id, eu.id, 1), true);
  assert.equal(g.stats.eventsCleared, 2);

  for (const type of Object.keys(EVENT_DEFS)) {
    const d = EVENT_DEFS[type];
    assert.ok(d.clearable, type + ' takarítható');
    assert.ok(d.minDur >= 10000 && d.maxDur <= 16000, type + ': 3–6 mp-es megoldáshoz bőven elég idő');
  }

  // lejárat → sebzés, három típusnál
  for (const p of ps) p.command.expiresAt = 1e9; // a parancsok ne járjanak le közben
  let hp = g.health;
  const types = ['osszefogas', 'eu_eljaras', 'tisza'];
  types.forEach((type, i) => g.startEvent(ps[i].id, type, 100, 5000));
  g.tick(5099);
  assert.ok(ps.every((p) => p.event), 'még tart');
  assert.equal(g.health, hp);
  g.tick(5100);
  assert.ok(ps.every((p) => !p.event), 'mind lejárt');
  assert.equal(g.health, hp - 3 * 5, 'minden el nem hárított katasztrófa sebez');
  assert.equal(g.stats.eventsFailed, 3);
  // lejárt eseményt már nem lehet elhárítani
  const late = g.startEvent(ps[0].id, 'eu_eljaras', 6000, 1000);
  hp = g.health;
  g.tick(7000);
  assert.equal(g.clearEvent(ps[0].id, late.id, 7001), false);
  assert.equal(g.health, hp - 5);
  assert.equal(g.startEvent('nincs', 'tisza', 0), null);
  assert.equal(g.startEvent(ps[0].id, 'ismeretlen', 0), null);
});

test('véletlen események: magasabb szinten gyakoribbak, és mindig minden telefont egyszerre érintenek', () => {
  const run = (level) => {
    const { g } = mkGame(9, { options: { eventRate: 1, fixedTarget: 1000 } });
    g.start(0);
    for (let l = 2; l <= level; l++) { g.levelComplete(0); g.forceContinue(0); }
    const types = [];
    let lastEnd = -Infinity;
    for (let t = 0; t < 180000; t += 200) {
      const before = g.stats.disasters;
      g.tick(t);
      if (g.stats.disasters > before) {
        const evs = g.connectedPlayers.map((p) => p.event);
        assert.ok(evs.every(Boolean), 'mind a 9 telefonon elindul');
        for (const k of ['type', 'startedAt', 'endsAt', 'duration']) assert.equal(new Set(evs.map((e) => e[k])).size, 1, 'azonos ' + k);
        assert.ok(t - lastEnd >= g.opts.eventBreather, 'van szünet két katasztrófa között');
        if (types.length) assert.notEqual(evs[0].type, types[types.length - 1], 'nem ugyanaz kétszer egymás után');
        types.push(evs[0].type);
      }
      if (g.teamEvent && t - g.teamEvent.startedAt > 4000) { for (const p of g.connectedPlayers) g.clearEvent(p.id, null, t); lastEnd = t; }
      for (const p of g.connectedPlayers) if (p.command) p.command.expiresAt = t + 1e6;
    }
    return { n: g.stats.disasters, types: new Set(types), g };
  };
  const a = run(1); const b = run(6);
  assert.ok(a.n >= 3, `1. szint: ${a.n}`);
  assert.ok(b.n > a.n, `6. szint: ${b.n} > ${a.n}`);
  assert.equal(b.types.size, 4, 'mind a négy típus előfordul');
  assert.equal(b.g.stats.eventsStarted, b.n * 9);
});

test('közös katasztrófa: áll a parancsok órája, és minden meg nem oldott telefon külön sebez', () => {
  const { g, ps } = mkGame(4);
  g.start(0);
  const left = ps.map((p) => p.command.expiresAt - 1000);
  const te = g.startTeamEvent('pride', 1000, 14000);
  assert.ok(te);
  assert.equal(g.startTeamEvent('tisza', 1100), null, 'egyszerre csak egy');
  assert.equal(g.pausedAt, 1000);
  assert.ok(ps.every((p) => p.event.type === 'pride' && p.event.cleared && p.event.texts.length));
  // ketten megoldják; az óra addig áll, amíg bárki dolgozik rajta
  assert.equal(g.clearEvent(ps[0].id, ps[0].event.id, 4000), true);
  assert.equal(g.clearEvent(ps[1].id, ps[1].event.id, 5000), true);
  assert.equal(g.pausedAt, 1000);
  const hv = g.hostView(5000);
  assert.deepEqual([hv.teamEvent.type, hv.teamEvent.total, hv.teamEvent.cleared, hv.teamEvent.failed], ['pride', 4, 2, 0]);
  assert.equal(hv.players[0].eventResult, 'cleared');
  // közben parancsot is lehet teljesíteni; az új parancs órája is csak a végén indul
  const cmd2 = ps[2].command.id;
  solve(g, ps[2], 6000);
  assert.notEqual(ps[2].command.id, cmd2);
  const dur2 = ps[2].command.duration;
  g.tick(14900);
  assert.equal(g.stats.failed, 0, 'szünet alatt nem jár le parancs');
  assert.equal(g.health, 100);
  g.tick(15000);
  assert.equal(g.health, 100 - 2 * 5, 'két telefon nem oldotta meg');
  assert.equal(g.stats.eventsFailed, 2);
  assert.equal(g.teamEvent, null);
  assert.equal(g.pausedAt, null);
  assert.equal(g.stats.failed, 0);
  for (const i of [0, 1, 3]) assert.equal(ps[i].command.expiresAt - 15000, left[i], 'ugyanannyi ideje maradt');
  assert.equal(ps[2].command.expiresAt - 15000, dur2);
  assert.match(g.feed[0].text, /2\/4 elhárítva – lemaradt: Játékos2, Játékos3/);
});

test('közös katasztrófa: lecsatlakozás, szintváltás és nagy csapat', () => {
  const { g, ps } = mkGame(2);
  g.start(0);
  g.startTeamEvent('tisza', 1000, 10000);
  g.clearEvent(ps[0].id, null, 2000);
  g.setConnected(ps[1].id, false, 3000);
  assert.equal(g.pausedAt, null, 'a kilépő nem tartja szünetben a játékot');
  assert.equal(g.teamEvent, null);
  g.join('', ps[1].token, 4000);
  g.startTeamEvent('eu_eljaras', 5000, 10000);
  g.levelComplete(6000);
  assert.equal(g.pausedAt, null); assert.equal(g.teamEvent, null);
  g.forceContinue(7000);
  assert.ok(ps.every((p) => p.command && !p.event));
  const big = mkGame(10).g;
  big.start(0);
  assert.equal(big.eventDamageFor(10), 3);
  big.startTeamEvent('pride', 0, 5000);
  big.tick(5000);
  assert.equal(big.health, 70, '10 telefon × 3');
  assert.equal(big.state, 'playing');
});

test('nézetek: a játékos csak a saját panelét és parancsát látja', () => {
  const { g, ps } = mkGame(2);
  g.start(0);
  const v = g.viewFor(ps[0].id, 5);
  assert.equal(v.state, 'playing');
  assert.equal(v.panel.length, 4);
  assert.deepEqual(v.panel.map((c) => c.id), ps[0].panel);
  assert.ok(v.command.text.length > 0);
  assert.equal(v.command.controlId, undefined, 'a cél vezérlő azonosítója nem szivárog ki');
  assert.equal(v.players.length, 2);
  assert.equal(v.players[0].token, undefined, 'token nem szivárog ki');
  assert.equal(g.viewFor('nincs'), null);
});

test('kilépés a lobbiban törli a játékost, játék közben csak lecsatlakoztat', () => {
  const { g, ps } = mkGame(3);
  g.leave(ps[2].id);
  assert.equal(g.playerList.length, 2);
  g.start(0);
  g.leave(ps[1].id, 5);
  assert.equal(g.playerList.length, 2);
  assert.equal(ps[1].connected, false);
});

test('szintváltáskor lecsatlakozott, majd visszatérő játékos szabad vezérlőket kap', () => {
  const { g, ps } = mkGame(3, { options: { fixedTarget: 2 } });
  g.start(0);
  solve(g, ps[0], 1); solve(g, ps[1], 2);
  assert.equal(g.state, 'interlevel');
  g.setConnected(ps[2].id, false, 3);
  g.ready(ps[0].id, 4); g.ready(ps[1].id, 4);
  assert.equal(g.state, 'playing');
  assert.equal(ps[2].panel.length, 0);
  g.join('', ps[2].token, 5);
  assert.equal(ps[2].panel.length, 5);
  const all = ps.flatMap((p) => p.panel);
  assert.equal(new Set(all).size, all.length);
  assert.ok(ps[2].command);
});


// ---------- új vezérlőtípusok ----------
const NEW_TYPES = normalizeControls([
  { id: 'ch', type: 'choice', label: 'Matolcsy', layout: 'map', values: ['Vas', 'Zala', 'Pest', 'Szabolcs', 'Békés'], command: 'Bújtasd el Matolcsyt {value} megyében!' },
  { id: 'ho', type: 'hold', label: 'Milliárdok', command: 'Ásd el a milliárdokat!', ms: 2000, icon: '⛏️' },
  { id: 'sw', type: 'swipe', label: 'CEU', dirs: ['left', 'right'], values: ['Bécsbe', 'Budapestre'], command: 'Költöztesd a CEU-t {value}!' },
  { id: 'sw1', type: 'swipe', label: 'Eresz', dirs: ['down'], command: 'Mássz le az ereszen!' },
  { id: 'tc', type: 'tapcount', label: 'Tender', values: ['2', '3', '4', '5'], command: 'Írj ki {value} tendert!' },
  { id: 'dr', type: 'drag', label: 'Cégeladás', values: ['Tiborcz', 'Mészáros', 'Szíjj'], command: 'Add el a cégedet neki: {value}!' },
  { id: 'si', type: 'sign', label: 'Státusztörvény', command: 'Írd alá a státusztörvényt!' },
  { id: 'cr', type: 'crank', label: 'Kisvasút', values: ['1', '2', '3'], command: 'Hajtsd a kisvasutat: {value} kör!' },
  { id: 'kp', type: 'keypad', label: 'Belgrádi vasút', values: ['3-1-4', '2-6-5'], command: 'Titkosítsd a belgrádi vasutat: {value}!' },
  { id: 'bt', type: 'button', label: 'Gomb', command: 'Nyomd a gombot!' },
  { id: 'tg', type: 'toggle', label: 'Kapcsoló', on: 'Kapcsoló be!', off: 'Kapcsoló ki!' },
  { id: 'di', type: 'dial', label: 'Tekerő', values: ['a', 'b', 'c'], command: 'Tekerő: {value}!' },
], []);
const newContent = { ...long, controls: NEW_TYPES };
const T = (id) => NEW_TYPES.find((c) => c.id === id);

function mkNew(n = 2, options = {}) {
  const { g, ps } = mkGame(n, { content: newContent, options: { panelSizes: [6], ...options } });
  g.start(0);
  return { g, ps };
}

test('új típusok: minden normalizálva, pillanatnyi típusok állapota null', () => {
  assert.equal(NEW_TYPES.length, 12);
  const { g } = mkNew(2);
  for (const c of NEW_TYPES) {
    const st = g.controlState.get(c.id);
    if (isMomentary(c)) assert.equal(st, null, c.id);
    else assert.notEqual(st, null, c.id);
  }
});

test('új típusok: parancsgenerálás – szöveg, érték, többletidő', () => {
  const { g, ps } = mkNew(2);
  for (const c of NEW_TYPES) {
    for (let k = 0; k < 8; k++) {
      const cmd = g.forceCommand(ps[0].id, c.id, k % (c.values ? c.values.length : 1), 100);
      assert.ok(cmd, c.id);
      assert.ok(commandTexts(c).some((t) => t.text === cmd.text && t.value === cmd.value), `${c.id}: "${cmd.text}" a lehetséges parancsok között`);
      assert.ok(!cmd.text.includes('{value}'));
      assert.equal(cmd.duration, g.cmdDuration(g.level, c.type));
      const bonus = TYPE_TIME_BONUS[c.type] || 0;
      assert.equal(cmd.duration, 12000 + bonus, c.id + ' időtartam');
    }
  }
  assert.ok(g.cmdDuration(1, 'hold') - g.cmdDuration(1, 'button') >= 2000, 'tartás +2 mp');
  assert.ok(g.cmdDuration(1, 'crank') - g.cmdDuration(1, 'button') >= 2000, 'tekerés +2 mp');
  assert.ok(g.cmdDuration(1, 'sign') - g.cmdDuration(1, 'button') >= 2000, 'aláírás +2 mp');
  // véletlen parancsok: egy vezérlőre csak egy parancs, értékek a tartományban
  const seen = new Map();
  for (let k = 0; k < 400; k++) {
    for (const p of ps) {
      const cmd = p.command;
      const c = g.controlsById.get(cmd.controlId);
      if (c.values) { assert.ok(Number.isInteger(cmd.value) && cmd.value >= 0 && cmd.value < c.values.length); }
      seen.set(c.id + ':' + cmd.value, true);
    }
    assert.notEqual(ps[0].command.controlId, ps[1].command.controlId, 'nincs két parancs ugyanarra a vezérlőre');
    solve(g, ps[k % 2], k);
    if (g.state !== 'playing') g.forceContinue(k);
  }
  for (const id of ['ch', 'tc', 'dr', 'kp', 'sw']) {
    const c = T(id);
    const vals = c.values.map((_, i) => seen.has(id + ':' + i)).filter(Boolean).length;
    assert.ok(vals >= 2, `${id}: különböző értékeket kér (${vals})`);
  }
});

test('új típusok: helyes mozdulat teljesít, rossz érték nem (és "rossz!" jelzést kap)', () => {
  const { g, ps } = mkNew(2);
  const fx = [];
  g.on('fx', (e) => fx.push(e));
  const owner = (id) => g.owner.get(id);
  const cases = [
    ['ch', 3, 1, 3],
    ['sw', 0, 1, 0],
    ['tc', 2, 3, 4], // index 2 = "4" → 4 koppintás; 3 koppintás rossz
    ['dr', 1, 0, 1],
    ['cr', 2, 2, 3],
    ['kp', 1, '314', '265'],
  ];
  for (const [id, idx, wrong, right] of cases) {
    const cmd = g.forceCommand(ps[0].id, id, idx, 10);
    const prog = g.progress;
    fx.length = 0;
    const r1 = g.action(owner(id), id, wrong, 11);
    assert.equal(r1.ok, true, id + ': rossz érték is érvényes mozdulat');
    assert.equal(r1.matched, false, id + ': rossz érték nem teljesít');
    assert.equal(ps[0].command.id, cmd.id, id + ': a parancs marad');
    assert.equal(g.progress, prog);
    assert.ok(fx.some((e) => e.kind === 'miss' && e.controlId === id && e.playerId === owner(id)), id + ': miss jelzés');
    const r2 = g.action(owner(id), id, right, 12);
    assert.equal(r2.matched, true, id + ': helyes érték teljesít');
    assert.equal(g.progress, prog + 1);
    assert.notEqual(ps[0].command.id, cmd.id);
    assert.equal(g.controlState.get(id), null, id + ': nincs tartós állapot');
  }
  // érték nélküli pillanatnyi típusok
  for (const id of ['ho', 'si', 'sw1', 'bt']) {
    g.forceCommand(ps[1].id, id, null, 20);
    const prog = g.progress;
    assert.equal(g.action(owner(id), id, id === 'sw1' ? 0 : null, 21).matched, true, id);
    assert.equal(g.progress, prog + 1);
  }
  // ugyanaz a mozdulat újra (nincs parancs) → nem teljesít, de nem is hiba
  assert.equal(g.action(owner('ho'), 'ho', null, 22).matched, false);
});

test('új típusok: érvénytelen értékek elutasítva', () => {
  const { g } = mkNew(2);
  const o = (id) => g.owner.get(id);
  const bad = {
    ch: [5, -1, 'abc', null, true, 1.5],
    sw: [2, null, 'left'],
    sw1: [1, 'down'],
    tc: [0, -2, 'x', null, 1.5, 999],
    dr: [3, null, '1x'],
    cr: [0, null, 'kör'],
    kp: [314, null, '', 'abc', '1234567890'],
    tg: ['igen', 1],
    di: [7, 'b'],
  };
  for (const [id, vals] of Object.entries(bad)) {
    for (const v of vals) assert.equal(g.action(o(id), id, v, 1).ok, false, `${id}: ${JSON.stringify(v)} elutasítva`);
  }
  // nem létező darabszám/kód: érvényes mozdulat, de egyik opció sem
  assert.equal(g.action(o('tc'), 'tc', 6, 1).ok, true);
  assert.equal(g.action(o('kp'), 'kp', '111', 1).ok, true);
});

test('pillanatnyi vezérlő: ugyanazt az értéket nem kéri kétszer egymás után', () => {
  const { g, ps } = mkNew(2);
  const c = T('ch');
  let last = null;
  for (let k = 0; k < 30; k++) {
    const cmd = g.issueCommand(ps[0], k);
    if (!cmd || cmd.controlId !== 'ch') { g.lastValue.set('ch', last); continue; }
    if (last != null) assert.notEqual(cmd.value, last);
    last = cmd.value;
    assert.ok(cmd.value >= 0 && cmd.value < c.values.length);
  }
});

test('teszt-segédek: forcePanel cserél, forceCommand nem duplikál', () => {
  const { g, ps } = mkGame(3, { options: { panelSizes: [4] } });
  g.start(0);
  const target = ps[1].panel[0];
  const mine = ps[0].panel[0];
  g.forcePanel(ps[0].id, [target], 1);
  assert.equal(ps[0].panel[0], target);
  assert.ok(ps[1].panel.includes(mine), 'a kiszorított vezérlő a másik játékoshoz kerül');
  assert.equal(g.owner.get(target), ps[0].id);
  const all = ps.flatMap((p) => p.panel);
  assert.equal(new Set(all).size, all.length);
  assert.ok(ps.every((p) => p.panel.length === 4));
  const cmd = g.forceCommand(ps[2].id, target, null, 2);
  assert.equal(ps[2].command.controlId, target);
  assert.ok(cmd);
  const targets = g.connectedPlayers.map((p) => p.command && p.command.controlId);
  assert.equal(targets.filter((t) => t === target).length, 1);
});
