import fs from 'node:fs';
import path from 'node:path';
import { jsonLines, walk, pool } from './read.js';

const isCommand = s => { const t = String(s ?? '').trim(); return !t || t.startsWith('/') || t === 'exit' || t === 'quit'; };

// "Opened, never used" filter, calibrated 2026-12-13: used sessions pass 91/97, unused ones 2/171.
export function looksUsed(r) {
  if (r.prompts.length) return r.prompts.some(p => !p.cmd);
  return Math.max(...r.times) - Math.min(...r.times) >= 60_000;
}

// Daily rows; tokens split into input/output/read/write with the model's all-time mix (an estimate, §6).
export function readStatsCache(dir) {
  let d;
  try { d = JSON.parse(fs.readFileSync(path.join(dir, 'stats-cache.json'), 'utf8')); } catch { return null; }
  const mix = {};
  for (const [m, u] of Object.entries(d.modelUsage || {})) {
    const i = u.inputTokens || 0, o = u.outputTokens || 0, r = u.cacheReadInputTokens || 0, w = u.cacheCreationInputTokens || 0;
    const sum = i + o + r + w;
    if (sum) mix[m] = { i: i / sum, o: o / sum, r: r / sum, w: w / sum };
  }
  const days = (d.dailyActivity || []).map(a => ({ date: a.date, sessions: a.sessionCount || 0 }));
  const tokens = [];
  for (const row of d.dailyModelTokens || []) {
    for (const [model, total] of Object.entries(row.tokensByModel || {})) {
      // shortcut: a model missing from modelUsage is treated as all cache reads (98% of real Claude Code traffic);
      // upgrade if stats-cache ever stops listing every model in modelUsage.
      const q = mix[model] || { i: 0, o: 0, r: 1, w: 0 };
      tokens.push({ date: row.date, model, i: Math.round(total * q.i), o: Math.round(total * q.o),
        r: Math.round(total * q.r), w5: Math.round(total * q.w), w1h: 0 });
    }
  }
  return { days, tokens };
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
