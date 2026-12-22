'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadContent, normalizeControls, normalizeEvents, normalizeTexts, commandTexts } = require('../src/content');
const hungary = require('../public/js/hungary');
const { pickLanIp, listCandidates } = require('../src/net');

test('a mellékelt tartalom érvényes (nincs hiba)', () => {
  const c = loadContent(path.join(__dirname, '..', 'content'));
  const errors = c.problems.filter((p) => p.level === 'error');
  assert.deepEqual(errors, []);
  assert.ok(c.controls.length >= 20);
  for (const ctl of c.controls) assert.ok(ctl.label.length <= 22, ctl.label);
});

test('vezérlő-normalizálás: hibás elemek kihagyva, alapértékek', () => {
  const problems = [];
  const out = normalizeControls([
    { id: 'a', type: 'button', label: 'A', command: 'Nyomd!' },
    { id: 'a', type: 'button', label: 'B', command: 'Más!' }, // ismétlődő id
    { id: 'b', type: 'warp', label: 'X' }, // ismeretlen típus
    { id: 'c', type: 'toggle', label: 'C' }, // on/off hiányzik → alapértelmezett
    { id: 'd', type: 'dial', label: 'D', values: ['x'] }, // túl kevés érték
    { id: 'e', type: 'slider', label: 'E', values: ['1', '2', '3'], command: 'Csúszka' }, // {value} hiányzik
    { id: 'f', type: 'button', label: 'F', command: 'Nyomd!' }, // ismétlődő parancsszöveg
    null,
    { id: 'g', type: 'dial', label: 'G', values: ['a', 'b', 'c'], command: 'G: {value}!', extra: 'ismeretlen kulcs' },
  ], problems);
  assert.deepEqual(out.map((c) => c.id), ['a', 'c', 'e', 'g']);
  const c = out.find((x) => x.id === 'c');
  assert.equal(c.onLabel, 'BE'); assert.equal(c.offLabel, 'KI');
  assert.ok(out.find((x) => x.id === 'e').command.includes('{value}'));
  assert.ok(problems.some((p) => p.level === 'error'));
  assert.deepEqual(commandTexts(out.find((x) => x.id === 'g')).map((t) => t.text), ['G: a!', 'G: b!', 'G: c!']);
});

test('események és szövegek: alapértékek, ismeretlen kulcsok figyelmen kívül', () => {
  const p = [];
  const ev = normalizeEvents({ tisza: { title: 'Víz!' }, ufo: { title: 'x' } }, p);
  assert.equal(ev.tisza.title, 'Víz!');
  assert.ok(ev.tisza.captions.length > 0);
  assert.ok(ev.osszefogas.slogans.length > 0);
  assert.equal(ev.ufo, undefined);
  const t = normalizeTexts({ title: 'X', foo: 1 }, p);
  assert.equal(t.title, 'X');
  assert.equal(t.healthName, 'Kétharmad');
  assert.ok(t.levelUp.length > 0);
});

test('hiányzó/hibás fájlok nem omlasztják össze a betöltést', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ner-'));
  fs.writeFileSync(path.join(dir, 'controls.json'), '{ hibás json');
  const c = loadContent(dir);
  assert.equal(c.controls.length, 0);
  assert.ok(c.problems.some((p) => p.level === 'error'));
  assert.ok(c.texts.title);
});

test('LAN IP választás: HOST_IP felülírja, a Wi-Fi előnyt élvez a virtuális adapterekkel szemben', () => {
  assert.equal(pickLanIp({ HOST_IP: '10.1.2.3' }), '10.1.2.3');
  const ifaces = {
    lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
    docker0: [{ family: 'IPv4', address: '172.17.0.1', internal: false }],
    'vEthernet (WSL)': [{ family: 'IPv4', address: '172.22.16.1', internal: false }],
    'Wi-Fi': [{ family: 'IPv4', address: '192.168.1.42', internal: false }, { family: 'IPv6', address: 'fe80::1', internal: false }],
  };
  assert.equal(pickLanIp({}, ifaces), '192.168.1.42');
  assert.equal(listCandidates(ifaces)[0].name, 'Wi-Fi');
  assert.equal(pickLanIp({}, { lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }] }), '127.0.0.1');
});

test('nincs rázásra (mozgásérzékelőre) utaló szöveg – minden katasztrófa érintéses minijáték', () => {
  const fs = require('fs');
  const files = ['content/events.json', 'content/texts.json', 'public/phone.html', 'public/js/disasters.js', 'public/js/phone.js', 'src/content.js', 'test/fixtures/long/events.json'];
  for (const f of files) {
    const txt = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    assert.ok(!/rázd|rázás|DeviceMotion|devicemotion/i.test(txt), f + ' még rázásra utal');
  }
  const { events } = loadContent(path.join(__dirname, '..', 'content'));
  assert.match(events.osszefogas.subtitle, /Söpörd le/);
  assert.match(events.eu_eljaras.subtitle, /mérföldk/);
  assert.ok(events.osszefogas.slogans.length >= 6, 'legalább 6 tábla-szöveg');
});


test('új vezérlőtípusok normalizálása és hibái', () => {
  const problems = [];
  const out = normalizeControls([
    { id: 'a', type: 'choice', label: 'Választó', values: ['x', 'y', 'z'], icons: ['🅰️'], command: 'Választó: {value}!' },
    { id: 'b', type: 'choice', label: 'Térkép', layout: 'map', values: ['a', 'b', 'c'], command: 'Térkép: {value}!' }, // térképhez 5 kell
    { id: 'c', type: 'hold', label: 'Tartás', command: 'Tartsd a tartást!', ms: 99999 },
    { id: 'd', type: 'swipe', label: 'Húzás', dirs: ['north'], command: 'Húzd a húzást!' }, // rossz irány
    { id: 'e', type: 'swipe', label: 'Kettő', dirs: ['left', 'right'], command: 'Kettő: {value}!' }, // values kell
    { id: 'f', type: 'tapcount', label: 'Koppintás', command: 'Koppints {value}-t a koppintásra!' }, // alapértékek
    { id: 'g', type: 'tapcount', label: 'Sok', values: ['2', '99'], command: 'Sok {value}!' }, // tartományon kívül
    { id: 'h', type: 'keypad', label: 'Kód', values: ['1-2-3', '7-8-9'], command: 'Kód: {value}!' }, // 7-9 nincs a billentyűzeten
    { id: 'i', type: 'keypad', label: 'Kódok', values: ['1-2-3', '4-5'], command: 'Kódok: {value}!' }, // eltérő hossz
    { id: 'j', type: 'keypad', label: 'Jó kód', values: ['1-2-3', '4-5-6'], command: 'Jó kód: {value}!' },
    { id: 'k', type: 'crank', label: 'Tekerés', command: 'Tekerés: {value} kör!' },
    { id: 'l', type: 'drag', label: 'Ráhúzás', values: ['A', 'B'], command: 'Ráhúzás ide: {value}!' },
    { id: 'm', type: 'sign', label: 'Aláírás', command: 'Írd alá: aláírás!' },
    { id: 'n', type: 'button', label: 'Hankó', command: 'Hagyj ott mindenkit!' }, // nem nevezi meg a vezérlőt → figyelmeztetés
  ], problems);
  assert.deepEqual(out.map((c) => c.id), ['a', 'c', 'f', 'j', 'k', 'l', 'm', 'n']);
  const by = (id) => out.find((c) => c.id === id);
  assert.deepEqual(by('a').icons, ['🅰️', '', '']);
  assert.equal(by('c').ms, 3000, 'tartás ideje korlátozva');
  assert.deepEqual(by('f').values, ['2', '3', '4', '5']);
  assert.deepEqual(by('k').values, ['1', '2', '3']);
  assert.equal(by('j').codeLength, 3);
  assert.equal(by('j').digits, 6);
  assert.equal(by('m').hint, 'Aláírás');
  assert.deepEqual(commandTexts(by('m')), [{ text: 'Írd alá: aláírás!', value: null }]);
  assert.deepEqual(commandTexts(by('j')).map((t) => t.text), ['Jó kód: 1-2-3!', 'Jó kód: 4-5-6!']);
  for (const id of ['b', 'd', 'e', 'g', 'h', 'i']) assert.ok(problems.some((p) => p.level === 'error' && p.msg.includes(`(${id})`)), id + ' hiba');
  assert.ok(problems.some((p) => p.level === 'warn' && p.msg.includes('(n)') && p.msg.includes('nem nevezi meg')), 'megnevezés-figyelmeztetés');
  assert.ok(problems.some((p) => p.level === 'warn' && p.msg.includes('(c)') && p.msg.includes('ms')), 'ms figyelmeztetés');
});

test('a mellékelt tartalom: legfeljebb 8 sima gomb, minden új típus szerepel, Matolcsy megyeválasztó', () => {
  const c = loadContent(path.join(__dirname, '..', 'content'));
  assert.equal(c.problems.filter((p) => p.level === 'warn').length, 0, c.problems.map((p) => p.msg).join('\n'));
  assert.ok(c.controls.length >= 65);
  const count = (t) => c.controls.filter((x) => x.type === t).length;
  assert.ok(count('button') <= 8, 'gombok: ' + count('button'));
  for (const t of ['choice', 'hold', 'swipe', 'tapcount', 'drag', 'sign', 'crank', 'keypad', 'toggle', 'dial', 'slider']) assert.ok(count(t) >= 2, t);
  const m = c.controls.find((x) => x.id === 'matolcsy');
  assert.equal(m.type, 'choice');
  assert.equal(m.layout, 'map');
  assert.ok(m.values.includes('Zala') && m.values.includes('Pest'));
  assert.ok(m.values.every(hungary.findCounty), 'létező megyék');
  for (const ctl of c.controls) {
    for (const t of commandTexts(ctl)) assert.ok(t.text.length <= 44, t.text);
    for (const v of ctl.values || []) assert.ok(v.length <= 12 || ctl.type === 'dial' || ctl.type === 'slider', v);
  }
});

test('megyetérkép: 19 zárt, hézag nélkül illeszkedő megye, jól elkülönülő célok', () => {
  assert.equal(hungary.shapes.length, 19);
  for (const c of hungary.COUNTIES) {
    const arcs = c.arcs.map((a) => (a[0] === '-' ? hungary.ARCS[a.slice(1)].slice().reverse() : hungary.ARCS[a]));
    arcs.forEach((a, i) => assert.deepEqual(a[a.length - 1], arcs[(i + 1) % arcs.length][0], `${c.name}: a határ záródik`));
  }
  const total = hungary.centroid(hungary.outline).area;
  const sum = hungary.shapes.reduce((s, x) => s + x.c.area, 0);
  assert.ok(Math.abs(total - sum) < 0.01, 'a megyék kiadják az országot');
  assert.equal(hungary.findCounty('Szabolcs-Sz.'), 'szabolcs');
  assert.equal(hungary.findCounty('Győr'), 'gyor');
  assert.equal(hungary.findCounty('Atlantisz'), null);
  assert.deepEqual(hungary.resolve(['Vas', 'x1', 'Pest', 'x2', 'x3']).map((s) => s.id), ['vas', 'gyor', 'pest', 'zala', 'szabolcs']);
  const m = loadContent(path.join(__dirname, '..', 'content')).controls.find((x) => x.id === 'matolcsy');
  const t = hungary.resolve(m.values);
  for (let i = 0; i < 5; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(t[i].c.x - t[j].c.x, t[i].c.y - t[j].c.y) >= 18, `${m.values[i]}–${m.values[j]} túl közel`);
});

test('Pride-katasztrófa szövegei és a rövid csempeértékek ellenőrzése', () => {
  const { events } = loadContent(path.join(__dirname, '..', 'content'));
  assert.match(events.pride.title, /Pride/);
  assert.match(events.pride.subtitle, /Pecsételd/);
  assert.match(events.pride.cleared, /Betiltva/);
  assert.ok(events.pride.captions.length >= 3);
  const p = [];
  normalizeControls([
    { id: 'a', type: 'drag', label: 'Ráhúzás', values: ['Tizenegykar', 'B'], command: 'Ráhúzás ide: {value}!' },
    { id: 'b', type: 'choice', label: 'Választó', values: ['Tizenegykar', 'B'], command: 'Választó: {value}!' },
    { id: 'c', type: 'choice', layout: 'map', label: 'Térkép', values: ['Vas', 'Zala', 'Pest', 'Heves', 'Narnia'], command: 'Térkép: {value}!' },
  ], p);
  assert.ok(p.some((x) => x.level === 'warn' && x.msg.includes('Tizenegykar') && x.msg.includes('> 10')));
  assert.equal(p.filter((x) => x.msg.includes('Tizenegykar')).length, 1, 'csempén 11 karakter még jó');
  assert.ok(p.some((x) => x.level === 'warn' && x.msg.includes('Narnia')));
});
