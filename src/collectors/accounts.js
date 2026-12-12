// User accounts and groups (Linux): /etc/passwd and /etc/group. Install scripts often
// add a service account (Ollama adds "ollama"). Adding your user to a group such as
// sudo, wheel or docker gives it admin rights, so group members are tracked too.

import { readFile } from 'node:fs/promises';
import { requireLinux } from '../platform.js';

// "ollama:x:999:988::/usr/share/ollama:/bin/false" -> { ollama: "uid 999 · /usr/share/ollama · /bin/false" }
export function parsePasswd(text) {
  const result = {};
  for (const line of text.split(/\r?\n/)) {
    const [name, , uid, , , home, shell] = line.split(':');
    if (name && uid !== undefined && !name.startsWith('#')) result[name] = `uid ${uid} · ${home || '-'} · ${shell || '-'}`;
  }
  return result;
}

// "docker:x:998:alice,bob" -> { docker: "alice, bob" }
export function parseGroup(text) {
  const result = {};
  for (const line of text.split(/\r?\n/)) {
    const [name, , gid, members] = line.split(':');
    if (name && gid !== undefined && !name.startsWith('#')) result[name] = (members ?? '').split(',').filter(Boolean).join(', ');
  }
  return result;
}

export async function collectAccounts(run, { root = '', linux = false } = {}) {
  if (!linux) requireLinux('user accounts');
  const [passwd, group] = await Promise.all([readFile(`${root}/etc/passwd`, 'utf8'), readFile(`${root}/etc/group`, 'utf8').catch(() => '')]);
  return { users: parsePasswd(passwd), groups: parseGroup(group) };
}
