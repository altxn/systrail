// Chocolatey (choco): an older, popular Windows package manager. Like winget it installs
// programs for the whole computer, usually from an Administrator terminal.

import { requireWindows } from '../powershell.js';

// Parses `choco list -r` (Chocolatey v2), one "name|version" per line.
export function parseChoco(stdout) {
  const packages = {};
  for (const line of stdout.split(/\r?\n/)) {
    const [name, version] = line.trim().split('|');
    if (name && version) packages[name] = version;
  }
  return packages;
}

export async function collectChoco(run) {
  requireWindows('choco');
  const stdout = await run('choco', ['list', '-r']);
  // Not installed counts as "no packages": if choco itself gets installed during the
  // session, everything it brings shows up as added.
  if (stdout === null) return {};
  return parseChoco(stdout);
}
