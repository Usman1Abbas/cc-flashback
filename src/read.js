import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

// Whole-file reads are far faster than 64 KB chunks, above all over \\wsl.localhost; huge files still stream.
// shortcut: WSL folders are read over \\wsl.localhost (~17 MB/s, ~50 s per GB); streaming `tar` out of wsl.exe
// would be ~5x faster, if people report slow runs.
async function* rawLines(file) {
  if (fs.statSync(file).size < 256 * 2 ** 20) { yield* (await fs.promises.readFile(file, 'utf8')).split('\n'); return; }
  yield* readline.createInterface({ input: fs.createReadStream(file, { highWaterMark: 1 << 20 }), crlfDelay: Infinity });
}

// Parses each JSONL line; bad lines are counted, never thrown. `skip(line)` drops a line before parsing.
export async function* jsonLines(file, counter, skip) {
  for await (const line of rawLines(file)) {
    if (!line.trim() || (skip && skip(line))) continue;
    try { yield JSON.parse(line); } catch { counter.bad++; }
  }
}

// Runs fn over items with at most n in flight; results keep input order, so merging stays deterministic.
export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const k = next++; out[k] = await fn(items[k]); } };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

export function walk(dir, out = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.jsonl')) out.push(p);
  }
  return out;
}

const LANG = {
  ts: 'TypeScript', tsx: 'TypeScript', mts: 'TypeScript', cts: 'TypeScript',
  js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript',
  py: 'Python', rb: 'Ruby', go: 'Go', rs: 'Rust', java: 'Java', kt: 'Kotlin', swift: 'Swift',
  c: 'C', h: 'C', cpp: 'C++', cc: 'C++', hpp: 'C++', cs: 'C#', php: 'PHP', dart: 'Dart', lua: 'Lua', r: 'R',
  html: 'HTML', css: 'CSS', scss: 'CSS', vue: 'Vue', svelte: 'Svelte', md: 'Markdown', mdx: 'Markdown',
  json: 'JSON', yaml: 'YAML', yml: 'YAML', toml: 'TOML', sql: 'SQL', sh: 'Shell', bash: 'Shell',
  ps1: 'PowerShell', ipynb: 'Jupyter',
};
const BY_NAME = { dockerfile: 'Dockerfile', makefile: 'Makefile' };

// Only the language leaves this function, never the file name.
export function language(file) {
  const base = String(file).replace(/\\/g, '/').split('/').pop().toLowerCase();
  if (BY_NAME[base]) return BY_NAME[base];
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return 'other';
  const ext = base.slice(dot + 1);
  return LANG[ext] || '.' + ext;
}

export const toolName = n => { const m = /^mcp__(.+?)__/.exec(n || ''); return m ? `mcp:${m[1]}` : (n || '?'); };

const PLEASE = /\bplease\b/gi, THANKS = /\b(thanks|thank you)\b/gi;
const count = (re, s) => (s.match(re) || []).length;

// A typed prompt, an interrupt, or nothing (§7). Prompt text never leaves this function.
export function classifyUser(e) {
  if (e.isMeta) return null;
  const c = e.message?.content;
  let text;
  if (typeof c === 'string') text = c;
  else if (Array.isArray(c)) {
    if (c.some(b => b?.type === 'tool_result')) return null;
    const parts = c.filter(b => b?.type === 'text').map(b => b.text || '');
    if (!parts.length) return null;
    text = parts.join('\n');
  } else return null;
  const t = text.trimStart();
  if (t.startsWith('<local-command-')) return null;
  if (t.startsWith('[Request interrupted by user')) return { kind: 'stopped' };
  return { kind: 'prompt', please: count(PLEASE, t), thanks: count(THANKS, t) };
}

// Tool results are ~70% of log bytes and feed no card; an assistant line always has "type":"assistant", so it is never skipped.
export const isToolResult = l => l.includes('"type":"tool_result"') && !l.includes('"type":"assistant"');

const EDIT_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);

function replyOf(e, t) {
  const m = e.message, u = m?.usage;
  if (!u || !m.model || m.model === '<synthetic>') return null;
  const cc = u.cache_creation || {};
  const w1h = cc.ephemeral_1h_input_tokens || 0;
  const w5 = cc.ephemeral_5m_input_tokens ?? Math.max(0, (u.cache_creation_input_tokens || 0) - w1h);
  return {
    key: m.id && e.requestId ? `${m.id}:${e.requestId}` : (e.uuid ?? `${t}:${m.model}`),
    t, model: m.model, i: u.input_tokens || 0, w5: w5 || 0, w1h, r: u.cache_read_input_tokens || 0,
    o: u.output_tokens || 0, speed: u.speed, geo: u.inference_geo,
  };
}

async function readSession(file, counter) {
  const s = { id: path.basename(file, '.jsonl'), cwd: null, rebuilt: false, entries: 0,
    times: [], prompts: [], stopped: [], tools: [], edits: [] };
  const replies = [];
  for await (const e of jsonLines(file, counter, isToolResult)) {
    if (e.version === 'copilot') continue;
    if (e.subtype === 'rebuilt_from_logs' || e.version === 'rebuilt') s.rebuilt = true;
    if (e.type !== 'user' && e.type !== 'assistant') continue;
    const t = Date.parse(e.timestamp);
    if (!Number.isFinite(t)) continue;
    s.cwd ??= e.cwd;
    s.entries++;
    s.times.push(t);
    if (e.type === 'user') {
      const k = classifyUser(e);
      if (k?.kind === 'prompt') s.prompts.push({ t, please: k.please, thanks: k.thanks });
      else if (k?.kind === 'stopped') s.stopped.push(t);
      continue;
    }
    const r = replyOf(e, t);
    if (r) replies.push(r);
    for (const b of Array.isArray(e.message?.content) ? e.message.content : []) {
      if (b?.type !== 'tool_use') continue;
      s.tools.push({ t, name: toolName(b.name) });
      const f = b.input?.file_path ?? b.input?.notebook_path;
      if (EDIT_TOOLS.has(b.name) && f) s.edits.push({ t, lang: language(f) });
    }
  }
  return { s, replies };
}

const rank = s => (s.rebuilt ? 0 : 1e12) + s.entries;   // any real log beats any rebuilt one

// §6: one record per session id across folders; subagent logs give tokens only.
export async function readLogs(folders, onFolder = () => {}) {
  const counter = { bad: 0 };
  const sessions = new Map(), replies = new Map(), perFolder = [];
  let duplicates = 0, unreadable = 0;
  for (const f of folders) {
    let files = 0;
    const list = walk(path.join(f.path, 'projects'));
    const results = await pool(list, 8, file => readSession(file, counter).catch(() => null));
    for (const [k, file] of list.entries()) {
      const got = results[k];
      if (!got) { unreadable++; continue; }
      for (const r of got.replies) if (!replies.has(r.key)) replies.set(r.key, r);
      if (path.basename(file).startsWith('agent-') || !got.s.entries) continue;
      files++;
      const old = sessions.get(got.s.id);
      if (old) {
        duplicates++;
        if (rank(got.s) <= rank(old)) continue;
      }
      sessions.set(got.s.id, got.s);
    }
    perFolder.push({ label: f.label, files });
    onFolder(perFolder.at(-1));
  }
  return { sessions, replies, duplicates, perFolder, bad: counter.bad, unreadable };
}
