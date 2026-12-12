// The hosts file: a list that tells the computer which address a website name points to,
// before asking the internet. An entry here can send you to a different server than the
// real site, or block a site (for example an update server).

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { requireWindows } from '../powershell.js';

// Returns { "1.2.3.4 example.com": "" } for every line that is not empty or a comment.
export function parseHosts(text) {
  const result = {};
  for (const line of text.split(/\r?\n/)) {
    const entry = line.replace(/#.*/, '').trim().replace(/\s+/g, ' ');
    if (entry) result[entry] = '';
  }
  return result;
}

export async function collectHosts() {
  if (process.platform !== 'win32') return parseHosts(await readFile('/etc/hosts', 'utf8').catch(() => ''));
  requireWindows('hosts file');
  const file = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'drivers', 'etc', 'hosts');
  return parseHosts(await readFile(file, 'utf8').catch(() => ''));
}
