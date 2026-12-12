// PATH: the list of folders searched when you type a command. If an agent adds a folder
// here, new terminals will find (and run) programs from it.
// Windows stores it in the registry twice: HKCU (just your user) and HKLM (all users).
// macOS builds it from /etc/paths and the files in /etc/paths.d (all users), Linux from
// /etc/environment; lines added to shell startup files (~/.zshrc) are covered by shellrc.

import { readFile, readdir } from 'node:fs/promises';

const KEYS = {
  user: 'HKCU\\Environment',
  machine: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment',
};

// Parses `reg query <key> /v Path` output into a list of folders.
// We keep entries unexpanded (e.g. %USERPROFILE%\bin) so the diff shows what was written.
export function parseRegPath(stdout) {
  for (const line of stdout.split(/\r?\n/)) {
    const match = line.match(/^\s+Path\s+REG_(?:EXPAND_)?SZ\s+(.*)$/i);
    if (match) return match[1].split(';').map((p) => p.trim()).filter(Boolean);
  }
  return [];
}

const lines = (text) => text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

// Returns { "/etc/paths": [folders], "/etc/paths.d/<file>": [folders] }.
export async function collectMacPath({ root = '' } = {}) {
  const result = {};
  const main = await readFile(`${root}/etc/paths`, 'utf8').catch(() => null);
  if (main !== null) result['/etc/paths'] = lines(main);
  for (const name of (await readdir(`${root}/etc/paths.d`).catch(() => [])).sort()) {
    const text = await readFile(`${root}/etc/paths.d/${name}`, 'utf8').catch(() => null);
    if (text !== null) result[`/etc/paths.d/${name}`] = lines(text);
  }
  return result;
}

// Linux: the PATH for all users in /etc/environment (PATH="a:b:c"). Lines added to shell
// startup files and /etc/profile.d are covered by the shellrc check.
export function parseEnvironmentPath(text) {
  const line = text.split(/\r?\n/).find((l) => /^\s*PATH\s*=/.test(l));
  if (!line) return [];
  return line.replace(/^\s*PATH\s*=\s*/, '').replace(/^["']|["']$/g, '').split(':').map((p) => p.trim()).filter(Boolean);
}

export async function collectLinuxPath({ root = '' } = {}) {
  const text = await readFile(`${root}/etc/environment`, 'utf8').catch(() => null);
  return text === null ? {} : { '/etc/environment': parseEnvironmentPath(text) };
}

export async function collectPath(run, context = {}) {
  if (process.platform === 'darwin') return collectMacPath(context);
  if (process.platform === 'linux') return collectLinuxPath(context);
  if (process.platform !== 'win32') throw new Error('PATH check is not supported on this system');
  const result = {};
  for (const [scope, key] of Object.entries(KEYS)) {
    const stdout = await run('reg', ['query', key, '/v', 'Path']);
    result[scope] = stdout === null ? [] : parseRegPath(stdout);
  }
  return result;
}
