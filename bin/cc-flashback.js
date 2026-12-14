#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { spawn } from 'node:child_process';
import { findFolders } from '../src/find.js';
import { readLogs } from '../src/read.js';
import { recover } from '../src/recover.js';
import { computeStats } from '../src/stats.js';
import { renderHtml } from '../src/render.js';
import { demoStats } from '../src/demo.js';
import { writePage, openCommand } from '../src/output.js';

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const HELP = `cc-flashback ${pkg.version}: your last 12 months with Claude Code, built on this machine.

usage: npx cc-flashback [--demo] [--out <file>] [--no-open] [--json]

  --demo        fictional data; reads nothing on this machine
  --out <file>  write the page here (default: your temp folder)
  --no-open     don't open the browser
  --json        print the stats as JSON instead of writing a page
  -h, --help    -v, --version

Nothing is uploaded. The page makes no network requests.`;

const say = s => process.stderr.write(s + '\n');
const line = (label, value) => say(`› ${(label + ' ').padEnd(40, '.')} ${value}`);

function openFile(file) {
  const c = openCommand(file);
  if (!c) return;
  try { const p = spawn(c[0], c[1], { ...c[2], detached: true, stdio: 'ignore' }); p.on('error', () => {}); p.unref(); }
  catch { /* the path is already printed */ }
}

async function main(argv) {
  let a;
  try {
    a = parseArgs({ args: argv, options: {
      demo: { type: 'boolean' }, out: { type: 'string' }, 'no-open': { type: 'boolean' }, json: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } } }).values;
  } catch (e) { say(`${e.message}\n\n${HELP}`); return 1; }
  if (a.help) { console.log(HELP); return 0; }
  if (a.version) { console.log(pkg.version); return 0; }

  let stats, folders = [];
  if (a.demo) stats = demoStats();
  else {
    say('$ npx cc-flashback');
    const found = findFolders({ log: say });
    folders = found.folders;
    for (const s of found.skipped) say(`› skipped ${s.label}: ${s.reason}`);
    if (!folders.length) {
      say(`no Claude Code folders found. Looked in ~/.claude, ~/.claude-*, $CLAUDE_CONFIG_DIR${process.platform === 'win32' ? ' and WSL' : ''}.`);
      return 1;
    }
    say('› reading logs (a large history can take a minute)');
    const logs = await readLogs(folders, f => line(`scanning ${f.label}`, `${f.files} sessions`));
    const rec = await recover(folders, found.caches, new Set(logs.sessions.keys()));
    line('recovering deleted history', `${rec.sessions.length} sessions`);
    line('merging, dropping duplicates', logs.duplicates);
    if (logs.bad + rec.bad) say(`› skipped ${logs.bad + rec.bad} bad lines`);
    if (logs.unreadable) say(`› skipped ${logs.unreadable} unreadable files`);
    stats = computeStats({ logs, rec, folders });
  }

  if (a.json) { process.stdout.write(JSON.stringify(stats, null, 2) + '\n'); return 0; }

  let out;
  try { out = writePage(renderHtml(stats), a.out, stats.generated); }
  catch (e) { say(`can't write ${a.out ? path.resolve(a.out) : 'the page to the temp folder'}: ${e.code || e.message}`); return 2; }
  for (const f of folders) {
    if (!(f.cleanupDays > 30)) say(`⚠ ${f.label}: Claude Code deletes logs after 30 days. To keep everything, add "cleanupPeriodDays": 3650 to ${path.join(f.path, 'settings.json')}`);
  }
  say(`\n✓ ${out}`);
  if (!a['no-open']) openFile(out);
  return 0;
}

main(process.argv.slice(2)).then(code => { process.exitCode = code; }, e => { say(e.stack || String(e)); process.exitCode = 1; });
