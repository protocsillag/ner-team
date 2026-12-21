'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadContent, normalizeControls, normalizeEvents, normalizeTexts, commandTexts } = require('../src/content');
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
