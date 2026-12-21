#!/usr/bin/env node
'use strict';
// Az összes E2E forgatókönyv egymás után: 2, 4, 10 játékos (+10 játékos 60 vezérlős tartalommal).
const { spawnSync } = require('child_process');
const path = require('path');
const runs = [
  ['--players', '2'],
  ['--players', '4'],
  ['--players', '10'],
  ['--players', '10', '--content', path.join(__dirname, '..', 'test', 'fixtures', 'long')],
];
let failed = 0;
for (const args of runs) {
  const r = spawnSync(process.execPath, [path.join(__dirname, 'run.js'), ...args], { stdio: 'inherit' });
  if (r.status !== 0) failed++;
  console.log('');
}
console.log(failed ? `E2E: ${failed}/${runs.length} forgatókönyv SIKERTELEN` : `E2E: mind a ${runs.length} forgatókönyv sikeres`);
process.exit(failed ? 1 : 0);
