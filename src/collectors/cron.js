// cron: the classic Unix timer (macOS and Linux). Each line in your crontab runs a command on a schedule,
// for example "0 2 * * * ~/backup.sh" every night at 02:00, without you being there.

import { readFile, readdir } from 'node:fs/promises';
import { requireUnix, isLinux } from '../platform.js';
import { hideSecrets } from '../secrets.js';

// Returns { "0 2 * * * ~/backup.sh": "" } for every line that is not empty or a comment.
export function parseCrontab(stdout) {
  const result = {};
  for (const line of stdout.split(/\r?\n/)) {
    const entry = line.trim();
    if (entry && !entry.startsWith('#')) result[hideSecrets(entry)] = '';
  }
  return result;
}

// Linux also has system-wide cron: /etc/crontab, files in /etc/cron.d (one job per line)
// and scripts in /etc/cron.hourly, daily, weekly and monthly. Their keys name the file,
// so "0 3 * * * root /x" in /etc/cron.d/foo becomes "/etc/cron.d/foo: 0 3 * * * root /x".
export async function systemCron(root = '') {
  const result = {};
  const lines = async (file) => {
    const text = await readFile(root + file, 'utf8').catch(() => null);
    if (text === null) return;
    for (const key of Object.keys(parseCrontab(text))) {
      // Variable lines (SHELL=, PATH=, MAILTO=) are settings, not jobs.
      if (!/^[A-Z_]+=/.test(key)) result[`${file}: ${key}`] = '';
    }
  };
  await lines('/etc/crontab');
  for (const name of (await readdir(`${root}/etc/cron.d`).catch(() => [])).sort()) {
    if (!name.startsWith('.')) await lines(`/etc/cron.d/${name}`);
  }
  for (const period of ['hourly', 'daily', 'weekly', 'monthly']) {
    for (const name of (await readdir(`${root}/etc/cron.${period}`).catch(() => [])).sort()) {
      if (!name.startsWith('.') && name !== 'placeholder') result[`/etc/cron.${period}/${name}`] = '';
    }
  }
  return result;
}

export async function collectCron(run, { root = '' } = {}) {
  requireUnix('cron');
  // "no crontab for you" is an error exit, which run() turns into null: no jobs.
  const stdout = await run('crontab', ['-l']);
  const user = stdout === null ? {} : parseCrontab(stdout);
  return isLinux() ? { ...user, ...(await systemCron(root)) } : user;
}
