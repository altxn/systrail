// Git hooks and risky git settings of the project the agent works in. They live in .git,
// which `git diff` never shows and which is not part of the repository, yet a hook runs
// code on every commit, checkout or push. Settings like core.hooksPath, core.fsmonitor or
// a filter make git run other programs too.

import { readFile, readdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, dirname, resolve, isAbsolute } from 'node:path';

// Local settings that make git run a program, or send data somewhere else.
const RISKY = /^(core\.(hookspath|fsmonitor|sshcommand|editor|pager|askpass)|alias\..+|filter\..+\.(clean|smudge|process)|diff\..+\.(textconv|command)|diff\.external|merge\..+\.driver|credential\..*|url\..+\.(insteadof|pushinsteadof)|include\.path|includeif\..+\.path|sequence\.editor|gpg\.program)$/i;

// Finds the .git folder for a project folder (walks up; follows "gitdir:" in worktrees).
export async function findGitDir(start) {
  let dir = resolve(start);
  for (;;) {
    const candidate = join(dir, '.git');
    const info = await stat(candidate).catch(() => null);
    if (info?.isDirectory()) return candidate;
    if (info?.isFile()) {
      const m = (await readFile(candidate, 'utf8')).match(/^gitdir:\s*(.+)$/m);
      if (m) return isAbsolute(m[1].trim()) ? m[1].trim() : resolve(dir, m[1].trim());
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

// Parses .git/config into { "section.sub.key": value } (lower-case section and key names).
export function parseGitIni(text) {
  const out = {};
  let section = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const head = line.match(/^\[\s*([^\s\]"]+)(?:\s+"(.*)")?\s*\]$/);
    if (head) { section = head[2] !== undefined ? `${head[1].toLowerCase()}.${head[2]}` : head[1].toLowerCase(); continue; }
    const kv = line.match(/^([A-Za-z0-9-]+)\s*(?:=\s*(.*))?$/);
    if (!kv || !section) continue;
    const key = `${section}.${kv[1].toLowerCase()}`;
    const value = (kv[2] ?? 'true').replace(/^"(.*)"$/, '$1');
    out[key] = key in out ? `${out[key]} ; ${value}` : value;
  }
  return out;
}

const hash = (buf) => `sha256 ${createHash('sha256').update(buf).digest('hex').slice(0, 12)}`;

// Returns { "<git dir>/hooks": { name: hash }, "<git dir>/config": { key: value } }.
export async function collectGitHooks(run, { cwd } = {}) {
  if (!cwd) throw new Error('no project folder');
  const gitDir = await findGitDir(cwd);
  if (!gitDir) return {}; // not a git repository: nothing to check
  const hooksDir = join(gitDir, 'hooks');
  const hooks = {};
  for (const name of await readdir(hooksDir).catch(() => [])) {
    if (name.endsWith('.sample')) continue;
    const file = join(hooksDir, name);
    if ((await stat(file).catch(() => null))?.isFile()) hooks[name] = hash(await readFile(file));
  }
  const config = {};
  const ini = parseGitIni(await readFile(join(gitDir, 'config'), 'utf8').catch(() => ''));
  for (const [key, value] of Object.entries(ini)) if (RISKY.test(key)) config[key] = value;
  return { [hooksDir]: hooks, [join(gitDir, 'config')]: config };
}
