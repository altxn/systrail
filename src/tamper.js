// Signs that Systrail itself was tampered with during a session. The agent runs as the
// same user account as you, so it CAN change Systrail's files and settings; this cannot
// prevent that, only make it visible. It catches accidents and clumsy attempts, not a
// determined attacker. See SECURITY.md.

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SETTINGS_PATHS } from './install.js';

export const hashText = (text) => createHash('sha256').update(text).digest('hex');

import { PROTECTED, changesProtected } from './protected.js';

export { PROTECTED };

// Hook files inside the plugin (see scripts/plugin.mjs).
const PLUGIN_HOOK_FILES = ['hooks/hooks.json', 'hooks/codex-hooks.json'];

const AGENT_KEYS = { 'Claude Code': 'claude', Codex: 'codex', 'Gemini CLI': 'gemini', Antigravity: 'antigravity', 'Antigravity CLI': 'antigravity' };

// True when the settings file still has our "hook end" command. The file is JSON, so the
// quotes around the program path are escaped (\") in the raw text: look at the parsed
// command strings, and fall back to the raw text if the file is not valid JSON.
export function hasEndHook(text) {
  const END = /systrail(\.js)?"? hook end\b/;
  const strings = [];
  const walk = (v) => {
    if (typeof v === 'string') strings.push(v);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  try {
    walk(JSON.parse(text));
  } catch {
    return END.test(text.replace(/\\"/g, '"'));
  }
  return strings.some((s) => END.test(s));
}

// Returns a list of plain-language warnings (empty when nothing looks wrong).
export async function tamperWarnings({ meta = {}, beforeText = '', commands = [], files = [] }) {
  const warnings = [];
  if (meta.beforeHash && hashText(beforeText) !== meta.beforeHash) {
    warnings.push('The "before" snapshot was changed during the session, so this receipt may hide changes.');
  }
  const touched = [
    ...commands.filter((c) => changesProtected(c.command)).map((c) => `command \`${c.command}\``),
    ...files.filter((f) => PROTECTED.test(f)).map((f) => `file ${f}`),
  ];
  if (touched.length) {
    warnings.push(`The agent touched Systrail's own records or its hook settings: ${touched.slice(0, 3).join('; ')}${touched.length > 3 ? ` and ${touched.length - 3} more` : ''}.`);
  }
  const key = AGENT_KEYS[meta.agent];
  if (key && meta.hookMode && meta.plugin) {
    // Installed as a plugin: the hooks live in the plugin's own hook files.
    const texts = await Promise.all(PLUGIN_HOOK_FILES.map((f) => readFile(join(meta.plugin, f), 'utf8').catch(() => '')));
    if (!texts.some(hasEndHook)) {
      warnings.push(`Systrail's plugin hooks are gone (${meta.plugin}), so later sessions will get no receipt. Install the Systrail plugin again if you did not remove it.`);
    }
  } else if (key && meta.hookMode) {
    const text = await readFile(SETTINGS_PATHS[key](), 'utf8').catch(() => '');
    if (!hasEndHook(text)) {
      warnings.push(`Systrail's hooks are no longer in the ${meta.agent} settings, so later sessions will get no receipt. Run "systrail install" again if you did not remove them.`);
    }
  }
  return warnings;
}
