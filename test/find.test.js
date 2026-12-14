import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeHome } from './fixtures.js';
import { findFolders } from '../src/find.js';

test('finds ~/.claude, ~/.claude-*, CLAUDE_CONFIG_DIR and the cache dir', () => {
  const h = makeHome();
  fs.mkdirSync(path.join(h.home, '.claude-empty'));               // no projects/ or history: ignored
  const r = findFolders({ home: h.home, env: h.env, platform: 'linux' });
  assert.deepEqual(r.folders.map(f => f.label), ['~/.claude', '~/.claude-work', '$CLAUDE_CONFIG_DIR']);
  assert.equal(r.folders[0].cleanupDays, 3650);
  assert.equal(r.folders[1].cleanupDays, undefined);
  assert.deepEqual(r.caches, [h.cache]);
});

test('reports a missing CLAUDE_CONFIG_DIR and dedupes the same folder', () => {
  const h = makeHome();
  const gone = findFolders({ home: h.home, env: { CLAUDE_CONFIG_DIR: path.join(h.home, 'nope') }, platform: 'linux' });
  assert.deepEqual(gone.skipped, [{ label: '$CLAUDE_CONFIG_DIR', reason: 'not found' }]);
  const same = findFolders({ home: h.home, env: { CLAUDE_CONFIG_DIR: path.join(h.home, '.claude') }, platform: 'linux' });
  assert.equal(same.folders.filter(f => f.label === '$CLAUDE_CONFIG_DIR').length, 0);
});

test('on Windows it asks for WSL distros and logs before waking each', () => {
  const h = makeHome();
  const logs = [];
  findFolders({ home: h.home, env: {}, platform: 'win32', distros: () => ['Ubuntu-x'], log: s => logs.push(s) });
  assert.deepEqual(logs, ['› waking wsl:Ubuntu-x…']);
});
