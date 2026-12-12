// Apps in the Applications folders: what you see in Finder and Launchpad. Apps dragged
// in, installed by a .pkg installer or by `brew install --cask` all land here.

import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { requireMac, localPath } from '../platform.js';
import { parsePlist } from '../plist.js';

export const APP_FOLDERS = ['/Applications', '~/Applications'];

async function appVersion(app) {
  try {
    const info = parsePlist(await readFile(join(app, 'Contents', 'Info.plist')));
    return String(info.CFBundleShortVersionString ?? info.CFBundleVersion ?? '');
  } catch {
    return '';
  }
}

// Returns { "/Applications": { "Ollama.app": "0.5.1" }, "~/Applications": {...} }.
export async function collectApps(run, { home = homedir(), root = '', mac = false } = {}) {
  if (!mac) requireMac('Applications');
  const result = {};
  for (const folder of APP_FOLDERS) {
    const dir = localPath(folder, home, root);
    const names = await readdir(dir).catch(() => null);
    if (!names) continue;
    const apps = names.filter((n) => n.endsWith('.app'));
    result[folder] = Object.fromEntries(await Promise.all(apps.map(async (n) => [n, await appVersion(join(dir, n))])));
  }
  return result;
}
