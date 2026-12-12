// Homebrew: the package manager most Macs (and some Linux users) use for command line tools ("formulae") and
// apps ("casks"). A "tap" is an extra place Homebrew installs from; a new tap means
// software can now come from someone other than Homebrew itself.

import { requireUnix } from '../platform.js';

// Parses `brew list --versions` ("git 2.47.1" or "node 22.1.0 23.3.0") into { name: version }.
export function parseBrewList(stdout) {
  const result = {};
  for (const line of stdout.split(/\r?\n/)) {
    const [name, ...versions] = line.trim().split(/\s+/);
    if (name) result[name] = versions.join(' ');
  }
  return result;
}

export function parseTaps(stdout) {
  const result = {};
  for (const line of stdout.split(/\r?\n/)) if (line.trim()) result[line.trim()] = '';
  return result;
}

// Returns { formula: { name: version }, cask: {...}, tap: { name: '' } }.
export async function collectBrew(run) {
  requireUnix('Homebrew');
  const [formula, cask, tap] = await Promise.all([
    run('brew', ['list', '--versions', '--formula']),
    run('brew', ['list', '--versions', '--cask']),
    run('brew', ['tap']),
  ]);
  // No Homebrew: nothing installed with it. If an agent installs Homebrew during the
  // session, everything it brings shows up as added.
  if (formula === null && cask === null) return {};
  return {
    formula: parseBrewList(formula ?? ''),
    cask: parseBrewList(cask ?? ''),
    tap: parseTaps(tap ?? ''),
  };
}
