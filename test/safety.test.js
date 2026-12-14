process.env.TZ = 'UTC';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderHtml } from '../src/render.js';
import { demoStats } from '../src/demo.js';
import { fixtureStats, NOW } from './fixtures.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const scriptOf = html => html.split('<script>')[1].split('</script>')[0];

test('page carries the CSP and the data, and its script parses', () => {
  const html = renderHtml(demoStats(NOW.getTime()));
  assert.match(html, /http-equiv="Content-Security-Policy" content="default-src 'none'/);
  assert.ok(!html.includes('/*__DATA__*/'));
  new Function(scriptOf(html));                     // throws on a syntax error
});

test('data cannot close the script tag', () => {
  const html = renderHtml({ evil: '</script><script>alert(1)</script>' }, '<script>const DATA = /*__DATA__*/null;</script>');
  assert.equal(html.split('</script>').length, 2);
});

test('no prompt text or private paths reach the JSON or the page', async () => {
  const stats = await fixtureStats();
  for (const out of [JSON.stringify(stats), renderHtml(stats)]) {
    assert.ok(!out.includes('SECRET-PROMPT-MARKER'), 'prompt text leaked');
    assert.ok(!out.includes('PRIVATE-PATH-MARKER'), 'a path leaked');
  }
});

test('no network code anywhere in the package', () => {
  const files = ['web/template.html', ...['bin', 'src'].flatMap(d => fs.readdirSync(path.join(ROOT, d)).map(f => `${d}/${f}`))]
    .filter(f => fs.existsSync(path.join(ROOT, f)));
  const bad = /from ['"](node:)?(http|https|http2|net|dgram|tls)['"]|require\(['"](node:)?(http|https|http2|net|dgram|tls)['"]\)|\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|https?:\/\//;
  for (const f of files) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, f), 'utf8'), bad, f);
});
