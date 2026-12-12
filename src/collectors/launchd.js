// launchd: how macOS starts programs by themselves. A .plist file in a LaunchAgents
// folder starts a program when you log in (or on a timer, or keeps it running); one in
// LaunchDaemons starts it at boot with root rights. `brew services start` writes one too.
// This is the main way software stays running on a Mac, wanted or not.

import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { requireMac, localPath } from '../platform.js';
import { parsePlist } from '../plist.js';
import { hideSecrets } from '../secrets.js';

// /System/Library is Apple's own and cannot be changed (System Integrity Protection).
export const LAUNCHD_FOLDERS = ['~/Library/LaunchAgents', '/Library/LaunchAgents', '/Library/LaunchDaemons'];

const quote = (arg) => (/[\s"']/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg);

const every = (seconds) =>
  seconds % 86400 === 0 ? `every ${seconds / 86400} day${seconds === 86400 ? '' : 's'}`
    : seconds % 3600 === 0 ? `every ${seconds / 3600} h`
      : seconds % 60 === 0 ? `every ${seconds / 60} min`
        : `every ${seconds} s`;

// One line per job: "/opt/homebrew/bin/ollama serve · at login · keeps running".
export function describeJob(job, daemon = false) {
  const args = Array.isArray(job.ProgramArguments) ? job.ProgramArguments.map(String) : [];
  const command = job.Program ? [String(job.Program), ...args.slice(1)] : args;
  const when = [
    job.RunAtLoad && (daemon ? 'at startup' : 'at login'),
    job.KeepAlive && 'keeps running',
    Number(job.StartInterval) > 0 && every(Number(job.StartInterval)),
    job.StartCalendarInterval && 'on a schedule',
    (job.WatchPaths || job.QueueDirectories) && 'when files change',
    job.Disabled === true && 'disabled',
  ].filter(Boolean);
  return [hideSecrets(command.map(quote).join(' ')) || '(no program)', ...when].join(' · ');
}

// Returns { "~/Library/LaunchAgents": { "homebrew.mxcl.ollama.plist": "..." }, ... }.
export async function collectLaunchd(run, { home = homedir(), root = '', mac = false } = {}) {
  if (!mac) requireMac('launchd');
  const result = {};
  for (const folder of LAUNCHD_FOLDERS) {
    const dir = localPath(folder, home, root);
    const names = await readdir(dir).catch(() => null);
    if (!names) continue;
    const jobs = {};
    for (const name of names.filter((n) => n.endsWith('.plist'))) {
      const bytes = await readFile(join(dir, name)).catch(() => null);
      if (!bytes) continue;
      try {
        jobs[name] = describeJob(parsePlist(bytes), folder.endsWith('Daemons'));
      } catch {
        jobs[name] = `unreadable file · fingerprint ${createHash('sha256').update(bytes).digest('hex').slice(0, 8)}`;
      }
    }
    result[folder] = jobs;
  }
  return result;
}
