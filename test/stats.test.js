process.env.TZ = 'UTC';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureStats } from './fixtures.js';
import { duration, streaks, personality, projectName } from '../src/stats.js';

const M = 60_000;

test('duration caps each gap at 30 minutes', () => {
  assert.equal(duration([0, 10 * M, 100 * M], () => true), 40 * M);
});

test('current streak survives a quiet today', () => {
  assert.deepEqual(streaks(new Set(['2026-12-11', '2026-12-12', '2026-12-13']), '2026-12-14'), { longest: 3, current: 3 });
  assert.deepEqual(streaks(new Set(['2026-12-11', '2026-12-12']), '2026-12-14'), { longest: 2, current: 0 });
});

test('personality: first match wins, the rest are listed (Builder never is)', () => {
  const p = personality({ nightShare: 0.5, avgMin: 200, top3: [], shellShare: 0, longest: 30, bigLangs: 0, sessions: 10 });
  assert.equal(p.name, 'NIGHT OWL');
  assert.deepEqual(p.also, ['Marathoner', 'Streak Keeper']);
});

test('projectName', () => {
  assert.equal(projectName('/home/dev/myapp'), 'myapp');
  assert.equal(projectName('D:\\myapp\\'), 'myapp');
  assert.equal(projectName('C:\\Users\\dev'), '~');
  assert.equal(projectName('\\\\wsl.localhost\\Ubuntu\\home\\dev'), '~');
});

test('fixture totals', async () => {
  const s = await fixtureStats();
  assert.equal(s.range.from, '2025-12-15');
  assert.equal(s.sessions, 6);            // s1, s2, h1, c2 + 2 from stats-cache on 2026-03-01
  assert.equal(s.prompts, 8);             // s1 3 + s2 2 + h1 2 + orphan 2026-11-20
  assert.equal(s.hours, 1.5);             // 37 + 20 + 30 + 5 = 92 min
  assert.deepEqual(s.projects.map(p => p.name), ['alpha', 'gamma', 'Beta', 'delta']);
  assert.deepEqual(s.tools.map(t => t.name), ['Agent', 'Bash', 'Edit']);
  assert.deepEqual(s.fun, { agents: 1, stopped: 1, please: 1, thanks: 2 });
  assert.deepEqual(s.tokens, { input: 101010, write5m: 101000, write1h: 100, read: 701000, output: 101150, total: 1004260 });
  assert.equal(s.cost.usd, 3.98);         // 3.975 (stats-cache, opus 4.6) + 0.00864 (replies)
  assert.equal(s.cost.estimateDays, 1);
  assert.equal(s.cost.noTokenDays, 3);    // 2026-05-02, 2026-06-01, 2026-11-20
  assert.deepEqual(s.models.map(m => m.name), ['Opus 4.6', 'Opus 5.5', 'Haiku 5.5', 'Sonnet 5.5']);
  assert.equal(s.activeDays, 6);
  assert.deepEqual(s.streak, { longest: 2, current: 0 });
  assert.deepEqual(s.busiest, { date: '2026-12-10', prompts: 3 });
  assert.equal(s.longestSessionHours, 0.6);
  assert.deepEqual(s.languages, [{ name: 'TypeScript', share: 1 }]);
  assert.equal(s.nightShare, 0.25);
  assert.equal(s.personality.name, 'CONDUCTOR');
  assert.deepEqual(s.notice, { recoveredMonths: 4, cleanupFix: true });
  assert.equal(s.heat.length, 365);
  assert.equal(s.heat[360], 3);           // 2026-12-10: 3 prompts, top quartile band
  assert.equal(s.thin, false);
});
