// systemd: how Linux starts programs by itself. A unit file in /etc/systemd/system (or
// ~/.config/systemd/user for your user) describes a service or a timer; "enabling" it
// adds a link in a *.wants folder so it starts at boot or login. `apt install` of a
// server, `systemctl enable` and many install scripts (Ollama, Docker...) add these.
// Units shipped by packages live in /lib/systemd/system and only show up here once enabled.

import { readdir, readFile, readlink, lstat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { requireLinux, localPath } from '../platform.js';
import { hideSecrets } from '../secrets.js';

export const SYSTEMD_FOLDERS = ['~/.config/systemd/user', '/etc/systemd/system', '/etc/systemd/user'];
const UNIT = /\.(service|timer|socket|path|mount|target)$/;

// One line per unit: "/usr/local/bin/ollama serve · as ollama" or "timer: daily".
export function describeUnit(text) {
  const values = (key) => [...text.matchAll(new RegExp(`^[ \\t]*${key}[ \\t]*=[ \\t]*(.*)$`, 'gmi'))].map((m) => m[1].trim()).filter(Boolean);
  const exec = values('ExecStart')[0]?.replace(/^[-@:+!]+/, '') ?? '';
  const when = [...values('OnCalendar'), ...values('OnBootSec').map((v) => `${v} after boot`), ...values('OnUnitActiveSec').map((v) => `every ${v}`)];
  return [
    exec && hideSecrets(exec),
    values('User')[0] && `as ${values('User')[0]}`,
    when.length && `timer: ${when.join(', ')}`,
    values('ListenStream')[0] && `listens on ${values('ListenStream')[0]}`,
  ].filter(Boolean).join(' · ') || `fingerprint ${createHash('sha256').update(text).digest('hex').slice(0, 8)}`;
}

const readText = (file) => readFile(file, 'utf8').catch(() => null);

// Returns { "/etc/systemd/system": { "ollama.service": "…", "multi-user.target.wants/ollama.service": "enabled · …" } }.
export async function collectSystemd(run, { home = homedir(), root = '', linux = false } = {}) {
  if (!linux) requireLinux('systemd');
  const result = {};
  for (const folder of SYSTEMD_FOLDERS) {
    const dir = localPath(folder, home, root);
    const names = await readdir(dir).catch(() => null);
    if (!names) continue;
    const units = {};
    for (const name of names.sort()) {
      const path = join(dir, name);
      const info = await lstat(path).catch(() => null);
      if (!info) continue;
      if (UNIT.test(name)) {
        // A link to /dev/null means the unit is switched off ("masked").
        const link = info.isSymbolicLink() ? await readlink(path).catch(() => '') : '';
        units[name] = link === '/dev/null' ? 'masked' : describeUnit((await readText(path)) ?? '');
      } else if (info.isDirectory() && /\.(wants|requires)$/.test(name)) {
        // Enabled units: links to the unit file that should start with this target.
        for (const unit of (await readdir(path).catch(() => [])).sort()) {
          const link = await readlink(join(path, unit)).catch(() => null);
          // Absolute links point into the (real or test) root; relative ones are next to the link.
          const text = await readText(link ? (link.startsWith('/') ? root + link : resolve(path, link)) : join(path, unit));
          units[`${name}/${unit}`] = ['enabled', text ? describeUnit(text) : link ?? ''].filter(Boolean).join(' · ');
        }
      } else if (info.isDirectory() && name.endsWith('.d')) {
        // Drop-ins (systemctl edit): override.conf can replace what a unit runs.
        for (const conf of (await readdir(path).catch(() => [])).filter((n) => n.endsWith('.conf')).sort()) {
          units[`${name}/${conf}`] = describeUnit((await readText(join(path, conf))) ?? '');
        }
      }
    }
    result[folder] = units;
  }
  return result;
}
