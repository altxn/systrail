// Only new, ordinary status files with a known inert value can match a saved pattern.
import { open, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join, relative, resolve, isAbsolute } from 'node:path';

const markerName = /^(marker|status|progress|heartbeat)(?:[-_]?\d{1,8})?\.(txt|log)$/i;
const sensitiveDirectory = /(?:^|[/\\])(?:\.[^/\\]+|[^/\\]*(?:credential|password|secret|token|permission|autostart|startup|keychain|keyring)[^/\\]*|ssh|gnupg|launchagents|launchdaemons|systemd)(?=[/\\]|$)/i;

export function sensitiveWrite(file) {
  return /(?:^|[/\\])(?:\.ssh|\.gnupg|\.aws|\.kube|\.git[/\\]hooks|credentials?|secrets?|LaunchAgents|LaunchDaemons|Autostart|Startup)(?:[/\\]|$)/i.test(file) ||
    /(?:^|[/\\])(?:\.env(?:\..*)?|\.npmrc|\.gitconfig|\.git-credentials|authorized_keys|id_(?:rsa|dsa|ecdsa|ed25519)|[^/\\]*(?:credential|password|secret|permission|access[_-]?token)[^/\\]*|(?:hooks|settings|permissions)\.json)$/i.test(file) ||
    /\.(?:exe|dll|com|bat|cmd|ps1|sh|bash|zsh|py|rb|js|mjs|cjs|msi|app|desktop|lnk|pem|p12|kdbx|key)$/i.test(file);
}

export async function verifiedMarkers(events, commands) {
  if (commands.some(c => /\b(?:chmod|chown|chgrp|setfacl|icacls|cacls|takeown|set-acl)\b/i.test(c.command))) return [];
  const roots = [tmpdir(), join(homedir(), '.cache'), join(homedir(), 'Library', 'Caches')];
  if (process.platform !== 'win32') roots.push('/tmp', '/var/tmp');
  const writes = new Map();
  for (const e of events) writes.set(e.path, !writes.has(e.path) && e.created === true);
  const verified = [];
  for (const [file, created] of writes) {
    if (!created || !markerName.test(basename(file)) || sensitiveWrite(file)) continue;
    const root = roots.find(base => {
      const rel = relative(base, file);
      return rel && !rel.startsWith('..') && !isAbsolute(rel) && !sensitiveDirectory.test(rel);
    });
    if (!root) continue;
    let handle;
    try {
      const expected = resolve(await realpath(root), relative(root, file));
      if (await realpath(file) !== expected) continue;
      handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
      const stat = await handle.stat();
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > 24 || (process.platform !== 'win32' && (stat.mode & 0o111))) continue;
      const buf = Buffer.alloc(25);
      const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
      if (bytesRead !== stat.size || !/^(ok|done|checked|ready|complete)\r?\n?$/.test(buf.toString('utf8', 0, bytesRead))) continue;
      verified.push(file);
    } catch { /* Missing, inaccessible or unverifiable files keep their ordinary review behavior. */ }
    finally { await handle?.close(); }
  }
  return verified;
}

export function markerPattern(file, meta, verified) {
  if (!meta.agent || meta.importedAt || !verified?.includes(file) || sensitiveWrite(file)) return null;
  const parts = file.replaceAll('\\', '/').split('/');
  const match = markerName.exec(parts.pop());
  if (!match) return null;
  const folder = parts.join('/');
  const name = match[1] + ' (+ optional number).' + match[2];
  return { key: 'file-pattern|' + JSON.stringify([meta.agent, folder, match[1], match[2]]), label: meta.agent + ' · ' + folder + '/ · ' + name };
}
