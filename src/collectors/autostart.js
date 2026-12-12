// Desktop autostart (Linux): .desktop files in ~/.config/autostart (your user) and
// /etc/xdg/autostart (everyone) start a program when you log in to the desktop.

import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { requireLinux, localPath } from '../platform.js';
import { hideSecrets } from '../secrets.js';

export const AUTOSTART_FOLDERS = ['~/.config/autostart', '/etc/xdg/autostart'];

// "Exec=/usr/bin/x --flag" -> "/usr/bin/x --flag", plus " · hidden" when switched off.
export function describeDesktop(text) {
  const field = (key) => text.match(new RegExp(`^${key}[ \\t]*=[ \\t]*(.*)$`, 'm'))?.[1]?.trim() ?? '';
  return [hideSecrets(field('Exec')) || '(no program)', /^true$/i.test(field('Hidden')) && 'hidden', /^false$/i.test(field('X-GNOME-Autostart-enabled')) && 'off'].filter(Boolean).join(' · ');
}

export async function collectAutostart(run, { home = homedir(), root = '', linux = false } = {}) {
  if (!linux) requireLinux('desktop autostart');
  const result = {};
  for (const folder of AUTOSTART_FOLDERS) {
    const dir = localPath(folder, home, root);
    const names = await readdir(dir).catch(() => null);
    if (!names) continue;
    const entries = {};
    for (const name of names.filter((n) => n.endsWith('.desktop')).sort()) {
      const text = await readFile(join(dir, name), 'utf8').catch(() => null);
      if (text !== null) entries[name] = describeDesktop(text);
    }
    result[folder] = entries;
  }
  return result;
}
