process.env.TZ = 'UTC';
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHome, foldersOf } from './fixtures.js';
import { readLogs, classifyUser, language, toolName, isToolResult, pool } from '../src/read.js';

const u = content => ({ type: 'user', message: { content } });

test('classifyUser', () => {
  assert.deepEqual(classifyUser(u('please, please')), { kind: 'prompt', please: 2, thanks: 0 });
  assert.equal(classifyUser(u([{ type: 'tool_result', content: 'x' }])), null);
  assert.equal(classifyUser({ ...u('x'), isMeta: true }), null);
  assert.equal(classifyUser(u('<local-command-stdout>x</local-command-stdout>')), null);
  assert.deepEqual(classifyUser(u([{ type: 'text', text: '[Request interrupted by user for tool use]' }])), { kind: 'stopped' });
  assert.equal(classifyUser(u('<command-name>/model</command-name>')).kind, 'prompt');
});

test('language and toolName', () => {
  assert.equal(language('C:\\x\\app.tsx'), 'TypeScript');
  assert.equal(language('/a/Dockerfile'), 'Dockerfile');
  assert.equal(language('/a/x.weird'), '.weird');
  assert.equal(toolName('mcp__claude-artifacts__publish'), 'mcp:claude-artifacts');
});

test('readLogs merges folders, prefers real logs, dedupes tokens, skips copilot', async () => {
  const r = await readLogs(foldersOf(makeHome()));
  assert.deepEqual([...r.sessions.keys()].sort(), ['s1', 's2']);
  const s1 = r.sessions.get('s1'), s2 = r.sessions.get('s2');
  assert.equal(s1.entries, 9);             // the full copy beats the 3-line copy
  assert.equal(s2.rebuilt, false);         // the real log beats the bigger rebuilt one
  assert.equal(s1.prompts.length, 3);
  assert.equal(s1.stopped.length, 1);
  assert.deepEqual(s1.tools.map(t => t.name), ['Bash', 'Edit', 'Agent']);
  assert.deepEqual(s1.edits.map(e => e.lang), ['TypeScript']);
  assert.deepEqual([...r.replies.keys()].sort(), ['m1:r1', 'm2:r2', 'm3:r3', 'm4:r4']);
  assert.equal(r.duplicates, 2);
  assert.deepEqual(r.perFolder.map(f => f.files), [2, 2, 0]);
});

test('isToolResult never skips an assistant reply', () => {
  assert.equal(isToolResult('{"type":"user","message":{"content":[{"type":"tool_result","content":"x"}]}}'), true);
  assert.equal(isToolResult('{"type":"assistant","message":{"content":[{"type":"text","text":"x"}]},"note":{"type":"tool_result"}}'), false);
  assert.equal(isToolResult('{"type":"user","message":{"content":"what does \\"type\\":\\"tool_result\\" mean?"}}'), false);
});

test('pool keeps input order', async () => {
  const out = await pool([30, 10, 20], 2, ms => new Promise(r => setTimeout(() => r(ms), ms)));
  assert.deepEqual(out, [30, 10, 20]);
});
