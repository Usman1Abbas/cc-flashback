import crypto from 'node:crypto';
import fs from 'node:fs';

const TEMPLATE = new URL('../web/template.html', import.meta.url);

// `<` is escaped so no value can close the <script> tag; a function replacer keeps `$` in data literal.
// The CSP then allows exactly this one script by its sha256, so even if some value ever reached the DOM as
// HTML, an injected <script> or onerror= handler could not run.
export function renderHtml(stats, template = fs.readFileSync(TEMPLATE, 'utf8')) {
  if (!template.includes('/*__DATA__*/null')) throw new Error('template is missing the data slot');
  const json = JSON.stringify(stats).replace(/</g, '\\u003c');
  // Browsers hash the script after turning CRLF into LF, so hash (and write) LF only.
  let html = template.replace(/\r\n?/g, '\n').replace('/*__DATA__*/null', () => json);
  const start = html.indexOf('<script>') + '<script>'.length, end = html.indexOf('</script>', start);
  if (html.includes("script-src 'unsafe-inline'") && start > 7 && end > start) {
    const hash = crypto.createHash('sha256').update(html.slice(start, end), 'utf8').digest('base64');
    html = html.replace("script-src 'unsafe-inline'", () => `script-src 'sha256-${hash}'`);
  }
  return html;
}
