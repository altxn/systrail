#!/usr/bin/env node
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { takeSnapshot, COLLECTORS } from '../src/snapshot.js';
import { diffSnapshots } from '../src/diff.js';
import { renderReceipt } from '../src/receipt.js';
import { startSession, finishSession, newSessionId, sessionDir, lockSession, systrailHome } from '../src/session.js';
import { readStdinJson, hookStart, hookEnd, hookConfig, sessionId, AGENTS, normalizeInput, toolArgs } from '../src/hook.js';
import { toCommandLine } from '../src/commandline.js';
import { guardDecision } from '../src/guard.js';
import { install, uninstall, defaultSettingsPath, detectAgents } from '../src/install.js';
import { openFile } from '../src/open.js';
import { logActivity } from '../src/activity.js';
import { renderMarkdown } from '../src/markdown.js';
import { writeDashboard } from '../src/dashboard.js';
import { exportSessions, importSessions } from '../src/transfer.js';
import { openModes, readConfig, setConfig } from '../src/config.js';
import { maybeOpenSession } from '../src/session-review.js';
import { run } from '../src/run.js';
import { hideSecrets } from '../src/secrets.js';

// Entries in collector data: keys of a map, items of a list, or the sum over groups.
function countEntries(data) {
  if (Array.isArray(data)) return data.length;
  if (!data || typeof data !== 'object') return 0;
  const values = Object.values(data);
  return values.length && values.every((v) => v && typeof v === 'object') ? values.reduce((n, v) => n + countEntries(v), 0) : values.length;
}

// File picker for "systrail import" without a file. Starts in Downloads.
async function pickFile() {
  if (process.platform === 'darwin') {
    const stdout = await run('osascript', ['-e', 'POSIX path of (choose file with prompt "Choose a Systrail export" of type {"public.json"} default location (path to downloads folder))']);
    return stdout?.trim() || null;
  }
  if (process.platform !== 'win32') return null;
  const script =
    'Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.OpenFileDialog; ' +
    "$d.Title = 'Choose a Systrail export'; $d.Filter = 'Systrail export (*.json)|*.json|All files (*.*)|*.*'; " +
    "$d.InitialDirectory = Join-Path $env:USERPROFILE 'Downloads'; " +
    // An invisible top-most owner window keeps the picker in front of the terminal.
    "$f = New-Object System.Windows.Forms.Form; $f.TopMost = $true; if ($d.ShowDialog($f) -eq 'OK') { $d.FileName }";
  const stdout = await run('powershell', ['-NoProfile', '-STA', '-Command', script]);
  return stdout?.trim() || null;
}

const HELP = `systrail - receipt of what changed on this computer

Usage:
  systrail run [--only ...] -- <command...>
      Snapshot, run the command (e.g. claude), snapshot again, write a receipt.
  systrail snapshot [-o file] [--only npm,pip,winget,...]
      Record packages, apps, PATH, autostart, scheduled jobs, ports and more.
  systrail diff <before.json> <after.json> [-o file]
      Compare two snapshots. Prints JSON unless -o is given.
  systrail receipt <diff.json> [-o receipt.html]
      Turn a diff into an HTML receipt.
  systrail receipt <session folder>
      Rebuild and open a session's receipt (e.g. after updating Systrail).
  systrail dashboard
      Open the list of all sessions, with search (~/.systrail/index.html).
  systrail export [-o file]
      Save all sessions to one JSON file (prints to the terminal without -o).
  systrail import [file]
      Add the sessions from an exported file to the dashboard. Without a file, a
      window opens to pick one.
  systrail install [--agent claude|codex|gemini|antigravity] [--settings file]
      Add Systrail's hooks to Claude Code, Codex, Antigravity and Gemini CLI (each one
      found on this computer, or just --agent). Backs up each settings file first.
  systrail uninstall [--agent ...] [--settings file]
      Remove Systrail's hooks again.
  systrail hook config [--agent ...] [-o file]
      Print the hook settings instead of installing them.

  systrail auto-open never|review-only|always
      Default: review-only. High-impact findings or integrity warnings open a receipt once.
      Other sessions stay in the dashboard. The aliases off and on mean never and always.

Receipts are saved in ~/.systrail/sessions/. The checks read local settings.
Systrail has no telemetry or update service. You choose whether to run undo steps.`;

const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));

async function output(text, file) {
  if (file) {
    await writeFile(file, text);
    console.error(`Wrote ${file}`);
  } else {
    process.stdout.write(text);
  }
}
const asJson = (data) => JSON.stringify(data, null, 2) + '\n';

function parseOnly(value) {
  // PowerShell turns "a,b,c" into separate words, so accept commas and spaces.
  const only = value?.split(/[\s,]+/).filter(Boolean);
  const unknown = only?.filter((n) => !(n in COLLECTORS)) ?? [];
  if (unknown.length) throw new Error(`Unknown collector: ${unknown.join(', ')}`);
  return only;
}

// Runs the wrapped command with the terminal attached and resolves with its exit code.
function runInteractive(cmd, args, env) {
  return new Promise((resolve) => {
    const child =
      process.platform === 'win32'
        ? spawn(toCommandLine(cmd, args), { stdio: 'inherit', shell: true, env })
        : spawn(cmd, args, { stdio: 'inherit', env });
    // Ctrl+C goes to the agent; we stay alive to take the "after" snapshot.
    const ignore = () => {};
    process.on('SIGINT', ignore);
    child.on('error', (err) => {
      console.error(`error: could not start ${cmd}: ${err.message}`);
      resolve(1);
    });
    child.on('exit', (code) => {
      process.off('SIGINT', ignore);
      resolve(code ?? 1);
    });
  });
}

async function commandRun(values, rest) {
  if (rest.length === 0) throw new Error('Usage: systrail run -- <command...>');
  const only = parseOnly(values.only);
  const [cmd, ...args] = rest;
  const id = newSessionId();
  await startSession(id, { agent: cmd, command: hideSecrets([cmd, ...args].join(' ')), cwd: process.cwd() }, { only });
  const exitCode = await runInteractive(cmd, args, {
    ...process.env, SYSTRAIL_RUN_ID: id, SYSTRAIL_HOME: resolve(systrailHome()),
  });
  const session = await finishSession(id, { only });
  const { changes, review, warning } = await maybeOpenSession(session, values['no-open'] ? 'never' : (await readConfig()).autoOpenMode);
  const receiptLocation = values['no-open'] ? ` Receipt: ${session.receipt}` : '';
  console.error(`Systrail: ${changes} ${changes === 1 ? 'change' : 'changes'}, ${review} need review${warning ? ' · receipt integrity warning' : ''}${receiptLocation}`);
  process.exitCode = exitCode;
}

// Antigravity (app and CLI) treats a failing PreToolUse hook as "do not run the tool", and expects
// JSON on stdout. So every Antigravity hook answers with JSON and never fails: an error is
// written to ~/.systrail/antigravity-errors.log instead.
async function antigravityHook(sub, values) {
  // The guard always gives a decision, also when something fails: the Antigravity app took
  // an empty answer ({}) as a refusal. "allow" only means "no objection, use the normal
  // permission rules" (auto_approve would skip them).
  let answer = sub === 'guard' ? { decision: 'allow' } : {};
  try {
    const raw = await readStdinJson();
    // A short trace (field names and tool only, no content) to check which events arrive.
    await mkdir(systrailHome(), { recursive: true });
    await writeFile(join(systrailHome(), 'antigravity-events.log'),
      JSON.stringify({
        time: new Date().toISOString(), hook: sub, fields: Object.keys(raw), tool: raw.toolCall?.name ?? null,
        toolFields: raw.toolCall ? Object.keys(raw.toolCall) : null,
        argsType: raw.toolCall ? typeof raw.toolCall.args : null,
        args: raw.toolCall ? Object.keys(toolArgs(raw.toolCall)) : null,
        found: raw.toolCall ? Object.keys(normalizeInput(raw, 'antigravity').tool_input) : null,
      }) + '\n', { flag: 'a' });
    const input = normalizeInput(raw, 'antigravity');
    if (sub === 'start') await hookStart(input, undefined, 'antigravity');
    else if (sub === 'end') await hookEnd(input, 'antigravity');
    else if (sub === 'log' || sub === 'files') await logActivity(input, input.session_id && sessionId(input.session_id, 'antigravity'));
    else if (sub === 'guard') {
      const decision = guardDecision(input);
      if (decision) answer = { decision: 'ask', reason: decision.hookSpecificOutput.permissionDecisionReason };
    }
  } catch (err) {
    await mkdir(systrailHome(), { recursive: true }).catch(() => {});
    await writeFile(join(systrailHome(), 'antigravity-errors.log'), `${new Date().toISOString()} ${sub} ${err.stack}\n`, { flag: 'a' }).catch(() => {});
  }
  process.stdout.write(JSON.stringify(answer));
}

async function commandHook(sub, rest, values) {
  const agent = values.agent ?? 'claude';
  if (sub === 'config') return output(asJson(hookConfig(agent)), values.output);
  if (agent === 'antigravity' && sub !== 'finish') return antigravityHook(sub, values);
  if (sub === 'start') {
    // Prints nothing to stdout: Claude Code would add it to the agent's context.
    await hookStart(await readStdinJson(), undefined, agent);
    return;
  }
  if (sub === 'end') return hookEnd(await readStdinJson(), agent);
  // "files" is the older name of this hook; both log commands and files.
  if (sub === 'log' || sub === 'files') {
    const input = await readStdinJson();
    return logActivity(input, input.session_id && sessionId(input.session_id, agent));
  }
  if (sub === 'guard') {
    // Prints JSON only when a command needs your OK; otherwise nothing.
    const decision = guardDecision(await readStdinJson());
    if (decision) process.stdout.write(JSON.stringify(decision));
    return;
  }
  if (sub === 'finish' && rest[0]) {
    if (values['session-home']) process.env.SYSTRAIL_HOME = values['session-home'];
    // Runs in the background after the session; errors go to a log file next to it.
    // May run after every agent turn: skip if another run for this session is busy, and
    // only open the receipt when the number of changes went up since last time.
    const release = await lockSession(rest[0]);
    if (!release) return;
    try {
      await maybeOpenSession(await finishSession(rest[0]), (await readConfig()).autoOpenMode);
    } catch (err) {
      const dir = sessionDir(rest[0]);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, 'error.log'), `${new Date().toISOString()} ${err.stack}\n`, { flag: 'a' });
      throw err;
    } finally {
      await release();
    }
    return;
  }
  throw new Error('Usage: systrail hook config|start|end');
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      output: { type: 'string', short: 'o' },
      only: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
      settings: { type: 'string' },
      'session-home': { type: 'string' },
      'no-open': { type: 'boolean' },
      agent: { type: 'string' },
    },
  });
  const [command, ...rest] = positionals;

  if (command === 'install' || command === 'uninstall') {
    if (values.agent && !(values.agent in AGENTS)) throw new Error(`Unknown agent: ${values.agent}`);
    if (values.settings && !values.agent) values.agent = 'claude';
    const agents = values.agent ? [values.agent] : await detectAgents();
    if (agents.length === 0) throw new Error('No Claude Code, Codex, Antigravity or Gemini CLI settings folder found. Use --agent.');
    for (const agent of agents) {
      const file = values.settings ?? defaultSettingsPath(agent);
      const { backup } = await (command === 'install' ? install(file, agent) : uninstall(file));
      if (backup) console.error(`Backup: ${backup}`);
      console.error(command === 'install'
        ? `Installed Systrail hooks for ${AGENTS[agent]} in ${file}.`
        : `Removed Systrail hooks for ${AGENTS[agent]} from ${file}.`);
    }
    if (command === 'install' && agents.includes('codex')) {
      console.error('Codex: run /hooks inside Codex once and trust the Systrail hooks.');
    }
  } else if (command === 'dashboard') {
    const file = await writeDashboard();
    console.error(`Dashboard: ${file}`);
    if (!values['no-open']) openFile(file);
  } else if (command === 'auto-open') {
    const mode = ({ on: 'always', off: 'never' })[rest[0]] || rest[0];
    if (!rest.length) console.log((await readConfig()).autoOpenMode);
    else if (rest.length === 1 && openModes.includes(mode)) {
      await setConfig('autoOpenMode', mode);
      console.error('Automatic receipt opening: ' + mode);
    } else throw new Error('Choose never, review-only, or always.');
  } else if (command === 'export') {
    await output(asJson(await exportSessions()), values.output);
  } else if (command === 'import' && rest.length <= 1) {
    const file = rest[0] ?? (await pickFile());
    if (!file) throw new Error('No file chosen. Usage: systrail import [file]');
    const { added, skipped } = await importSessions(file);
    console.error(`Imported ${added} session(s)${skipped ? `, skipped ${skipped} already here` : ''}.`);
  } else if (command === 'run') {
    await commandRun(values, rest);
  } else if (command === 'snapshot') {
    const snapshot = await takeSnapshot({ only: parseOnly(values.only), cwd: process.cwd() });
    // One line per area, so you can see at a glance what was found.
    for (const [name, c] of Object.entries(snapshot.collectors)) {
      const n = c.ok ? countEntries(c.data) : 0;
      console.error(c.ok
        ? `ok    ${name.padEnd(10)} ${String(n).padStart(5)} entr${n === 1 ? 'y' : 'ies'}  ${c.ms ?? '?'} ms`
        : `skip  ${name.padEnd(10)} ${c.error}`);
    }
    const stamp = snapshot.createdAt.replace(/[:.]/g, '-');
    await output(asJson(snapshot), values.output ?? `systrail-snapshot-${stamp}.json`);
  } else if (command === 'diff' && rest.length === 2) {
    const [before, after] = await Promise.all(rest.map(readJson));
    await output(asJson(diffSnapshots(before, after)), values.output);
  } else if (command === 'receipt' && rest.length === 1) {
    // A session folder: rebuild its receipt.html (e.g. after updating Systrail).
    if ((await stat(rest[0])).isDirectory()) {
      const dir = rest[0];
      const meta = await readJson(join(dir, 'meta.json')).catch(() => ({}));
      const file = join(dir, 'receipt.html');
      const diff = await readJson(join(dir, 'diff.json'));
      // With both snapshots kept, compare them again so newer noise rules (for example
      // per-user Windows services after a restart) also apply to older sessions. Files,
      // commands, programs and warnings were recorded during the session and stay as they are.
      const [before, after] = await Promise.all(['before.json', 'after.json'].map((f) => readJson(join(dir, f)).catch(() => null)));
      if (before && after) {
        const fresh = diffSnapshots(before, after);
        diff.npmPrefix = fresh.npmPrefix;
        diff.receiptCollectors = fresh.receiptCollectors;
        const files = diff.collectors?.files;
        diff.collectors = files ? { ...fresh.collectors, files } : fresh.collectors;
        diff.totalChanges = fresh.totalChanges + (files?.written?.length ?? 0);
        await writeFile(join(dir, 'diff.json'), JSON.stringify(diff, null, 2) + '\n');
      }
      await writeFile(file, renderReceipt(diff, meta));
      await writeFile(join(dir, 'receipt.md'), renderMarkdown(diff, meta));
      console.error(`Wrote ${file}`);
      if (!values['no-open']) openFile(file);
    } else {
      await output(renderReceipt(await readJson(rest[0])), values.output);
    }
  } else if (command === 'hook') {
    await commandHook(rest[0], rest.slice(1), values);
  } else {
    console.log(HELP);
    process.exitCode = values.help ? 0 : 1;
  }
}

main().catch((err) => {
  console.error(`error: ${err.message}`);
  process.exitCode = 1;
});
