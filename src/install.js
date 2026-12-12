// Adds or removes Systrail's hooks in Claude Code's settings.json.
// This is the one place Systrail writes outside its own folder, and only when you run
// `systrail install` or `systrail uninstall`. A backup is saved next to the file first.

import { readFile, writeFile, copyFile, mkdir, access } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { hookConfig } from './hook.js';
import { findOnPath } from './platform.js';

// Where each agent keeps its hook settings.
export const SETTINGS_PATHS = {
  claude: () => join(homedir(), '.claude', 'settings.json'),
  codex: () => join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'hooks.json'),
  gemini: () => join(homedir(), '.gemini', 'settings.json'),
  antigravity: () => join(homedir(), '.gemini', 'config', 'hooks.json'),
};

// What shows that an agent is installed (any of the paths). Gemini CLI and Antigravity
// share ~/.gemini, so each is recognised by its own file or folder: the Antigravity app
// keeps its data in ~/.gemini/antigravity, the CLI in ~/.gemini/antigravity-cli.
const DETECT = {
  claude: () => [join(homedir(), '.claude')],
  codex: () => [process.env.CODEX_HOME || join(homedir(), '.codex')],
  gemini: () => [join(homedir(), '.gemini', 'settings.json')],
  antigravity: () => [join(homedir(), '.gemini', 'antigravity'), join(homedir(), '.gemini', 'antigravity-cli')],
};
export const defaultSettingsPath = (agent = 'claude') => SETTINGS_PATHS[agent]();

// Agents that look installed: their settings folder exists.
export async function detectAgents() {
  const found = [];
  const exists = (p) => access(p).then(() => true, () => false);
  for (const [agent, paths] of Object.entries(DETECT)) {
    for (const p of paths()) {
      if (await exists(p)) {
        found.push(agent);
        break;
      }
    }
  }
  return found;
}

const isOurs = (hook) => /systrail(\.js)?"? hook (start|end|guard|files|log)\b/.test(hook?.command ?? '');

// Returns a copy of settings without any Systrail hooks, keeping everything else.
export function removeHooks(settings) {
  const result = structuredClone(settings);
  for (const [event, groups] of Object.entries(result.hooks ?? {})) {
    const kept = groups
      .map((group) => ({ ...group, hooks: (group.hooks ?? []).filter((h) => !isOurs(h)) }))
      .filter((group) => group.hooks.length > 0);
    if (kept.length) result.hooks[event] = kept;
    else delete result.hooks[event];
  }
  if (result.hooks && Object.keys(result.hooks).length === 0) delete result.hooks;
  // Antigravity keeps hook sets under their own name: ours is "systrail".
  delete result.systrail;
  return result;
}

// Returns a copy of settings with Systrail's hooks added (replacing older ones).
export function addHooks(settings, config = hookConfig('claude')) {
  const result = removeHooks(settings);
  if (config.systrail) return { ...result, systrail: config.systrail };
  result.hooks ??= {};
  for (const [event, groups] of Object.entries(config.hooks)) {
    result.hooks[event] = [...(result.hooks[event] ?? []), ...groups];
  }
  return result;
}

async function readSettings(file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return { settings: {}, existed: false };
  }
  try {
    return { settings: text.trim() ? JSON.parse(text) : {}, existed: true };
  } catch {
    throw new Error(`${file} is not valid JSON. Fix it first; nothing was changed.`);
  }
}

async function update(file, change) {
  const { settings, existed } = await readSettings(file);
  let backup = null;
  if (existed) {
    backup = `${file}.systrail-backup-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    await copyFile(file, backup);
  } else {
    await mkdir(dirname(file), { recursive: true });
  }
  await writeFile(file, JSON.stringify(change(settings), null, 2) + '\n');
  return { file, backup };
}

// On macOS and Linux the hooks name node by its full path (see hookConfig): apps started
// from the Dock or a desktop menu may not see nvm's or Homebrew's node. The PATH entry is used
// rather than the real file, so a Homebrew upgrade of node does not break the hooks.
async function nodeForHooks() {
  if (process.platform !== 'darwin' && process.platform !== 'linux') return undefined;
  return (await findOnPath('node')) ?? process.execPath;
}

export async function install(file = defaultSettingsPath(), agent = 'claude') {
  const node = await nodeForHooks();
  return update(file, (s) => addHooks(s, hookConfig(agent, { node })));
}
export const uninstall = (file = defaultSettingsPath()) => update(file, removeHooks);
