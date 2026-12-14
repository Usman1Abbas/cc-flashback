import { windowOf, ymd } from './stats.js';

// Fictional numbers for `--demo` and README screenshots. Nothing here comes from this machine.
export function demoStats(now = Date.now()) {
  const { start, end } = windowOf(now);
  let seed = 7;
  const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  const heat = [];
  for (const d = new Date(start); d.getTime() <= end; d.setDate(d.getDate() + 1)) heat.push(rnd() < 0.32 ? 0 : 1 + Math.floor(rnd() * 4));
  const hourly = [14, 6, 2, 0, 0, 0, 1, 3, 22, 61, 88, 96, 70, 84, 102, 98, 91, 76, 58, 66, 83, 97, 64, 31].map(x => x * 5);
  const prompts = hourly.reduce((a, b) => a + b, 0);                      // 6,065
  const night = [22, 23, 0, 1, 2, 3, 4].reduce((a, h) => a + hourly[h], 0);
  return {
    version: 1, generated: ymd(now), range: { from: ymd(start), to: ymd(now) },
    boot: { folders: [{ label: '~/.claude', files: 241 }, { label: '~/.claude-work', files: 63 }, { label: 'wsl:Ubuntu ~/.claude', files: 18 }],
      recovered: 0, duplicates: 4, bad: 0 },
    hours: 412.5, sessions: 318, prompts,
    projects: [
      { name: 'rocket-app', hours: 140.2, sessions: 96 }, { name: 'api-gateway', hours: 88.4, sessions: 61 },
      { name: 'dotfiles', hours: 31, sessions: 40 }, { name: 'blog', hours: 22.7, sessions: 18 },
      { name: 'ml-notebook', hours: 15.1, sessions: 9 },
    ],
    tools: [{ name: 'Bash', calls: 9120 }, { name: 'Read', calls: 6410 }, { name: 'Edit', calls: 4380 },
      { name: 'Grep', calls: 1720 }, { name: 'mcp:github', calls: 1105 }],
    toolCalls: 24800,
    models: [{ name: 'Opus 5.5', share: 0.81 }, { name: 'Sonnet 5.5', share: 0.15 }, { name: 'Haiku 5.5', share: 0.04 }],
    tokens: { input: 2_100_000, write5m: 44_000_000, write1h: 51_000_000, read: 4_900_000_000, output: 23_000_000, total: 5_020_100_000 },
    cost: { usd: 1342.18, approx: false, unpricedTokens: 0, estimateDays: 0, noTokenDays: 0 },
    hourly, weekday: [610, 980, 1040, 1010, 920, 870, 635], peakHour: 14, peakDay: 2, nightShare: night / prompts,
    heat, activeDays: heat.filter(Boolean).length, streak: { longest: 23, current: 6 },
    busiest: { date: ymd(start + 200 * 86_400_000 + 43_200_000), prompts: 212 },
    longestSessionHours: 9.4,
    languages: [{ name: 'TypeScript', share: 0.46 }, { name: 'Python', share: 0.21 }, { name: 'Markdown', share: 0.14 },
      { name: 'Go', share: 0.09 }, { name: 'Shell', share: 0.05 }],
    fun: { agents: 412, stopped: 97, please: 230, thanks: 158 },
    personality: { name: 'STREAK KEEPER', reason: 'you kept a 23-day streak', also: [] },
    notice: null, thin: false,
  };
}
