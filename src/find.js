import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const isDir = p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const isFile = p => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const list = p => { try { return fs.readdirSync(p); } catch { return []; } };
export const isClaudeFolder = p => isDir(path.join(p, 'projects')) || isFile(path.join(p, 'history.jsonl'));

function cleanupDays(p) {
  try { return JSON.parse(fs.readFileSync(path.join(p, 'settings.json'), 'utf8')).cleanupPeriodDays; }
  catch { return undefined; }
}

export function wslDistros() {
  try {
    const wsl = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wsl.exe');   // absolute: never a planted wsl.exe
    return execFileSync(wsl, ['-l', '-q'], { timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString('utf16le').split(/\r?\n/).map(s => s.replace(/\0/g, '').trim())
      .filter(d => d && !d.startsWith('docker-desktop'));
  } catch { return []; }
}

// Folder and distro names go on the page, so only plain short names pass ("work", "Debian");
// anything that could be a person or an address ("jane.doe@acme.com") is shown generically.
const plain = (s, re) => (re.test(s) ? s : null);
const SUFFIX = /^[A-Za-z0-9_-]{1,24}$/, DISTRO = /^[A-Za-z0-9._-]{1,40}$/;

// §5. Labels never contain absolute paths or user names: they are shown on the page.
export function findFolders({ home = os.homedir(), env = process.env, platform = process.platform,
  distros = wslDistros, log = () => {} } = {}) {
  const cands = [], caches = [], skipped = [];
  const add = (p, label) => cands.push({ p, label });

  add(path.join(home, '.claude'), '~/.claude');
  for (const n of list(home).filter(n => n.startsWith('.claude-')).sort()) {
    add(path.join(home, n), plain(n.slice(8), SUFFIX) ? `~/${n}` : '~/.claude-*');
  }
  if (env.CLAUDE_CONFIG_DIR) add(env.CLAUDE_CONFIG_DIR, '$CLAUDE_CONFIG_DIR');

  if (platform === 'win32') {
    caches.push(path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'claude-cli-nodejs', 'Cache'));
    for (const d of distros()) {
      const name = plain(d, DISTRO) || 'distro';
      log(`› waking wsl:${name}…`);
      const root = `\\\\wsl.localhost\\${d}`;
      for (const u of list(path.join(root, 'home'))) {
        add(path.join(root, 'home', u, '.claude'), `wsl:${name} ~/.claude`);
        caches.push(path.join(root, 'home', u, '.cache', 'claude-cli-nodejs'));
      }
      add(path.join(root, 'root', '.claude'), `wsl:${name} /root/.claude`);
    }
  } else {
    caches.push(platform === 'darwin'
      ? path.join(home, 'Library', 'Caches', 'claude-cli-nodejs')          // unverified on a real Mac (§14)
      : path.join(env.XDG_CACHE_HOME || path.join(home, '.cache'), 'claude-cli-nodejs'));
    if (env.WSL_DISTRO_NAME) {
      for (const u of list('/mnt/c/Users')) {
        add(path.join('/mnt/c/Users', u, '.claude'), 'windows ~/.claude');
        caches.push(path.join('/mnt/c/Users', u, 'AppData', 'Local', 'claude-cli-nodejs', 'Cache'));
      }
    }
  }

  const seen = new Set(), folders = [];
  for (const { p, label } of cands) {
    if (!isDir(p)) {
      if (label === '$CLAUDE_CONFIG_DIR') skipped.push({ label, reason: 'not found' });
      continue;
    }
    let real;
    try { real = fs.realpathSync(p); } catch (e) { skipped.push({ label, reason: e.code || 'unreadable' }); continue; }
    if (seen.has(real) || !isClaudeFolder(p)) continue;
    seen.add(real);
    folders.push({ path: p, label, cleanupDays: cleanupDays(p) });
  }
  return { folders, caches: caches.filter(isDir), skipped };
}
