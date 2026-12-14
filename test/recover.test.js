process.env.TZ = 'UTC';
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { makeHome } from './fixtures.js';
import { recover, looksUsed } from '../src/recover.js';

test('looksUsed: the 2026-12-13 "opened, never used" filter', () => {
  assert.equal(looksUsed({ prompts: [], times: [0, 30_000] }), false);
  assert.equal(looksUsed({ prompts: [], times: [0, 300_000] }), true);
  assert.equal(looksUsed({ prompts: [{ cmd: true }], times: [0, 1e9] }), false);
  assert.equal(looksUsed({ prompts: [{ cmd: true }, { cmd: false }], times: [0] }), true);
});

test('recovers history and cache-only sessions, drops unused ones', async () => {
  const h = makeHome();
  const r = await recover([{ path: path.join(h.home, '.claude') }], [h.cache], new Set(['s1', 's2']));
  const byId = Object.fromEntries(r.sessions.map(s => [s.id, s]));
  assert.deepEqual(Object.keys(byId).sort(), ['c2', 'h1']);
  assert.equal(byId.h1.prompts.length, 2);
  assert.equal(byId.h1.times.length, 3);          // 2 history lines + 1 cache line
  assert.match(byId.h1.cwd, /gamma$/);
  assert.equal(r.dropped, 2);                      // h2 (slash only) and c1 (30 s)
  assert.equal(r.orphans.length, 2);               // history lines without a session id
  assert.equal(r.bad, 1);                          // "{not json"
  assert.equal(r.statsCache[0].days.length, 2);
  assert.deepEqual(r.statsCache[0].tokens[0],
    { date: '2026-03-01', model: 'claude-opus-4-6', i: 100000, o: 100000, r: 700000, w5: 100000, w1h: 0 });
});
