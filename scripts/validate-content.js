#!/usr/bin/env node
'use strict';
// Tartalomfájlok ellenőrzése: node scripts/validate-content.js [könyvtár]
const path = require('path');
const { loadContent, LIMITS } = require('../src/content');

const dir = path.resolve(process.argv[2] || process.env.CONTENT_DIR || path.join(__dirname, '..', 'content'));
const { controls, events, texts, problems } = loadContent(dir);

const byType = controls.reduce((m, c) => { m[c.type] = (m[c.type] || 0) + 1; return m; }, {});
console.log(`Tartalom: ${dir}`);
console.log(`  Vezérlők: ${controls.length} (${Object.entries(byType).map(([k, v]) => `${k}: ${v}`).join(', ')})`);
console.log(`  Események: ${Object.keys(events).join(', ')}`);
console.log(`  Szövegek: cím="${texts.title}", életerő="${texts.healthName}", levelUp: ${texts.levelUp.length}, gameOver: ${texts.gameOver.length}`);
const maxPanel = Math.floor(controls.length / 10);
console.log(`  10 játékosnál panelméret: ${Math.min(6, maxPanel)} vezérlő/fő (ideális: 6, ehhez ${LIMITS.recommendedControls} vezérlő kell)`);

const errors = problems.filter((p) => p.level === 'error');
const warns = problems.filter((p) => p.level === 'warn');
const infos = problems.filter((p) => p.level === 'info');
for (const p of infos) console.log('  info: ' + p.msg);
for (const p of warns) console.log('  FIGYELEM: ' + p.msg);
for (const p of errors) console.log('  HIBA: ' + p.msg);
console.log(errors.length ? `\n${errors.length} hiba, ${warns.length} figyelmeztetés.` : `\nRendben (${warns.length} figyelmeztetés).`);
process.exit(errors.length ? 1 : 0);
