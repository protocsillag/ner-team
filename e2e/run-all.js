#!/usr/bin/env node
'use strict';
// Az összes E2E forgatókönyv egymás után: 2, 4, 10 játékos (+10 játékos 60 vezérlős, hosszú szövegű tartalommal),
// majd minden egyes vezérlő végigpróbálása valódi mozdulattal (valódi és hosszú tartalommal).
const { spawnSync } = require('child_process');
const path = require('path');
const LONG = path.join(__dirname, '..', 'test', 'fixtures', 'long');
const runs = [
  ['run.js', '--players', '2'],
  ['run.js', '--players', '4'],
  ['run.js', '--players', '10'],
  ['run.js', '--players', '10', '--content', LONG],
  ['controls.js'],
  ['controls.js', '--content', LONG],
];
let failed = 0;
for (const [script, ...args] of runs) {
  const r = spawnSync(process.execPath, [path.join(__dirname, script), ...args], { stdio: 'inherit' });
  if (r.status !== 0) failed++;
  console.log('');
}
console.log(failed ? `E2E: ${failed}/${runs.length} forgatókönyv SIKERTELEN` : `E2E: mind a ${runs.length} forgatókönyv sikeres`);
process.exit(failed ? 1 : 0);
