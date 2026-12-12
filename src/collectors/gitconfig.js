// Global git settings (~/.gitconfig): they apply to every repository on the computer. Some can
// make git run other programs (core.hooksPath, credential.helper, core.sshCommand) or
// send traffic elsewhere (url.*.insteadOf, http.proxy).

import { canRun } from '../platform.js';

// Parses `git config --global --list` ("key=value" per line) into { key: value }.
// A key that appears more than once keeps all its values, joined with " ; ".
export function parseGitConfig(stdout) {
  const result = {};
  for (const line of stdout.split(/\r?\n/)) {
    const at = line.indexOf('=');
    if (at <= 0) continue;
    const key = line.slice(0, at);
    const value = line.slice(at + 1);
    result[key] = key in result ? `${result[key]} ; ${value}` : value;
  }
  return result;
}

export async function collectGitConfig(run) {
  // On a Mac without developer tools, /usr/bin/git would pop up an install window.
  if (!(await canRun(run, 'git'))) return {};
  const stdout = await run('git', ['config', '--global', '--list']);
  // No git, or no global config yet: nothing set.
  return stdout === null ? {} : parseGitConfig(stdout);
}
