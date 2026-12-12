// npm -g: packages installed globally with `npm install -g`. These land in one shared
// folder for your user and add commands to PATH, so an agent installing one changes
// your computer for every project, not just the one it was working in.

import { basename, dirname, isAbsolute, normalize } from 'node:path';

function packages(json) {
  const packages = {};
  for (const [name, info] of Object.entries(json.dependencies ?? {})) {
    packages[name] = info.version ?? null;
  }
  return packages;
}

export function parseNpm(stdout) {
  return packages(JSON.parse(stdout));
}

export async function npmInventory(run, { cwd, npmPrefix } = {}) {
  const options = { cwd };
  if (npmPrefix) {
    // Windows treats env names case-insensitively, even when JS spreads them into a plain object.
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toLowerCase() !== 'npm_config_prefix'));
    options.env = { ...env, npm_config_prefix: npmPrefix };
  }
  const stdout = await run('npm', ['ls', '-g', '--json', '--long', '--depth=0'], options);
  if (stdout === null) throw new Error('npm not found or failed');
  const tree = JSON.parse(stdout);
  if (tree.error || !tree.path || !isAbsolute(tree.path)) throw new Error('npm could not verify its global package directory');
  // npm ls describes the parent of global node_modules: <prefix> on Windows, <prefix>/lib on Unix.
  const root = normalize(tree.path);
  if (process.platform !== 'win32' && basename(root) !== 'lib') throw new Error('Unrecognized global npm layout');
  const prefix = process.platform === 'win32' ? root : dirname(root);
  if (npmPrefix && prefix !== npmPrefix) throw new Error('npm returned a different global prefix');
  return { data: packages(tree), prefix };
}

export async function collectNpm(run) {
  const stdout = await run('npm', ['ls', '-g', '--json', '--depth=0']);
  if (stdout === null) throw new Error('npm not found or failed');
  return parseNpm(stdout);
}
