// Hostile inputs and the security review of 2026-12-14: each test pins one finding.
process.env.TZ = 'UTC';
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { language, readLogs } from '../src/read.js';
import { displayName, cost } from '../src/prices.js';
import { projectName, computeStats } from '../src/stats.js';
import { recover, readStatsCache, looksUsed } from '../src/recover.js';
import { findFolders } from '../src/find.js';
import { renderHtml } from '../src/render.js';
import { demoStats } from '../src/demo.js';
import { writePage, openCommand } from '../src/output.js';
import { NOW } from './fixtures.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ccr-h-'));
const jsonl = rows => rows.map(r => JSON.stringify(r)).join('\n') + '\n';

test('unknown file extensions never leave: they can be pieces of file names', () => {
  for (const f of ['D:/w/2026.12.14 Meeting with ACME re merger', 'jane.doe@acme-corp', 'notes.SECRETCLIENT', 'x.abc']) {
    assert.equal(language(f), 'other', f);
  }
  assert.equal(language('a/b/app.TS'), 'TypeScript');
});

test('prototype keys are plain strings, not object internals', () => {
  for (const f of ['constructor', 'a.constructor', '__proto__', 'a.__proto__', 'x.hasOwnProperty']) assert.equal(language(f), 'other', f);
});

test('model ids we cannot parse never leave verbatim', () => {
  assert.equal(displayName('arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/abc'), 'other');
  assert.equal(displayName('corp-gateway/jane.doe@acme.com'), 'other');
  assert.equal(displayName('my-sonnet-proxy'), 'Sonnet');
  assert.equal(displayName('us.anthropic.claude-sonnet-4-5-20250929-v1:0'), 'Sonnet 4.5');
  assert.equal(cost('us.anthropic.claude-sonnet-4-5-20250929-v1:0', { i: 0, w5: 0, w1h: 0, r: 0, o: 1e6 }).usd, 15);
});

test('a home folder outside /home or /Users, or OneDrive for work, is not shown as a project', () => {
  assert.equal(projectName('/home2/jdoe', 'jdoe'), '~');
  assert.equal(projectName('D:\\JDoe', 'jdoe'), '~');
  assert.equal(projectName('C:\\Users\\jdoe\\OneDrive - Acme Holdings Ltd', 'jdoe'), 'OneDrive');
  assert.equal(projectName('/work/rocket-app', 'jdoe'), 'rocket-app');
});

test('a malformed stats-cache.json is skipped, not fatal', () => {
  const bodies = ['null', '[]', '"x"', '{"dailyActivity":[null,{"sessionCount":1},{"date":7},{"date":"nope"}]}',
    '{"dailyModelTokens":[{"date":"2026-03-01","tokensByModel":{"__proto__":5,"claude-opus-4-6":"9"}}],"modelUsage":{"__proto__":{"inputTokens":1}}}'];
  for (const body of bodies) {
    const d = tmp();
    fs.writeFileSync(path.join(d, 'stats-cache.json'), body);
    const r = readStatsCache(d);
    assert.ok(r === null || Array.isArray(r.days), body);
    for (const day of r?.days ?? []) assert.match(day.date, /^\d{4}-\d{2}-\d{2}$/, body);
    for (const t of r?.tokens ?? []) assert.ok(Number.isFinite(t.i + t.o + t.r + t.w5 + t.w1h), body);
  }
});

test('hostile log values: string usage, object tool names, prototype file names', async () => {
  const home = tmp(), proj = path.join(home, '.claude', 'projects', '-x'), t = '2026-12-10T10:00:00Z';
  fs.mkdirSync(proj, { recursive: true });
  fs.writeFileSync(path.join(proj, 'h1.jsonl'), jsonl([
    { type: 'user', sessionId: 'h1', timestamp: t, cwd: '/w/app', message: { content: 'go' } },
    { type: 'assistant', sessionId: 'h1', timestamp: t, requestId: 'r', message: { id: 'm', model: 'claude-opus-5-5',
      usage: { input_tokens: '100', output_tokens: { x: 1 }, cache_read_input_tokens: -5 },
      content: [{ type: 'tool_use', name: { leaked: 'SECRET-IN-TOOL-NAME' }, input: {} },
        { type: 'tool_use', name: 'Write', input: { file_path: '/w/__proto__' } },
        { type: 'tool_use', name: 'Write', input: { file_path: '/w/x.constructor' } }] } },
  ]));
  const folders = [{ path: path.join(home, '.claude'), label: '~/.claude', cleanupDays: 3650 }];
  const logs = await readLogs(folders);
  const rec = await recover(folders, [], new Set(logs.sessions.keys()));
  const s = computeStats({ logs, rec, folders }, { now: NOW.getTime() });
  assert.ok(!JSON.stringify(s).includes('SECRET-IN-TOOL-NAME'));
  assert.deepEqual(s.tools, [{ name: 'Write', calls: 2 }]);
  assert.deepEqual(s.languages, [{ name: 'other', share: 1 }]);
  assert.equal(s.tokens.total, 0);
  assert.doesNotMatch(JSON.stringify([s.tokens, s.cost]), /null|NaN/);
});

test('a session seen in 150,000 cache lines does not overflow the stack', () => {
  assert.equal(looksUsed({ prompts: [], times: Array.from({ length: 150_000 }, (_, i) => i * 10) }), true);
});

test('folder labels never carry names from folder suffixes', () => {
  const home = tmp();
  for (const n of ['.claude-work', '.claude-jane.doe@acme.com']) fs.mkdirSync(path.join(home, n, 'projects'), { recursive: true });
  const r = findFolders({ home, env: {}, platform: 'linux' });
  assert.deepEqual(r.folders.map(f => f.label).sort(), ['~/.claude-*', '~/.claude-work']);
});

test('the page only runs its own script: CSP hash, no unsafe-inline scripts', () => {
  const html = renderHtml(demoStats(NOW.getTime()));
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  const script = html.slice(html.indexOf('<script>') + 8, html.indexOf('</script>'));
  const hash = crypto.createHash('sha256').update(script, 'utf8').digest('base64');
  assert.ok(csp.includes(`script-src 'sha256-${hash}'`), csp);
  assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);
  assert.match(csp, /base-uri 'none'/);
  assert.match(csp, /form-action 'none'/);
});

test('the page goes to a fresh private folder, never an existing path', () => {
  const a = writePage('<p>a</p>', undefined, '2026-12-14'), b = writePage('<p>b</p>', undefined, '2026-12-14');
  assert.notEqual(path.dirname(a), path.dirname(b));
  assert.equal(fs.readFileSync(a, 'utf8'), '<p>a</p>');
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(a).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.dirname(a)).mode & 0o777, 0o700);
  }
});

test('opening the page: cmd metacharacters stay literal, non-HTML files are never opened', () => {
  const [cmd, args, opts] = openCommand('C:\\R&D\\a^b(c).html', 'win32', { SystemRoot: 'C:\\Windows' });
  assert.match(cmd, /System32[\\/]cmd\.exe$/);
  assert.deepEqual(args, ['/d', '/s', '/c', 'start "" "C:\\R&D\\a^b(c).html"']);
  assert.equal(opts.windowsVerbatimArguments, true);
  for (const f of ['x.bat', 'x.cmd', 'x.hta', 'x.html.exe']) assert.equal(openCommand(f, 'win32', {}), null, f);
  assert.deepEqual(openCommand('/t/a.html', 'linux', {}).slice(0, 2), ['xdg-open', ['/t/a.html']]);
});

test('package.json points npm at the repo, so the README image renders on npmjs.com', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(pkg.repository?.url ?? '', /github\.com\/Usman1Abbas\/cc-flashback/);
});

test('story text wraps at 40 characters, keeping the // prefix', () => {
  const src = fs.readFileSync(new URL('../web/template.html', import.meta.url), 'utf8');
  const from = src.indexOf('const WRAP = 40;'), end = String.raw`}).join('\n');`;
  const wrap = new Function(src.slice(from, src.indexOf(end, from) + end.length) + '; return wrap;')();
  const out = wrap('// 50% of your prompts came between 10pm and 5am\nshort').split('\n');
  assert.deepEqual(out, ['// 50% of your prompts came between 10pm', '// and 5am', 'short']);
  assert.ok(wrap('// also qualified: Shell Wizard, Streak Keeper, Polyglot, Conductor').split('\n').every(l => l.length <= 40));
});
