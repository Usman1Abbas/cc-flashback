import fs from 'node:fs';
import path from 'node:path';
import { jsonLines, walk, pool, num } from './read.js';

const isCommand = s => { const t = String(s ?? '').trim(); return !t || t.startsWith('/') || t === 'exit' || t === 'quit'; };

// "Opened, never used" filter, calibrated 2026-12-13: used sessions pass 91/97, unused ones 2/171.
export function looksUsed(r) {
  if (r.prompts.length) return r.prompts.some(p => !p.cmd);
  let lo = Infinity, hi = -Infinity;                       // a loop, not Math.max(...): 150k values overflow the stack
  for (const t of r.times) { if (t < lo) lo = t; if (t > hi) hi = t; }
  return hi - lo >= 60_000;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const rowsOf = x => (Array.isArray(x) ? x.filter(r => r && typeof r.date === 'string' && DATE.test(r.date)) : []);
const entries = x => (x && typeof x === 'object' ? Object.entries(x) : []);

// Daily rows; tokens split into input/output/read/write with the model's all-time mix (an estimate, §6).
// A malformed file is skipped, never fatal.
export function readStatsCache(dir) {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(dir, 'stats-cache.json'), 'utf8'));
    const mix = new Map();
    for (const [m, u] of entries(d?.modelUsage)) {
      const i = num(u?.inputTokens), o = num(u?.outputTokens), r = num(u?.cacheReadInputTokens), w = num(u?.cacheCreationInputTokens);
      const sum = i + o + r + w;
      if (sum) mix.set(m, { i: i / sum, o: o / sum, r: r / sum, w: w / sum });
    }
    const days = rowsOf(d?.dailyActivity).map(a => ({ date: a.date, sessions: num(a.sessionCount) }));
    const tokens = [];
    for (const row of rowsOf(d?.dailyModelTokens)) {
      for (const [model, raw] of entries(row.tokensByModel)) {
        // shortcut: a model missing from modelUsage is treated as all cache reads (98% of real Claude Code traffic);
        // upgrade if stats-cache ever stops listing every model in modelUsage.
        const q = mix.get(model) || { i: 0, o: 0, r: 1, w: 0 }, total = num(raw);
        tokens.push({ date: row.date, model, i: Math.round(total * q.i), o: Math.round(total * q.o),
          r: Math.round(total * q.r), w5: Math.round(total * q.w), w1h: 0 });
      }
    }
    return { days, tokens };
  } catch { return null; }
}

// §6: sessions whose log is gone, rebuilt in memory from history.jsonl and the CLI cache logs.
export async function recover(folders, caches, known) {
  const counter = { bad: 0 };
  const recs = new Map(), orphans = [], seen = new Set();
  const get = id => recs.get(id) || recs.set(id, { id, cwd: null, cacheCwd: null, times: [], prompts: [], recovered: true }).get(id);

  for (const f of folders) {
    const file = path.join(f.path, 'history.jsonl');
    if (!fs.existsSync(file)) continue;
    try {
      for await (const h of jsonLines(file, counter)) {
        const t = Number(h.timestamp);
        if (!Number.isFinite(t)) continue;
        const key = `${h.sessionId || ''}|${t}`;            // the same history copied into two folders counts once
        if (seen.has(key)) continue;
        seen.add(key);
        if (!h.sessionId) { orphans.push(t); continue; }
        if (known.has(h.sessionId)) continue;
        const r = get(h.sessionId);
        r.times.push(t);
        r.prompts.push({ t, cmd: isCommand(h.display) });
        r.cwd ??= h.project;
      }
    } catch { /* unreadable history: skip it */ }
  }

  const readCache = async file => {
    const rows = [];
    try {
      for await (const c of jsonLines(file, counter)) {
        const t = Date.parse(c.timestamp);
        if (c.sessionId && !known.has(c.sessionId) && Number.isFinite(t)) rows.push([c.sessionId, t, c.cwd]);
      }
    } catch { /* unreadable cache log: skip it */ }
    return rows;
  };
  for (const dir of caches) {
    for (const rows of await pool(walk(dir), 16, readCache)) {
      for (const [id, t, cwd] of rows) { const r = get(id); r.times.push(t); r.cacheCwd ??= cwd; }
    }
  }

  const sessions = [];
  let dropped = 0;
  for (const r of recs.values()) {
    r.cwd ??= r.cacheCwd;
    delete r.cacheCwd;
    if (looksUsed(r)) sessions.push(r); else dropped++;
  }
  const statsCache = folders.map(f => readStatsCache(f.path)).filter(Boolean);
  return { sessions, orphans, dropped, bad: counter.bad, statsCache };
}
