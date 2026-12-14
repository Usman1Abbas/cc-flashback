import os from 'node:os';
import { cost, displayName } from './prices.js';

let USER = '';
try { USER = os.userInfo().username.toLowerCase(); } catch { /* no passwd entry: skip the user-name check */ }

const DAY = 86_400_000;
const CAP = 30 * 60_000;                                   // §7: each gap counts at most 30 min
const pad = n => String(n).padStart(2, '0');
const round1 = x => Math.round(x * 10) / 10;
const inc = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
const byCount = m => [...m].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
const pct = x => `${Math.round(x * 100)}%`;
const hm = min => (min >= 60 ? `${Math.floor(min / 60)}h ${Math.round(min % 60)}m` : `${Math.round(min)} min`);

export const ymd = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const dateMs = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const prevDay = d => ymd(dateMs(d) - DAY / 2);              // DST-safe: local midnight minus 12 h

export function windowOf(now) {
  const n = new Date(now);
  return {
    start: new Date(n.getFullYear() - 1, n.getMonth(), n.getDate() + 1).getTime(),
    end: new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1).getTime() - 1,
  };
}

export function duration(times, inWin) {
  const t = times.filter(inWin).sort((a, b) => a - b);
  let ms = 0;
  for (let i = 1; i < t.length; i++) ms += Math.min(t[i] - t[i - 1], CAP);
  return ms;
}

export function streaks(days, today) {
  let longest = 0, run = 0, prev = null;
  for (const d of [...days].sort()) {
    run = prev && Math.round((dateMs(d) - dateMs(prev)) / DAY) === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = d;
  }
  let current = 0;
  let d = days.has(today) ? today : days.has(prevDay(today)) ? prevDay(today) : null;
  while (d && days.has(d)) { current++; d = prevDay(d); }
  return { longest, current };
}

// The last folder of the path, unless that folder is a home folder or names the user or their employer.
export function projectName(cwd, user = USER) {
  if (!cwd) return 'unknown';
  const p = String(cwd).replace(/[\\/]+$/, '');
  if (p === '/root' || /(^|[\\/])(home|Users)[\\/][^\\/]+$/i.test(p)) return '~';
  const last = p.split(/[\\/]/).pop() || '~';
  if (user && last.toLowerCase() === user) return '~';           // a home folder elsewhere: /home2/jdoe, D:\jdoe
  if (/^OneDrive - /i.test(last)) return 'OneDrive';               // "OneDrive - <Employer>"
  return last;
}

export const PERSONAS = [
  ['Night Owl', f => f.nightShare >= 0.4, f => `${pct(f.nightShare)} of your prompts came between 10pm and 5am`],
  ['Marathoner', f => f.avgMin >= 180, f => `your average session ran ${hm(f.avgMin)}`],
  ['Conductor', f => f.top3.some(n => n === 'Task' || n === 'Agent'), () => 'agents are one of your top 3 tools'],
  ['Shell Wizard', f => f.shellShare >= 0.5, f => `${pct(f.shellShare)} of tool calls were shell commands`],
  ['Streak Keeper', f => f.longest >= 21, f => `you kept a ${f.longest}-day streak`],
  ['Polyglot', f => f.bigLangs >= 4, f => `${f.bigLangs} languages each took 10%+ of edits`],
  ['Sprinter', f => f.avgMin < 20 && f.sessions >= 50, f => `${f.sessions} sessions, ${Math.round(f.avgMin)} min on average`],
  ['Builder', () => true, () => 'you kept on building'],
];

export function personality(f) {
  const hits = PERSONAS.filter(([, test]) => test(f));
  const [name, , why] = hits[0];
  return { name: name.toUpperCase(), reason: why(f), also: hits.slice(1).map(h => h[0]).filter(n => n !== 'Builder') };
}

// §6–§8. Output holds aggregates only: no prompt text, paths, file names or account ids.
export function computeStats({ logs, rec, folders = [] }, { now = Date.now() } = {}) {
  const { start, end } = windowOf(now);
  const inWin = t => t >= start && t <= end;
  const today = ymd(now);

  const logged = [...logs.sessions.values()].filter(s => s.prompts.some(p => inWin(p.t)));
  const recovered = rec.sessions.filter(s => s.times.some(inWin));

  // Days with session-log or recovered data; history lines without an id and stats-cache only fill the rest.
  const covered = new Set();
  for (const s of [...logs.sessions.values(), ...recovered]) for (const t of s.times) if (inWin(t)) covered.add(ymd(t));
  const orphans = rec.orphans.filter(t => inWin(t) && !covered.has(ymd(t)));
  const scDays = new Map(), scTokens = new Map();
  for (const sc of rec.statsCache) {
    for (const d of sc.days) if (inWin(dateMs(d.date)) && !covered.has(d.date)) scDays.set(d.date, Math.max(scDays.get(d.date) || 0, d.sessions));
    for (const t of sc.tokens) if (inWin(dateMs(t.date)) && !covered.has(t.date)) scTokens.set(`${t.date}|${t.model}`, t);
  }

  const promptTimes = [...logged, ...recovered].flatMap(s => s.prompts.map(p => p.t)).concat(orphans).filter(inWin);
  const active = new Set([...covered, ...promptTimes.map(ymd), ...scDays.keys()]);

  // sessions, hours, projects
  const counted = [...logged, ...recovered].map(s => ({ s, ms: duration(s.times, inWin) }));
  const totalMs = counted.reduce((a, c) => a + c.ms, 0);
  const sessions = counted.length + [...scDays.values()].reduce((a, b) => a + b, 0);
  const proj = new Map();
  for (const { s, ms } of counted) {
    const name = projectName(s.cwd), key = name.toLowerCase();
    const p = proj.get(key) || proj.set(key, { name, ms: 0, sessions: 0 }).get(key);
    p.ms += ms;
    p.sessions++;
  }
  const projects = [...proj.values()].sort((a, b) => b.ms - a.ms || a.name.localeCompare(b.name)).slice(0, 5)
    .map(p => ({ name: p.name, hours: round1(p.ms / 3.6e6), sessions: p.sessions }));

  // tools, languages, fun counters: real logs only
  const tools = new Map(), langs = new Map(), fun = { agents: 0, stopped: 0, please: 0, thanks: 0 };
  let toolCalls = 0, edits = 0;
  for (const s of logged) {
    for (const t of s.tools) if (inWin(t.t)) { inc(tools, t.name); toolCalls++; if (t.name === 'Task' || t.name === 'Agent') fun.agents++; }
    for (const e of s.edits) if (inWin(e.t)) { inc(langs, e.lang); edits++; }
    for (const p of s.prompts) if (inWin(p.t)) { fun.please += p.please; fun.thanks += p.thanks; }
    fun.stopped += s.stopped.filter(inWin).length;
  }
  const toolList = byCount(tools);

  // tokens and API value
  const tok = { input: 0, write5m: 0, write1h: 0, read: 0, output: 0 };
  const byModel = new Map(), tokenDays = new Set();
  let usd = 0, approx = false, unpricedTokens = 0;
  const addTokens = (model, u, day) => {
    tok.input += u.i; tok.write5m += u.w5; tok.write1h += u.w1h; tok.read += u.r; tok.output += u.o;
    const total = u.i + u.w5 + u.w1h + u.r + u.o;
    inc(byModel, displayName(model), total);
    const c = cost(model, u);
    usd += c.usd;
    approx ||= c.approx;
    if (c.unpriced) unpricedTokens += total;
    tokenDays.add(day);
  };
  for (const r of logs.replies.values()) if (inWin(r.t)) addTokens(r.model, r, ymd(r.t));
  for (const t of scTokens.values()) addTokens(t.model, t, t.date);
  const totalTokens = Object.values(tok).reduce((a, b) => a + b, 0);

  // when
  const hourly = Array(24).fill(0), weekday = Array(7).fill(0), perDay = new Map();
  for (const t of promptTimes) { const d = new Date(t); hourly[d.getHours()]++; weekday[d.getDay()]++; inc(perDay, ymd(t)); }
  const night = [22, 23, 0, 1, 2, 3, 4].reduce((a, h) => a + hourly[h], 0);
  const nightShare = promptTimes.length ? night / promptTimes.length : 0;
  const argmax = a => a.indexOf(Math.max(...a));

  // heatmap: 0 idle, 1–4 quartiles of prompts on active days (active with no prompts = 1)
  const counts = [...perDay.values()].sort((a, b) => a - b);
  const q = f => counts[Math.min(counts.length - 1, Math.floor(f * counts.length))] || 0;
  const [q1, q2, q3] = [q(0.25), q(0.5), q(0.75)];
  const heat = [];
  for (const d = new Date(start); d.getTime() <= end; d.setDate(d.getDate() + 1)) {
    const k = ymd(d.getTime()), c = perDay.get(k) || 0;
    heat.push(!active.has(k) ? 0 : c <= q1 ? 1 : c <= q2 ? 2 : c <= q3 ? 3 : 4);
  }

  const streak = streaks(active, today);
  const busiest = byCount(perDay)[0];
  const avgMin = counted.length ? totalMs / counted.length / 60_000 : 0;
  const shell = (tools.get('Bash') || 0) + (tools.get('PowerShell') || 0);
  const persona = personality({
    nightShare, avgMin, top3: toolList.slice(0, 3).map(t => t[0]),
    shellShare: toolCalls ? shell / toolCalls : 0, longest: streak.longest,
    bigLangs: [...langs.values()].filter(c => c / edits >= 0.1).length, sessions,
  });

  const recMonths = new Set([...recovered.flatMap(s => s.times.filter(inWin)), ...orphans].map(t => ymd(t).slice(0, 7))
    .concat([...scDays.keys()].map(d => d.slice(0, 7))));
  const cleanupFix = folders.some(f => !(f.cleanupDays > 30));

  return {
    version: 1, generated: today, range: { from: ymd(start), to: today },
    boot: { folders: logs.perFolder, recovered: recovered.length, duplicates: logs.duplicates, bad: logs.bad + rec.bad },
    hours: round1(totalMs / 3.6e6), sessions, prompts: promptTimes.length,
    projects,
    tools: toolList.slice(0, 5).map(([name, calls]) => ({ name, calls })), toolCalls,
    models: byCount(byModel).slice(0, 5).map(([name, n]) => ({ name, share: totalTokens ? n / totalTokens : 0 })),
    tokens: { ...Object.fromEntries(Object.entries(tok).map(([k, v]) => [k, Math.round(v)])), total: Math.round(totalTokens) },
    cost: {
      usd: Math.round(usd * 100) / 100, approx, unpricedTokens: Math.round(unpricedTokens),
      estimateDays: new Set([...scTokens.values()].map(t => t.date)).size,
      noTokenDays: [...active].filter(d => !tokenDays.has(d)).length,
    },
    hourly, weekday, peakHour: argmax(hourly), peakDay: argmax(weekday), nightShare,
    heat, activeDays: active.size, streak,
    busiest: busiest ? { date: busiest[0], prompts: busiest[1] } : null,
    longestSessionHours: round1(counted.reduce((m, c) => Math.max(m, c.ms), 0) / 3.6e6),
    languages: byCount(langs).slice(0, 5).map(([name, c]) => ({ name, share: c / edits })),
    fun, personality: persona,
    notice: recMonths.size || cleanupFix ? { recoveredMonths: recMonths.size, cleanupFix } : null,
    thin: sessions < 3,
  };
}
