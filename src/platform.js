// Which operating system a snapshot or session came from, and small helpers that differ
// between Windows, macOS and Linux.

import { access, constants } from 'node:fs/promises';
import { join, delimiter } from 'node:path';

export const isMac = (platform = process.platform) => platform === 'darwin';
export const isLinux = (platform = process.platform) => platform === 'linux';
// macOS and Linux share files like ~/.bashrc, /etc/hosts and crontab.
export const isUnix = (platform = process.platform) => isMac(platform) || isLinux(platform);

const NAMES = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' };
export const osName = (platform = process.platform) => NAMES[platform] ?? platform;

// Finds a program on PATH, like `which`. Returns its full path or null.
export async function findOnPath(name, path = searchPath()) {
  for (const dir of path.split(delimiter).filter(Boolean)) {
    const file = join(dir, name);
    if (await access(file, constants.X_OK).then(() => true, () => false)) return file;
  }
  return null;
}

// On a Mac without Apple's command line tools, /usr/bin/git and /usr/bin/python3 are
// stand-ins that pop up an "install developer tools?" window when started. A snapshot
// must never do that, so they are only used when the tools are really installed
// (`xcode-select -p` succeeds) or when a real copy (Homebrew, python.org) comes first on PATH.
let devTools;
export async function canRun(run, name) {
  if (!isMac()) return true;
  const found = await findOnPath(name);
  if (!found) return false;
  if (!found.startsWith('/usr/bin/')) return true;
  devTools ??= run('xcode-select', ['-p']).then((out) => out !== null);
  return devTools;
}

export function requireMac(name) {
  if (!isMac()) throw new Error(`${name} is macOS-only`);
}
export function requireLinux(name) {
  if (!isLinux()) throw new Error(`${name} is Linux-only`);
}
export function requireUnix(name) {
  if (!isUnix()) throw new Error(`${name} is macOS and Linux only`);
}

// Apps started from the Dock (or a Linux desktop menu) get a short PATH, so tools from
// Homebrew or /usr/sbin would not be found. These folders are added at the end.
const EXTRA_PATH = {
  darwin: ['/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'],
  linux: ['/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin', '/snap/bin', '/home/linuxbrew/.linuxbrew/bin'],
};
export function searchPath(path = process.env.PATH ?? '', platform = process.platform) {
  const extra = EXTRA_PATH[platform];
  if (!extra) return path;
  const dirs = path.split(delimiter).filter(Boolean);
  return [...dirs, ...extra.filter((d) => !dirs.includes(d))].join(delimiter);
}

// "~/.zshrc" -> "/Users/you/.zshrc". Paths are stored with "~" so receipts don't show the user name.
export const expandHome = (path, home) => (path.startsWith('~/') ? join(home, path.slice(2)) : path);

// A stored path ("~/.zshrc", "/etc/zshrc") as a real path. Tests pass a fake home and a
// fake root for system folders.
export const localPath = (path, home, root = '') => (path.startsWith('~/') ? expandHome(path, home) : root + path);
