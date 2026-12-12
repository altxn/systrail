// Shell startup files: scripts your terminal runs every time it opens (~/.zshrc and
// friends). Installers add lines here to put themselves on PATH, and a line added here
// runs again and again, so it is also a quiet way to make something start. Lines that
// look like they hold a secret (API keys, tokens) are hidden before they are stored.

import { readFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { requireUnix, isLinux, localPath } from '../platform.js';
import { hideSecrets } from '../secrets.js';

const USER_FILES = [
  '~/.zshrc', '~/.zprofile', '~/.zshenv', '~/.zlogin',
  '~/.bashrc', '~/.bash_profile', '~/.bash_login', '~/.profile',
  '~/.config/fish/config.fish',
];
export const SHELL_FILES = [...USER_FILES, '/etc/zshrc', '/etc/zprofile', '/etc/zshenv', '/etc/profile', '/etc/bashrc'];
// Linux: Debian/Ubuntu keep the system files in other places, plus a folder of snippets.
export const LINUX_SHELL_FILES = [...USER_FILES, '/etc/profile', '/etc/bash.bashrc', '/etc/bashrc', '/etc/zsh/zshrc', '/etc/zsh/zprofile', '/etc/zsh/zshenv'];
const LINUX_SNIPPETS = '/etc/profile.d';

// { "export PATH=...": "" } for every line that is not empty or a comment.
export function parseShellFile(text) {
  const result = {};
  for (const line of text.split(/\r?\n/)) {
    const entry = line.trim();
    if (entry && !entry.startsWith('#')) result[hideSecrets(entry).slice(0, 400)] = '';
  }
  return result;
}

// Returns { "~/.zshrc": { line: "" } } for each file that exists.
export async function collectShellRc(run, { home = homedir(), root = '', mac = false, linux = false } = {}) {
  if (!mac && !linux) requireUnix('shell startup files');
  const onLinux = linux || (!mac && isLinux());
  const files = onLinux ? [...LINUX_SHELL_FILES] : SHELL_FILES;
  if (onLinux) {
    for (const name of (await readdir(root + LINUX_SNIPPETS).catch(() => [])).sort()) files.push(`${LINUX_SNIPPETS}/${name}`);
  }
  const result = {};
  for (const file of files) {
    const text = await readFile(localPath(file, home, root), 'utf8').catch(() => null);
    if (text !== null) result[file] = parseShellFile(text);
  }
  return result;
}
