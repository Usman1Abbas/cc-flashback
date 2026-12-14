import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/cc-flashback.js', import.meta.url));
const run = (args, env = {}) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ccr-cli-'));

test('--version and --help', () => {
  assert.match(run(['--version']).stdout, /^\d+\.\d+\.\d+/);
  assert.match(run(['--help']).stdout, /npx cc-flashback/);
});

test('an unknown flag prints usage and exits 1', () => {
  const r = run(['--nope']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /usage/);
});

test('--demo --json prints the stats', () => {
  const r = run(['--demo', '--json']);
  assert.equal(r.status, 0);
  const s = JSON.parse(r.stdout);
  assert.equal(s.version, 1);
  assert.ok(s.heat.length >= 365);
});

test('--demo --out writes a self-contained page', () => {
  const out = path.join(tmp(), 'x.html');
  const r = run(['--demo', '--out', out, '--no-open']);
  assert.equal(r.status, 0);
  const html = fs.readFileSync(out, 'utf8');
  assert.match(html, /Content-Security-Policy/);
  assert.ok(!html.includes('/*__DATA__*/'));
});

test('exit 2 when --out cannot be written', () => {
  const r = run(['--demo', '--out', path.join(tmp(), 'no', 'such', 'dir', 'x.html'), '--no-open']);
  assert.equal(r.status, 2);
});

test('exit 1 when no Claude folder exists', { skip: process.platform === 'win32' && 'WSL folders on this machine would be found' }, () => {
  const empty = tmp();
  const r = run(['--json'], { HOME: empty, USERPROFILE: empty, CLAUDE_CONFIG_DIR: '', XDG_CACHE_HOME: empty, WSL_DISTRO_NAME: '' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no Claude Code folders found/);
});
