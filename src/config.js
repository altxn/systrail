// User settings in ~/.systrail/config.json. Only one so far:
//   autoOpen (default true) - open the receipt in the browser when something changed.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { systrailHome } from './session.js';

const DEFAULTS = { autoOpen: true, autoOpenMode: 'review-only' };
export const openModes = ['never', 'review-only', 'always'];
const file = () => join(systrailHome(), 'config.json');

export async function readConfig() {
  try {
    const saved = JSON.parse(await readFile(file(), 'utf8'));
    const mode = openModes.includes(saved.autoOpenMode) ? saved.autoOpenMode :
      saved.autoOpen === false ? 'never' : saved.autoOpen === true ? 'always' : 'review-only';
    return { ...saved, autoOpenMode: mode, autoOpen: mode !== 'never' };
  } catch {
    return { ...DEFAULTS };
  }
}

export async function setConfig(key, value) {
  const config = { ...(await readConfig()), [key]: value };
  if (key === 'autoOpen') config.autoOpenMode = value ? 'always' : 'never';
  if (key === 'autoOpenMode') config.autoOpen = value !== 'never';
  await mkdir(systrailHome(), { recursive: true });
  await writeFile(file(), JSON.stringify(config, null, 2) + '\n');
  return config;
}
