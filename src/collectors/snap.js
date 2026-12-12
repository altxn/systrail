// Snap and Flatpak: app stores that install apps alongside the system packages.

import { requireLinux } from '../platform.js';

// `snap list`: "Name  Version  Rev  Tracking  Publisher  Notes" (first line is the header).
export function parseSnapList(stdout) {
  const result = {};
  for (const line of stdout.split(/\r?\n/).slice(1)) {
    const [name, version] = line.trim().split(/\s+/);
    if (name) result[name] = version ?? '';
  }
  return result;
}

// `flatpak list --app --columns=application,version`: tab separated, no header.
export function parseFlatpakList(stdout) {
  const result = {};
  for (const line of stdout.split(/\r?\n/)) {
    const [id, version] = line.split('\t').map((s) => s.trim());
    if (id && id !== 'Application ID') result[id] = version ?? '';
  }
  return result;
}

// Returns { snap: {...}, flatpak: {...} } for the tools that are installed.
export async function collectSnap(run) {
  requireLinux('Snap and Flatpak');
  const [snap, flatpak] = await Promise.all([
    run('snap', ['list']),
    run('flatpak', ['list', '--app', '--columns=application,version']),
  ]);
  const result = {};
  if (snap !== null) result.snap = parseSnapList(snap);
  if (flatpak !== null) result.flatpak = parseFlatpakList(flatpak);
  return result;
}
