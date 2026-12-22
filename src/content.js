'use strict';
// Tartalom betöltése és normalizálása (controls.json, events.json, texts.json).
// A kód csak a sémára támaszkodik; ismeretlen kulcsokat figyelmen kívül hagyunk.

const fs = require('fs');
const path = require('path');
const { findCounty } = require('../public/js/hungary');

const CONTROL_TYPES = ['button', 'toggle', 'dial', 'slider', 'choice', 'hold', 'swipe', 'tapcount', 'drag', 'sign', 'crank', 'keypad'];
// Pillanatnyi (állapot nélküli) típusok: a mozdulat végén egy „akció” megy a szervernek.
const MOMENTARY_TYPES = ['button', 'choice', 'hold', 'swipe', 'tapcount', 'drag', 'sign', 'crank', 'keypad'];
// Típusok, amelyek parancsa egy {value} értéket hordoz (az értéklista indexe).
const VALUE_TYPES = ['dial', 'slider', 'choice', 'tapcount', 'drag', 'crank', 'keypad'];
const SWIPE_DIRS = ['up', 'down', 'left', 'right'];
// Ezek a mozdulatok tovább tartanak: több idő jár rájuk (ms).
const TYPE_TIME_BONUS = { hold: 2000, crank: 2000, sign: 2000, keypad: 2000, tapcount: 1000, drag: 1000, swipe: 500, choice: 500 };
const isMomentary = (c) => MOMENTARY_TYPES.includes(c.type);
const EVENT_TYPES = ['osszefogas', 'eu_eljaras', 'tisza', 'pride'];
const LIMITS = {
  label: 22,
  command: 60, // hosszabbat elfogadunk, de figyelmeztetünk 44 felett
  commandWarn: 44,
  value: 16,
  valueWarn: 12,
  // csempén / ráhúzós célon ennél hosszabb érték 360 px-es telefonon olvashatatlanul kicsi lenne
  tileWarn: { choice: 11, drag: 10 },
  icon: 8,
  hint: 14,
  dialMin: 3, dialMax: 5,
  sliderMin: 3, sliderMax: 6,
  // [min, max] ajánlott értékszám típusonként
  range: {
    dial: [3, 5], slider: [3, 6], choice: [2, 4], drag: [2, 3], tapcount: [2, 5], crank: [1, 3], keypad: [2, 6],
  },
  holdMin: 800, holdMax: 3000, holdDefault: 1800,
  keypadDigits: 6,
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
  pride: {
    title: 'Budapest Pride!',
    subtitle: 'Pecsételd le a felvonulókat, mielőtt átérnek!',
    captions: ['Gyülekezési törvény módosítva'],
    cleared: 'Betiltva!',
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
  const icon = (v, def) => (isStr(v) ? Array.from(v.trim()).slice(0, LIMITS.icon).join('') : def);
  if (['button', 'hold', 'sign'].includes(c.type) || (c.type === 'swipe' && !Array.isArray(c.values))) {
    if (!isStr(c.command)) { err(`${c.type}: hiányzó command`); return null; }
    out.command = c.command.trim();
    if (out.command.includes('{value}')) warn(`${c.type}: a command {value}-t tartalmaz, de nincs értéklista`);
    checkCmd(out.command, 'command');
  }
  if (c.type === 'hold') {
    const ms = Number(c.ms);
    out.ms = Number.isFinite(ms) && ms > 0 ? Math.round(Math.min(LIMITS.holdMax, Math.max(LIMITS.holdMin, ms))) : LIMITS.holdDefault;
    if (Number.isFinite(ms) && (ms < LIMITS.holdMin || ms > LIMITS.holdMax)) warn(`hold: ms ${LIMITS.holdMin}–${LIMITS.holdMax} között legyen (${ms})`);
    out.icon = icon(c.icon, '✋');
  } else if (c.type === 'sign') {
    out.icon = icon(c.icon, '✍️');
    out.hint = isStr(c.hint) ? c.hint.trim().slice(0, LIMITS.hint) : 'Aláírás';
  } else if (c.type === 'button') {
    // nincs több mező
  } else if (c.type === 'toggle') {
    out.on = isStr(c.on) ? c.on.trim() : `${label}: BE!`;
    out.off = isStr(c.off) ? c.off.trim() : `${label}: KI!`;
    if (!isStr(c.on) || !isStr(c.off)) warn('toggle: hiányzó on/off parancs, alapértelmezettet használunk');
    out.onLabel = isStr(c.onLabel) ? c.onLabel.trim().slice(0, 8) : 'BE';
    out.offLabel = isStr(c.offLabel) ? c.offLabel.trim().slice(0, 8) : 'KI';
    checkCmd(out.on, 'on'); checkCmd(out.off, 'off');
  } else if (c.type === 'swipe') {
    const dirs = strArr(c.dirs).length ? strArr(c.dirs) : (isStr(c.dir) ? [c.dir.trim()] : []);
    if (!dirs.length) { err('swipe: hiányzó dirs (up/down/left/right)'); return null; }
    if (dirs.some((d) => !SWIPE_DIRS.includes(d))) { err(`swipe: ismeretlen irány: ${dirs.join(',')} (up/down/left/right)`); return null; }
    if (new Set(dirs).size !== dirs.length) { err('swipe: ismétlődő irány'); return null; }
    out.dirs = dirs;
    out.icon = icon(c.icon, '👉');
    if (Array.isArray(c.values)) {
      const values = strArr(c.values);
      if (values.length !== dirs.length) { err(`swipe: a values (${values.length}) és a dirs (${dirs.length}) hossza eltér`); return null; }
      if (values.length < 2) { err('swipe: értéklistához legalább 2 irány kell (vagy hagyd el a values-t)'); return null; }
      if (new Set(values).size !== values.length) { err('swipe: ismétlődő értékek'); return null; }
      out.values = values;
      for (const v of values) if (v.length > LIMITS.valueWarn) warn(`érték túl hosszú (${v.length} > ${LIMITS.valueWarn}): "${v}"`);
      out.command = isStr(c.command) ? c.command.trim() : `${label}: {value}!`;
      if (!out.command.includes('{value}')) { warn('command nem tartalmaz {value}-t, hozzáfűzzük'); out.command += ' ({value})'; }
      for (const v of values) checkCmd(out.command.split('{value}').join(v), 'command');
    } else if (dirs.length > 1) { err('swipe: több irányhoz values (irányonkénti felirat) kell'); return null; }
  } else {
    // dial, slider, choice, tapcount, drag, crank, keypad – értéklistás típusok
    let values = Array.isArray(c.values) ? c.values.filter((v) => typeof v === 'number' || isStr(v)).map((v) => String(v).trim()) : [];
    if (!values.length && c.type === 'tapcount') values = ['2', '3', '4', '5'];
    if (!values.length && c.type === 'crank') values = ['1', '2', '3'];
    const [min, max] = LIMITS.range[c.type];
    const hardMin = c.type === 'crank' ? 1 : 2;
    if (values.length < hardMin) { err(`${c.type}: legalább ${hardMin} érték kell (ajánlott ${min}–${max})`); return null; }
    if (c.type === 'choice' && c.layout === 'map') {
      if (values.length !== 5) { err('choice (térkép): pontosan 5 érték (megyenév) kell'); return null; }
      const counties = values.map(findCounty);
      const unknown = values.filter((_, i) => !counties[i]);
      if (unknown.length) warn(`choice (térkép): ismeretlen megye: ${unknown.join(', ')} – az alapértelmezett helyek egyikére kerül`);
      const known = counties.filter(Boolean);
      if (new Set(known).size !== known.length) { err('choice (térkép): két érték ugyanarra a megyére mutat'); return null; }
      out.layout = 'map';
    } else if (values.length < min || values.length > max) warn(`${c.type}: ${values.length} érték (ajánlott ${min}–${max})`);
    const keep = c.type === 'choice' && out.layout === 'map' ? 5 : max + (c.type === 'dial' || c.type === 'slider' ? 2 : 0);
    if (values.length > keep) { warn(`${c.type}: csak az első ${keep} értéket használjuk`); values = values.slice(0, keep); }
    if (new Set(values).size !== values.length) { err(`${c.type}: ismétlődő értékek`); return null; }
    if (c.type === 'tapcount' || c.type === 'crank') {
      const lim = c.type === 'tapcount' ? [2, 6] : [1, 3];
      if (values.some((v) => !/^\d+$/.test(v) || +v < lim[0] || +v > lim[1])) { err(`${c.type}: az értékek ${lim[0]}–${lim[1]} közötti egész számok legyenek`); return null; }
    }
    if (c.type === 'keypad') {
      const digits = values.map((v) => v.replace(/[^0-9]/g, ''));
      const re = new RegExp(`^[1-${LIMITS.keypadDigits}]{2,4}$`);
      if (digits.some((d) => !re.test(d))) { err(`keypad: a kódok 2–4 számjegyből álljanak, csak 1–${LIMITS.keypadDigits} számjegyekkel (pl. "3-1-4")`); return null; }
      if (new Set(digits.map((d) => d.length)).size !== 1) { err('keypad: minden kód azonos hosszú legyen'); return null; }
      if (new Set(digits).size !== digits.length) { err('keypad: ismétlődő kódok'); return null; }
      out.codeLength = digits[0].length;
      out.digits = LIMITS.keypadDigits;
    }
    out.values = values;
    const vlim = c.type === 'dial' || c.type === 'slider' ? LIMITS.value : (out.layout !== 'map' && LIMITS.tileWarn[c.type]) || LIMITS.valueWarn;
    for (const v of out.values) if (v.length > vlim) warn(`érték túl hosszú (${v.length} > ${vlim}): "${v}"`);
    out.command = isStr(c.command) ? c.command.trim() : `${label}: {value}!`;
    if (!out.command.includes('{value}')) { warn('command nem tartalmaz {value}-t, hozzáfűzzük'); out.command += ' ({value})'; }
    for (const v of out.values) checkCmd(out.command.split('{value}').join(v), 'command');
    if (c.type === 'choice' || c.type === 'drag') {
      const icons = Array.isArray(c.icons) ? c.icons.map((x) => (isStr(x) ? icon(x, '') : '')) : [];
      if (icons.length && icons.length !== values.length) warn(`${c.type}: az icons hossza (${icons.length}) eltér az értékekétől`);
      if (icons.some(Boolean)) out.icons = values.map((_, i) => icons[i] || '');
    }
    if (['tapcount', 'drag', 'crank'].includes(c.type)) out.icon = icon(c.icon, { tapcount: '👆', drag: '💰', crank: '⚙️' }[c.type]);
  }
  if (c.type !== 'toggle') {
    // a parancsnak meg kell neveznie a vezérlőt (a címke egy szavának tövével)
    const stems = label.toLocaleLowerCase('hu').split(/[^0-9a-záéíóöőúüű]+/i).filter((w) => w.length >= 3).map((w) => w.slice(0, Math.min(4, w.length)));
    const texts = commandTexts(out).map((t) => t.text.toLocaleLowerCase('hu'));
    if (stems.length && !texts.every((t) => stems.some((st) => t.includes(st)))) warn(`a parancs nem nevezi meg a vezérlőt (címke: "${label}")`);
  }
  return out;
}

/** Minden lehetséges parancsszöveg (bot-ok és egyediség-ellenőrzés számára). */
function commandTexts(c) {
  if (c.type === 'toggle') return [{ text: c.on, value: true }, { text: c.off, value: false }];
  if (!c.values) return [{ text: c.command, value: null }];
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
      cleared: isStr(e.cleared) ? e.cleared.trim() : (d.cleared || ''),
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

module.exports = { loadContent, normalizeControls, normalizeEvents, normalizeTexts, commandTexts, isMomentary, CONTROL_TYPES, MOMENTARY_TYPES, VALUE_TYPES, SWIPE_DIRS, TYPE_TIME_BONUS, EVENT_TYPES, LIMITS, DEFAULT_TEXTS, DEFAULT_EVENTS };
