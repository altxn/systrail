import { exec, execFile } from 'node:child_process';
import { toCommandLine } from './commandline.js';
import { searchPath } from './platform.js';

// Runs a command and resolves with its stdout, or null if it failed or is not installed.
// Systrail only runs commands that read state; nothing here changes the system.
export function run(cmd, args = [], overrides = {}) {
  const options = { windowsHide: true, maxBuffer: 50 * 1024 * 1024, timeout: 120_000, ...overrides };
  return new Promise((resolve) => {
    const done = (err, stdout) => resolve(err && !stdout ? null : stdout);
    if (process.platform === 'win32') exec(toCommandLine(cmd, args), options, done);
    else execFile(cmd, args, { ...options, env: { ...(overrides.env ?? process.env), PATH: searchPath() } }, done);
  });
}
