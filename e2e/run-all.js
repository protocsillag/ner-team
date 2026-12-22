#!/usr/bin/env node
'use strict';
// Az összes E2E forgatókönyv – erősebb gépen párhuzamosan (E2E_JOBS=1: egyesével): 2, 4, 10 játékos (+10 játékos 60 vezérlős, hosszú szövegű tartalommal),
// és minden egyes vezérlő végigpróbálása valódi mozdulattal (valódi és hosszú tartalommal).
const { spawn } = require('child_process');
const os = require('os');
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
// Minden forgatókönyv saját szervert (saját porton) és böngészőt indít, ezért egyszerre több is futhat.
const JOBS = Math.max(1, Number(process.env.E2E_JOBS) || (os.cpus().length >= 8 ? 3 : 1));

function runOne([script, ...args]) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(__dirname, script), ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('close', (code) => { console.log(out); resolve(code === 0); });
  });
}

(async () => {
  const queue = runs.slice();
  let failed = 0;
  const worker = async () => { while (queue.length) if (!(await runOne(queue.shift()))) failed++; };
  await Promise.all(Array.from({ length: JOBS }, worker));
  console.log(failed ? `E2E: ${failed}/${runs.length} forgatókönyv SIKERTELEN` : `E2E: mind a ${runs.length} forgatókönyv sikeres`);
  process.exit(failed ? 1 : 0);
})();
