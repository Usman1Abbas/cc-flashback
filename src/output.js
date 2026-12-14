import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Default: a fresh private folder (0700) in the temp dir and a new 0600 file, never an existing path.
// On Linux /tmp is shared: a predictable name could be pre-seeded with a symlink or read by other users.
export function writePage(html, out, today) {
  const file = out ? path.resolve(out)
    : path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cc-flashback-')), `cc-flashback-${today}.html`);
  fs.writeFileSync(file, html, { mode: 0o600, flag: out ? 'w' : 'wx' });
  return file;
}

// [command, args, spawn options] that open the page in the default browser, or null to leave it unopened.
export function openCommand(file, platform = process.platform, env = process.env) {
  if (!/\.html?$/i.test(file)) return null;                    // never hand a .bat, .cmd or .hta to the OS to "open"
  if (platform === 'win32') {
    // Quoted and passed verbatim, so & ^ ( ) % in a path stay literal instead of being run by cmd.exe.
    const cmd = path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
    return [cmd, ['/d', '/s', '/c', `start "" "${file}"`], { windowsVerbatimArguments: true }];
  }
  if (platform === 'darwin') return ['open', [file], {}];
  if (env.WSL_DISTRO_NAME) return ['sh', ['-c', 'wslview "$1" 2>/dev/null || explorer.exe "$(wslpath -w "$1")"', 'sh', file], {}];
  return ['xdg-open', [file], {}];
}
