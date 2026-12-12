// Compares two snapshots and lists what was added, removed or changed.

import { isStartupFolder } from './collectors/runkeys.js';

// { name: version } before/after -> added, removed, changed (version differs).
export function diffMaps(before = {}, after = {}) {
  const added = [];
  const removed = [];
  const changed = [];
  for (const [name, version] of Object.entries(after)) {
    if (!(name in before)) added.push({ name, version });
    else if (before[name] !== version) changed.push({ name, from: before[name], to: version });
  }
  for (const [name, version] of Object.entries(before)) {
    if (!(name in after)) removed.push({ name, version });
  }
  return { added, removed, changed };
}

// [entries] before/after -> added, removed. Case-insensitive, since Windows paths are.
export function diffLists(before = [], after = []) {
  const key = (s) => s.toLowerCase().replace(/\\+$/, '');
  const beforeKeys = new Set(before.map(key));
  const afterKeys = new Set(after.map(key));
  return {
    added: after.filter((e) => !beforeKeys.has(key(e))),
    removed: before.filter((e) => !afterKeys.has(key(e))),
  };
}

// For data shaped { group: something } (pip per Python, PATH per scope), diff each group.
function diffGroups(before = {}, after = {}, diffOne, keep = () => true) {
  const out = {};
  for (const group of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!keep(group)) continue;
    out[group] = diffOne(before[group], after[group]);
  }
  return out;
}

// Windows itself switches these services between Manual and Automatic now and then (seen
// in real sessions with no related command). Only that flip is ignored: a change to
// Disabled, a new service or a removed one is always shown.
const WINDOWS_MANAGED = new Set(['BITS', 'PcaSvc', 'DoSvc', 'UsoSvc', 'wuauserv', 'WaaSMedicSvc', 'sppsvc', 'TrustedInstaller', 'MapsBroker', 'edgeupdate', 'gupdate']);
const startType = (value) => String(value).split(' (')[0];
const FLIP = new Set(['Manual', 'Automatic']);
export function dropWindowsFlips(changes) {
  return { ...changes, changed: changes.changed.filter((c) => !(WINDOWS_MANAGED.has(c.name) && FLIP.has(startType(c.from)) && FLIP.has(startType(c.to)))) };
}

// Windows makes a copy of some services for each sign-in, named after a template plus a
// sign-in id (CDPUserSvc_97e9a, OneSyncSvc_97e9a, ...). After signing out and in again, or a
// restart, the old copies are gone and new ones exist with another id. That is the same
// service, not a change: a removed copy and an added copy with the same template cancel out.
const PER_USER = /^(.+)_([0-9a-f]{4,8})$/;
const sansId = (value) => String(value).replace(/_[0-9a-f]{4,8}\)$/, ')');
export function pairPerUserServices(changes) {
  const removed = new Map();
  for (const r of changes.removed) {
    const m = PER_USER.exec(r.name);
    if (m) removed.set(m[1], [...(removed.get(m[1]) ?? []), r]);
  }
  const gone = new Set();
  const changed = [...changes.changed];
  const added = changes.added.filter((a) => {
    const m = PER_USER.exec(a.name);
    const match = m && removed.get(m[1])?.find((r) => !gone.has(r));
    if (!match) return true;
    gone.add(match);
    if (startType(match.version) !== startType(a.version)) changed.push({ name: a.name, from: sansId(match.version), to: sansId(a.version) });
    return false;
  });
  return { added, removed: changes.removed.filter((r) => !gone.has(r)), changed };
}

// Scheduled tasks Windows manages by itself:
// - \SoftLanding\<user>\...: Windows tips and notifications, made and removed all the time.
//   Only those that run no program (a built-in Windows handler) are skipped, so a program
//   hidden in that folder still shows.
// - Defender's own tasks point to its current version folder (...\Platform\4.18.x\...), which
//   changes when Defender updates itself. Only that version change is skipped.
const SOFT_LANDING = /^\\SoftLanding\\/i;
const DEFENDER_TASK = /^\\Microsoft\\Windows\\Windows Defender\\/i;
const sansPlatform = (run) => String(run).replace(/\\Platform\\[0-9.\-]+\\/gi, '\\Platform\\*\\');
export function dropWindowsTasks(changes) {
  const quiet = (t) => SOFT_LANDING.test(t.name) && !String(t.version ?? '').trim();
  return {
    added: changes.added.filter((t) => !quiet(t)),
    removed: changes.removed.filter((t) => !quiet(t)),
    changed: changes.changed.filter((c) => !(DEFENDER_TASK.test(c.name) && sansPlatform(c.from) === sansPlatform(c.to))),
  };
}

const DIFFERS = {
  npm: diffMaps,
  winget: diffMaps,
  choco: diffMaps,
  scoop: diffMaps,
  uninstall: (b, a) => diffGroups(b, a, diffMaps),
  env: (b, a) => diffGroups(b, a, diffMaps),
  pip: (b, a) => diffGroups(b, a, diffMaps),
  path: (b, a) => diffGroups(b, a, diffLists),
  services: diffMaps,
  tasks: diffMaps,
  ports: diffMaps,
  // A Startup folder missing on one side (older snapshot, or the check failed) is skipped,
  // so its existing entries don't all show up as added or removed.
  runkeys: (b = {}, a = {}) => diffGroups(b, a, diffMaps, (g) => !isStartupFolder(g) || (g in b && g in a)),
  defender: diffMaps,
  profile: diffMaps,
  hosts: diffMaps,
  firewall: diffMaps,
  gitconfig: diffMaps,
  githooks: (b, a) => diffGroups(b, a, diffMaps),
  agentconfig: (b, a) => diffGroups(b, a, diffMaps),
  brew: (b, a) => diffGroups(b, a, diffMaps),
  apps: (b, a) => diffGroups(b, a, diffMaps),
  launchd: (b, a) => diffGroups(b, a, diffMaps),
  cron: diffMaps,
  shellrc: (b, a) => diffGroups(b, a, diffMaps),
  apt: (b, a) => diffGroups(b, a, diffMaps),
  snap: (b, a) => diffGroups(b, a, diffMaps),
  systemd: (b, a) => diffGroups(b, a, diffMaps),
  autostart: (b, a) => diffGroups(b, a, diffMaps),
  accounts: (b, a) => diffGroups(b, a, diffMaps),
  pytools: (b, a) => diffGroups(b, a, diffMaps),
};

// Counts every entry in added/removed/changed arrays, however deeply nested.
function countChanges(value) {
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === 'object') {
    return Object.values(value).reduce((sum, v) => sum + countChanges(v), 0);
  }
  return 0;
}

// The dashboard counts actionable changes. Receipts also explain the observations that
// Windows noise rules removed from that count. Older diffs already contain their raw rows.
export function receiptDiff(diff) {
  if (!diff.receiptCollectors) return diff;
  const { receiptCollectors, ...rest } = diff;
  const collectors = { ...diff.collectors, ...receiptCollectors };
  return { ...rest, collectors, totalChanges: countChanges(collectors) };
}

export function diffSnapshots(before, after) {
  const result = {
    schema: 1,
    before: before.createdAt,
    after: after.createdAt,
    totalChanges: 0,
    collectors: {},
  };
  // Which system the snapshots came from: undo steps and texts differ (PowerShell vs Terminal).
  const platform = after.platform?.os ?? before.platform?.os;
  if (platform) result.platform = platform;
  for (const [name, differ] of Object.entries(DIFFERS)) {
    const b = before.collectors?.[name];
    const a = after.collectors?.[name];
    if (!b && !a) continue;
    // If either side failed or is missing, we can't tell what changed; say so instead of guessing.
    if (!b?.ok || !a?.ok) {
      result.collectors[name] = { skipped: true, reason: (b && !b.ok ? b.error : a && !a.ok ? a.error : 'missing in one snapshot') };
      continue;
    }
    if (name === 'npm' && b.prefix !== a.prefix) {
      result.collectors.npm = { skipped: true, reason: 'The two npm snapshots have different or missing global prefixes.' };
      continue;
    }
    if (name === 'npm' && b.prefix) result.npmPrefix = b.prefix;
    const observed = differ(b.data, a.data);
    let changes = observed;
    if (name === 'services') changes = dropWindowsFlips(pairPerUserServices(observed));
    if (name === 'tasks') changes = dropWindowsTasks(observed);
    if (changes !== observed && countChanges(changes) !== countChanges(observed)) {
      result.receiptCollectors ??= {};
      result.receiptCollectors[name] = observed;
    }
    result.collectors[name] = changes;
    result.totalChanges += countChanges(changes);
  }
  return result;
}
