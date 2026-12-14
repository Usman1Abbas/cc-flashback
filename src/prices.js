// $ per million tokens: [input, 5-minute cache write, 1-hour cache write, cache read, output]
// Source: platform.claude.com/docs/en/about-claude/pricing.md, checked 2026-12-14. Re-check before each release.
export const CHECKED = '2026-12-14';

const ROWS = [
  [['fable-5-2', 'mythos-5-2'], [8, 10, 16, 0.2, 40]],
  [['fable-5-1', 'mythos-5-1'], [10, 12.5, 20, 0.25, 50]],
  [['fable-5', 'mythos-5'], [10, 12.5, 20, 1, 50]],
  [['opus-5-5'], [4, 5, 8, 0.2, 20]],
  [['opus-5', 'opus-4-8', 'opus-4-7', 'opus-4-6', 'opus-4-5'], [5, 6.25, 10, 0.5, 25]],
  [['opus-4-1', 'opus-4'], [15, 18.75, 30, 1.5, 75]],
  [['sonnet-5-5'], [2, 2.5, 4, 0.1, 10]],
  [['sonnet-5'], [2, 2.5, 4, 0.2, 10]],
  [['sonnet-4-6', 'sonnet-4-5', 'sonnet-4'], [3, 3.75, 6, 0.3, 15]],
  [['haiku-5-5'], [0.1, 0.125, 0.2, 0.01, 0.5]],
  [['haiku-4-5'], [1, 1.25, 2, 0.1, 5]],
];
const PRICE = new Map(ROWS.flatMap(([ids, p]) => ids.map(id => [id, p])));
const HAIKU55_LONG = [0.5, 0.625, 1, 0.05, 2.5];           // prompts over 100K tokens
const FAST = { 'opus-5-5': [8, 40], 'fable-5-2': [16, 80], 'mythos-5-2': [16, 80], 'opus-5': [10, 50] };
const NEWEST = { fable: 'fable-5-2', mythos: 'mythos-5-2', opus: 'opus-5-5', sonnet: 'sonnet-5-5', haiku: 'haiku-5-5' };
const cap = s => s[0].toUpperCase() + s.slice(1);

// The model id is matched anywhere in the string, so prefixed ids such as Bedrock's
// "us.anthropic.claude-sonnet-4-5-20250929-v1:0" still map to "sonnet-4-5". Versions are 1–2 digits and never
// the start of a date ("opus-4-20250514" is "opus-4"; "3-5-sonnet-20241022" is the old form, not Sonnet 20241022).
const NEW_ID = /(fable|mythos|opus|sonnet|haiku)-(\d{1,2})(?!\d)(?:-(\d{1,2})(?!\d))?/;
const OLD_ID = /(?:^|\D)(\d+)(?:-(\d+))?-(opus|sonnet|haiku)/;
export function normalize(model) {
  const id = String(model).toLowerCase();
  let m = NEW_ID.exec(id);
  if (m) return `${m[1]}-${m[2]}${m[3] ? '-' + m[3] : ''}`;
  m = OLD_ID.exec(id);
  if (m) return `${m[1]}${m[2] ? '-' + m[2] : ''}-${m[3]}`;
  return id.replace(/^claude-/, '').replace(/-\d{8}$/, '');
}

// An id we can't parse is never shown verbatim: ARNs and gateway names can hold account ids or emails.
export function displayName(model) {
  const id = normalize(model);
  let m = id.match(/^(fable|mythos|opus|sonnet|haiku)-(\d+)(?:-(\d{1,2}))?$/);
  if (m) return `${cap(m[1])} ${m[2]}${m[3] ? '.' + m[3] : ''}`;
  m = id.match(/^(\d+)(?:-(\d+))?-(opus|sonnet|haiku)$/);
  if (m) return `${cap(m[3])} ${m[1]}${m[2] ? '.' + m[2] : ''}`;
  m = id.match(/fable|mythos|opus|sonnet|haiku/);
  return m ? cap(m[0]) : 'other';
}

// u = token counts of one reply: { i, w5, w1h, r, o, speed?, geo? }
export function cost(model, u) {
  const id = normalize(model);
  let p = PRICE.get(id), approx = false;
  if (!p) {
    const fam = Object.keys(NEWEST).find(f => id.includes(f));
    if (!fam) return { usd: 0, approx: false, unpriced: true };
    p = PRICE.get(NEWEST[fam]);
    approx = true;
  }
  if (id === 'haiku-5-5' && u.i + u.w5 + u.w1h + u.r > 100_000) p = HAIKU55_LONG;
  if (u.speed === 'fast' && Object.hasOwn(FAST, id)) {
    const [fi, fo] = FAST[id];
    p = [fi, fi * 1.25, fi * 2, fi * (p[3] / p[0]), fo];
  }
  const geo = u.geo === 'us' ? 1.1 : 1;
  const usd = (u.i * p[0] + u.w5 * p[1] + u.w1h * p[2] + u.r * p[3] + u.o * p[4]) * geo / 1e6;
  return { usd, approx, unpriced: false };
}
