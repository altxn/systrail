// A "session" is one before/after pair, stored in ~/.systrail/sessions/<id>/:
//   meta.json  - who/where/when
//   before.json, after.json - snapshots
//   diff.json, receipt.html - the result
// This folder is Systrail's own data; it is the only place Systrail writes.

import { mkdir, readFile, writeFile, access, stat, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { takeSnapshot } from './snapshot.js';
import { diffSnapshots } from './diff.js';
import { renderReceipt } from './receipt.js';
import { readFileEvents } from './files.js';
import { verifiedMarkers } from './file-markers.js';
import { readCommands } from './activity.js';
import { renderMarkdown } from './markdown.js';
import { checkPrograms } from './programs.js';
import { run as defaultRun } from './run.js';
import { hashText, tamperWarnings } from './tamper.js';

export function systrailHome() {
  return process.env.SYSTRAIL_HOME || join(homedir(), '.systrail');
}

export function sessionDir(id) {
  // Keep ids safe as folder names.
  return join(systrailHome(), 'sessions', String(id).replace(/[^\w-]/g, '_'));
}

export function newSessionId() {
  return new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID();
}

const exists = (file) => access(file).then(() => true, () => false);
const writeJson = (file, data) => writeFile(file, JSON.stringify(data, null, 2) + '\n');
const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));

// Takes the "before" snapshot. If one already exists (e.g. a resumed session), keeps it.
export async function startSession(id, meta = {}, options = {}) {
  const dir = sessionDir(id);
  const before = join(dir, 'before.json');
  if (await exists(before)) return { dir, created: false };
  await mkdir(dir, { recursive: true });
  const snapshot = JSON.stringify(await takeSnapshot({ cwd: meta.cwd, ...options }), null, 2) + '\n';
  // The hash lets the receipt notice if before.json is edited during the session.
  await writeJson(join(dir, 'meta.json'), { id, startedAt: new Date().toISOString(), ...meta, beforeHash: hashText(snapshot) });
  await writeFile(before, snapshot);
  return { dir, created: true };
}

// Takes the "after" snapshot, diffs, and writes diff.json + receipt.html.
export async function finishSession(id, options = {}) {
  const dir = sessionDir(id);
  const beforeText = await readFile(join(dir, 'before.json'), 'utf8').catch(() => {
    throw new Error(`No before snapshot for session ${id} in ${dir}`);
  });
  const before = JSON.parse(beforeText);
  const meta = await readJson(join(dir, 'meta.json')).catch(() => ({ id }));
  // A session can be finished more than once (after each agent turn, then at the end).
  const previousTotal = await readJson(join(dir, 'diff.json')).then((d) => d.totalChanges, () => 0);
  const agent = await readJson(join(dir, 'wrapped-agent.json')).catch(() => null);
  if (agent) Object.assign(meta, { agent: agent.agent, agentVersion: agent.agentVersion, model: agent.model, hookMode: true, plugin: agent.plugin });
  const after = await takeSnapshot({ cwd: meta.cwd, ...options, npmPrefix: before.collectors?.npm?.prefix });
  const diff = diffSnapshots(before, after);
  // Files written outside the project (only recorded in hook mode).
  const events = await readFileEvents(dir);
  const written = [...new Set(events.map(e => e.path))];
  if (written.length) {
    diff.collectors.files = { written };
    diff.totalChanges += written.length;
  }
  // Shell commands the agent ran (hook mode), for the timeline and likely causes.
  diff.commands = await readCommands(dir);
  const markers = await verifiedMarkers(events, diff.commands);
  if (markers.length) diff.verifiedMarkers = markers;
  // Program file and signature for new autostart entries, tasks and services.
  const programs = await checkPrograms(diff, options.run ?? defaultRun);
  if (Object.keys(programs).length) diff.programs = programs;
  // Signs that Systrail's own records or hooks were touched during the session.
  const warnings = await tamperWarnings({ meta, beforeText, commands: diff.commands, files: written });
  if (warnings.length) diff.warnings = warnings;
  const modes = diff.commands.map((c) => c.permissionMode).filter(Boolean);
  if (modes.length) meta.permissionMode = modes[modes.length - 1];
  if (after.platform?.os === 'win32') meta.os = after.platform.release;
  if (after.platform?.os === 'darwin' || after.platform?.os === 'linux') meta.os = after.platform.version ?? after.platform.release;
  if (after.platform?.os) meta.platform = after.platform.os;
  meta.endedAt = after.createdAt;
  const receipt = join(dir, 'receipt.html');
  await writeJson(join(dir, 'after.json'), after);
  await writeJson(join(dir, 'diff.json'), diff);
  await writeJson(join(dir, 'meta.json'), meta);
  await writeFile(receipt, renderReceipt(diff, meta));
  await writeFile(join(dir, 'receipt.md'), renderMarkdown(diff, meta));
  // Keep the dashboard (~/.systrail/index.html) up to date. Never fail the receipt over it.
  await import('./dashboard.js').then((m) => m.writeDashboard()).catch(() => {});
  return { dir, receipt, diff, meta, previousTotal };
}

// Only one "after" snapshot per session at a time. A lock older than 10 minutes is
// treated as left over from a crash. Returns a release function, or null if locked.
export async function lockSession(id) {
  const file = join(sessionDir(id), 'finish.lock');
  try {
    const { mtimeMs } = await stat(file);
    if (Date.now() - mtimeMs < 10 * 60 * 1000) return null;
  } catch {
    // No lock yet.
  }
  await mkdir(sessionDir(id), { recursive: true });
  await writeFile(file, String(process.pid));
  return () => rm(file, { force: true });
}
