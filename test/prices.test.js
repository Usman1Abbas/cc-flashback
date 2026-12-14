import test from 'node:test';
import assert from 'node:assert/strict';
import { cost, normalize, displayName } from '../src/prices.js';

const U = (o = {}) => ({ i: 0, w5: 0, w1h: 0, r: 0, o: 0, ...o });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('normalize and displayName', () => {
  assert.equal(normalize('claude-haiku-4-5-20251001'), 'haiku-4-5');
  assert.equal(displayName('claude-opus-5-5'), 'Opus 5.5');
  assert.equal(displayName('claude-opus-4-20250514'), 'Opus 4');
  assert.equal(displayName('claude-3-5-sonnet-20241022'), 'Sonnet 3.5');
  assert.equal(displayName('weird-model'), 'weird-model');
});

test('opus 5.5 prices the 1-hour write and the 0.05x cache read', () => {
  close(cost('claude-opus-5-5', U({ i: 10, w1h: 100, r: 1000, o: 50 })).usd, 2040 / 1e6);
});

test('haiku 5.5 switches to long-prompt prices above 100K', () => {
  close(cost('claude-haiku-5-5', U({ i: 100_000, o: 1000 })).usd, (100_000 * 0.1 + 1000 * 0.5) / 1e6);
  close(cost('claude-haiku-5-5', U({ i: 100_001, o: 1000 })).usd, (100_001 * 0.5 + 1000 * 2.5) / 1e6);
});

test('fast mode and US-only inference', () => {
  close(cost('claude-opus-5-5', U({ i: 1e6, r: 1e6, speed: 'fast' })).usd, 8 + 0.4);
  close(cost('claude-opus-5-5', U({ o: 1e6, geo: 'us' })).usd, 22);
});

test('unknown version is approximate, unknown family is unpriced', () => {
  const v = cost('claude-sonnet-9-9', U({ o: 1e6 }));
  assert.equal(v.approx, true);
  close(v.usd, 10);
  assert.deepEqual(cost('gpt-x', U({ o: 1 })), { usd: 0, approx: false, unpriced: true });
});
