// Environment variables: named settings every program can read, such as JAVA_HOME or
// an API key. Like PATH they live in the registry for your user (HKCU) and the whole
// machine (HKLM). PATH itself is left out here; it has its own collector.
//
// Values that look like secrets (names with KEY, TOKEN, SECRET, PASSWORD...) are never
// stored. We keep a short fingerprint instead, so a change is still detected.

import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { requireWindows } from '../powershell.js';
import { parseRegValues } from './runkeys.js';

export const ENV_KEYS = {
  user: 'HKCU\\Environment',
  machine: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment',
};

const SECRET_NAME = /KEY|TOKEN|SECRET|PASSWORD|PASSWD|PWD|CREDENTIAL|AUTH|COOKIE|SESSION/i;

export function maskValue(name, value) {
  if (!SECRET_NAME.test(name)) return value;
  const fingerprint = createHash('sha256').update(value).digest('hex').slice(0, 8);
  return `(hidden secret, fingerprint ${fingerprint})`;
}

export function parseEnv(stdout) {
  const vars = {};
  for (const [name, value] of Object.entries(parseRegValues(stdout))) {
    if (name.toLowerCase() === 'path') continue;
    vars[name] = maskValue(name, value);
  }
  return vars;
}

// Linux: variables for every login in /etc/environment (NAME=value, no "export"), and for
// your user in ~/.config/environment.d/*.conf. PATH is left out (the PATH check has it).
export function parseEnvFile(text) {
  const vars = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m || m[1].toLowerCase() === 'path') continue;
    vars[m[1]] = maskValue(m[1], m[2].trim().replace(/^["']|["']$/g, ''));
  }
  return vars;
}

export async function collectLinuxEnv({ home = homedir(), root = '' } = {}) {
  const { readFile, readdir } = await import('node:fs/promises');
  const result = {};
  const system = await readFile(`${root}/etc/environment`, 'utf8').catch(() => null);
  if (system !== null) result['/etc/environment'] = parseEnvFile(system);
  const dir = join(home, '.config', 'environment.d');
  for (const name of (await readdir(dir).catch(() => [])).filter((n) => n.endsWith('.conf')).sort()) {
    const text = await readFile(join(dir, name), 'utf8').catch(() => null);
    if (text !== null) result[`~/.config/environment.d/${name}`] = parseEnvFile(text);
  }
  return result;
}

export async function collectEnv(run, context = {}) {
  if (process.platform === 'linux') return collectLinuxEnv(context);
  requireWindows('environment variables');
  const result = {};
  for (const [scope, key] of Object.entries(ENV_KEYS)) {
    const stdout = await run('reg', ['query', key]);
    result[scope] = stdout === null ? {} : parseEnv(stdout);
  }
  return result;
}
