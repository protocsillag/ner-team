'use strict';
// Tartalom betöltése és normalizálása (controls.json, events.json, texts.json).
// A kód csak a sémára támaszkodik; ismeretlen kulcsokat figyelmen kívül hagyunk.

const fs = require('fs');
const path = require('path');

const CONTROL_TYPES = ['button', 'toggle', 'dial', 'slider'];
const EVENT_TYPES = ['osszefogas', 'eu_eljaras', 'tisza'];
const LIMITS = {
  label: 22,
  command: 60, // hosszabbat elfogadunk, de figyelmeztetünk 44 felett
  commandWarn: 44,
  value: 16,
  dialMin: 3, dialMax: 5,
  sliderMin: 3, sliderMax: 6,
  recommendedControls: 60,
};

const DEFAULT_EVENTS = {
  osszefogas: {
    title: 'Ellenzéki összefogás!',
    subtitle: 'Söpörd le a tüntetőtáblákat!',
    slogans: ['Elég volt!', 'Fogjunk össze!', 'Közös jelölt!', 'Mondjon le!'],
  },
  eu_eljaras: {
    title: 'EU jogállamisági eljárás',
    subtitle: 'Teljesítsd a mérföldköveket sorban!',
    captions: ['Forrás felfüggesztve', 'Befagyasztva'],
  },
  tisza: {
    title: 'Árad a Tisza!',
    subtitle: 'Töröld le a vizet az ujjaddal!',
    captions: ['Vízszint: kritikus'],
  },
};

const DEFAULT_TEXTS = {
  title: 'NER-team',
  subtitle: 'Rontsd el Magyarországot – csapatban!',
  intro: 'Kiabáld be a parancsodat a többieknek, mielőtt lejár az idő!',
  healthName: 'Kétharmad',
  levelUp: ['Szint teljesítve! Haladunk tovább.'],
  gameOver: ['Elfogyott a kétharmad.'],
};

const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
const strArr = (v) => Array.isArray(v) ? v.filter(isStr).map((s) => s.trim()) : [];

function readJson(file, fallback, problems) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    return JSON.parse(raw);
  } catch (e) {
    problems.push({ level: e.code === 'ENOENT' ? 'warn' : 'error', msg: `${path.basename(file)}: ${e.code === 'ENOENT' ? 'nem található' : 'hibás JSON – ' + e.message}` });
    return fallback;
  }
}

/** Egy vezérlő normalizálása. Visszaadja a normalizált objektumot vagy null-t (ha használhatatlan). */
function normalizeControl(c, idx, problems) {
  const where = `controls[${idx}]${c && c.id ? ` (${c.id})` : ''}`;
  const err = (msg) => problems.push({ level: 'error', msg: `${where}: ${msg}` });
  const warn = (msg) => problems.push({ level: 'warn', msg: `${where}: ${msg}` });
  if (!c || typeof c !== 'object') { err('nem objektum'); return null; }
  if (!isStr(c.id)) { err('hiányzó id'); return null; }
  if (!CONTROL_TYPES.includes(c.type)) { err(`ismeretlen type: ${c.type}`); return null; }
  if (!isStr(c.label)) { err('hiányzó label'); return null; }
  const label = c.label.trim();
  if (label.length > LIMITS.label) warn(`label túl hosszú (${label.length} > ${LIMITS.label}): "${label}"`);
  const out = { id: c.id.trim(), type: c.type, label };
  if (isStr(c.source)) out.source = c.source.trim();
  if (isStr(c.note)) out.note = c.note.trim();
  const checkCmd = (s, name) => {
    if (s.length > LIMITS.command) warn(`${name} nagyon hosszú (${s.length} karakter)`);
    else if (s.length > LIMITS.commandWarn) warn(`${name} hosszabb ${LIMITS.commandWarn} karakternél (${s.length}): "${s}"`);
  };
  if (c.type === 'button') {
    if (!isStr(c.command)) { err('button: hiányzó command'); return null; }
    out.command = c.command.trim();
    checkCmd(out.command, 'command');
  } else if (c.type === 'toggle') {
    out.on = isStr(c.on) ? c.on.trim() : `${label}: BE!`;
    out.off = isStr(c.off) ? c.off.trim() : `${label}: KI!`;
    if (!isStr(c.on) || !isStr(c.off)) warn('toggle: hiányzó on/off parancs, alapértelmezettet használunk');
    out.onLabel = isStr(c.onLabel) ? c.onLabel.trim().slice(0, 8) : 'BE';
    out.offLabel = isStr(c.offLabel) ? c.offLabel.trim().slice(0, 8) : 'KI';
    checkCmd(out.on, 'on'); checkCmd(out.off, 'off');
  } else {
    const values = strArr(c.values);
    const [min, max] = c.type === 'dial' ? [LIMITS.dialMin, LIMITS.dialMax] : [LIMITS.sliderMin, LIMITS.sliderMax];
    if (values.length < 2) { err(`${c.type}: legalább 2 érték kell (ajánlott ${min}–${max})`); return null; }
    if (values.length < min || values.length > max) warn(`${c.type}: ${values.length} érték (ajánlott ${min}–${max})`);
    out.values = values.slice(0, max + 2);
    if (new Set(out.values).size !== out.values.length) { err(`${c.type}: ismétlődő értékek`); return null; }
    for (const v of out.values) if (v.length > LIMITS.value) warn(`érték túl hosszú (${v.length} > ${LIMITS.value}): "${v}"`);
    out.command = isStr(c.command) ? c.command.trim() : `${label}: {value}!`;
    if (!out.command.includes('{value}')) { warn('command nem tartalmaz {value}-t, hozzáfűzzük'); out.command += ' ({value})'; }
    for (const v of out.values) checkCmd(out.command.replace('{value}', v), 'command');
  }
  return out;
}

/** Minden lehetséges parancsszöveg (bot-ok és egyediség-ellenőrzés számára). */
function commandTexts(c) {
  if (c.type === 'button') return [{ text: c.command, value: null }];
  if (c.type === 'toggle') return [{ text: c.on, value: true }, { text: c.off, value: false }];
  return c.values.map((v, i) => ({ text: c.command.split('{value}').join(v), value: i }));
}

function normalizeControls(raw, problems) {
  if (!Array.isArray(raw)) { problems.push({ level: 'error', msg: 'controls.json: tömbnek kell lennie' }); return []; }
  const out = [];
  const ids = new Set(); const labels = new Set(); const texts = new Map();
  raw.forEach((c, i) => {
    const n = normalizeControl(c, i, problems);
    if (!n) return;
    if (ids.has(n.id)) { problems.push({ level: 'error', msg: `controls[${i}]: ismétlődő id: ${n.id} (kihagyva)` }); return; }
    const lkey = n.label.toLocaleLowerCase('hu');
    if (labels.has(lkey)) { problems.push({ level: 'error', msg: `controls[${i}]: ismétlődő label: ${n.label} (kihagyva)` }); return; }
    let dup = null;
    for (const t of commandTexts(n)) { if (texts.has(t.text)) dup = t.text; }
    if (dup) { problems.push({ level: 'error', msg: `controls[${i}] (${n.id}): ismétlődő parancsszöveg: "${dup}" (kihagyva)` }); return; }
    ids.add(n.id); labels.add(lkey);
    for (const t of commandTexts(n)) texts.set(t.text, n.id);
    out.push(n);
  });
  return out;
}

function normalizeEvents(raw, problems) {
  const out = {};
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  if (raw && (typeof raw !== 'object' || Array.isArray(raw))) problems.push({ level: 'error', msg: 'events.json: objektumnak kell lennie' });
  for (const type of EVENT_TYPES) {
    const d = DEFAULT_EVENTS[type];
    const e = src[type] && typeof src[type] === 'object' ? src[type] : {};
    if (!src[type]) problems.push({ level: 'warn', msg: `events.json: hiányzik a(z) ${type}, alapértelmezettet használunk` });
    const listKey = type === 'osszefogas' ? 'slogans' : 'captions';
    const list = strArr(e[listKey]);
    out[type] = {
      title: isStr(e.title) ? e.title.trim() : d.title,
      subtitle: isStr(e.subtitle) ? e.subtitle.trim() : d.subtitle,
      [listKey]: list.length ? list : d[listKey],
    };
  }
  for (const k of Object.keys(src)) if (!EVENT_TYPES.includes(k)) problems.push({ level: 'info', msg: `events.json: ismeretlen esemény "${k}" – figyelmen kívül hagyva` });
  return out;
}

function normalizeTexts(raw, problems) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const out = {};
  for (const k of ['title', 'subtitle', 'intro', 'healthName']) out[k] = isStr(src[k]) ? src[k].trim() : DEFAULT_TEXTS[k];
  for (const k of ['levelUp', 'gameOver']) {
    const l = strArr(src[k]);
    if (!l.length) problems.push({ level: 'warn', msg: `texts.json: üres vagy hiányzó ${k}` });
    out[k] = l.length ? l : DEFAULT_TEXTS[k];
  }
  return out;
}

function loadContent(dir) {
  const problems = [];
  const controls = normalizeControls(readJson(path.join(dir, 'controls.json'), [], problems), problems);
  const events = normalizeEvents(readJson(path.join(dir, 'events.json'), {}, problems), problems);
  const texts = normalizeTexts(readJson(path.join(dir, 'texts.json'), {}, problems), problems);
  if (controls.length < LIMITS.recommendedControls) {
    problems.push({ level: 'warn', msg: `Csak ${controls.length} vezérlő van; 10 játékos × 6 vezérlőhöz ${LIMITS.recommendedControls} kell. Kevesebb vezérlő esetén kisebbek lesznek a panelek.` });
  }
  if (controls.length < 2) problems.push({ level: 'error', msg: 'Legalább 2 használható vezérlő kell a játékhoz.' });
  return { controls, events, texts, problems };
}

module.exports = { loadContent, normalizeControls, normalizeEvents, normalizeTexts, commandTexts, CONTROL_TYPES, EVENT_TYPES, LIMITS, DEFAULT_TEXTS, DEFAULT_EVENTS };
