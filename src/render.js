import fs from 'node:fs';

const TEMPLATE = new URL('../web/template.html', import.meta.url);

// `<` is escaped so no value can close the <script> tag; a function replacer keeps `$` in data literal.
export function renderHtml(stats, template = fs.readFileSync(TEMPLATE, 'utf8')) {
  if (!template.includes('/*__DATA__*/null')) throw new Error('template is missing the data slot');
  const json = JSON.stringify(stats).replace(/</g, '\\u003c');
  return template.replace('/*__DATA__*/null', () => json);
}
