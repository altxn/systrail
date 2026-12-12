// Claude Code hook mode. Claude Code runs a command at SessionStart and SessionEnd and
// sends a JSON object on stdin with session_id, cwd, etc.
//
// - SessionStart: takes the "before" snapshot. This delays the first prompt a few
//   seconds, which is what we want: the agent must not act before we have looked.
// - SessionEnd: Claude Code gives these hooks only ~1.5 seconds, far too short for a
//   snapshot. So we start a separate background process ("hook finish") and return.
//   On Windows it is started through WMI so the agent cannot kill it (see startOutsideJob).
// - PreToolUse: the install guard (see guard.js).
// - PostToolUse: logs shell commands and files written outside the project (activity.js).

import { spawn, execFile, exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { startSession, sessionDir, systrailHome } from './session.js';

export async function readStdinJson() {
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  return text.trim() ? JSON.parse(text) : {};
}

export const AGENTS = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini CLI', antigravity: 'Antigravity' };

const AGENT_COMMANDS = { claude: 'claude', codex: 'codex', gemini: 'gemini', antigravity: 'agy' };

// Antigravity (app and CLI) sends camelCase JSON (conversationId, toolCall.name, toolCall.args with
// CommandLine / Path). Turn it into the shape the rest of Systrail uses (Claude Code's).
// The app and the CLI may spell the argument names differently, and args can arrive as a
// JSON string, so accept the common variants.
const COMMAND_ARGS = ['CommandLine', 'commandLine', 'command', 'Command', 'cmd'];
const PATH_ARGS = ['Path', 'path', 'TargetFile', 'targetFile', 'AbsolutePath', 'absolutePath', 'file_path', 'filePath', 'FilePath'];

export function toolArgs(toolCall) {
  let args = toolCall?.args ?? toolCall?.arguments ?? toolCall?.input ?? {};
  if (typeof args === 'string') {
    try {
      args = JSON.parse(args);
    } catch {
      args = {};
    }
  }
  return args && typeof args === 'object' ? args : {};
}

const firstString = (args, names) => names.map((n) => args[n]).find((v) => typeof v === 'string');

export function normalizeInput(input = {}, agent = 'claude') {
  if (agent !== 'antigravity') return input;
  const args = toolArgs(input.toolCall);
  const toolInput = {};
  const command = firstString(args, COMMAND_ARGS);
  const path = firstString(args, PATH_ARGS);
  if (command) toolInput.command = command;
  if (path) toolInput.file_path = path;
  return {
    session_id: input.conversationId ?? input.session_id,
    cwd: input.cwd ?? input.workspacePaths?.[0],
    model: input.modelName ?? null,
    tool_name: input.toolCall?.name,
    tool_input: toolInput,
  };
}

// Asks the agent for its version ("claude --version"), with a short time limit.
function agentVersion(agent) {
  if (!AGENT_COMMANDS[agent]) return Promise.resolve(null);
  return new Promise((resolve) => {
    // exec (through a shell) because on Windows these are .cmd shims.
    exec(`${AGENT_COMMANDS[agent]} --version`, { windowsHide: true, timeout: 4000 }, (err, stdout) =>
      resolve(err ? null : (String(stdout).match(/\d+\.\d+\.\d+[\w.-]*/) ?? [null])[0]),
    );
  });
}

export async function hookStart(input, options, agent = 'claude') {
  if (!input.session_id) throw new Error('No session_id on stdin');
  const meta = {
    agent: AGENTS[agent] ?? agent,
    agentVersion: options?.version ?? (await agentVersion(agent)),
    model: input.model ?? null,
    cwd: input.cwd,
    source: input.source,
    hookMode: true,
    // Set when the hooks come from a Claude Code or Codex plugin (both set CLAUDE_PLUGIN_ROOT).
    plugin: process.env.CLAUDE_PLUGIN_ROOT || process.env.PLUGIN_ROOT || undefined,
  };
  const id = sessionId(input.session_id, agent);
  if (wrapperId()) {
    // The wrapper owns both snapshots. Keep the agent identity for grouping and Ignore.
    const dir = sessionDir(id);
    try {
      await writeFile(join(dir, 'wrapped-agent.json'), JSON.stringify(meta), { flag: 'wx' });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    return { dir, created: false };
  }
  return startSession(id, meta, options);
}

function wrapperId() {
  const id = process.env.SYSTRAIL_RUN_ID;
  return id && /^[\w-]+$/.test(id) ? id : undefined;
}

// Session ids from different agents could in theory collide, so other agents get a prefix.
export const sessionId = (id, agent = 'claude') => wrapperId() ?? (agent === 'claude' ? id : `${agent}-${id}`);

export async function hookEnd(input, agent = 'claude') {
  if (!input.session_id) throw new Error('No session_id on stdin');
  if (wrapperId()) return; // Stop and SessionEnd must not race the wrapper or open a second receipt.
  const bin = fileURLToPath(new URL('../bin/systrail.js', import.meta.url));
  const id = basename(sessionDir(sessionId(input.session_id, agent)));
  // WMI creates the worker outside the agent's job and does not inherit SYSTRAIL_HOME.
  const home = resolve(systrailHome());
  const args = [bin, 'hook', 'finish', id, '--session-home', process.platform === 'win32' ? home.replaceAll('\\', '/') : home];
  if (process.platform === 'win32' && (await startOutsideJob(process.execPath, args))) return;
  const child = spawn(process.execPath, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
}

// Some agents (Codex) put hooks in a Windows "job" and kill every process in it when the
// hook returns, including our background snapshot. Asking Windows (WMI) to start the
// process instead makes it a child of the WMI service, outside that job, so it survives.
// Returns false if that did not work.
export function startOutsideJob(exe, args) {
  const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
  // $d is a double quote ([char]34); this keeps double quotes out of the command line we pass.
  const quoted = [exe, ...args].map((a) => `$d + ${q(a)} + $d`).join(" + ' ' + ");
  const script =
    '$d = [string][char]34; ' +
    // ShowWindow = 0 hides the console window that would otherwise pop up.
    "$si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }; " +
    `$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = (${quoted}); ProcessStartupInformation = $si }; ` +
    'exit $r.ReturnValue';
  return new Promise((resolve) => {
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 2500 }, (err) =>
      resolve(!err),
    );
  });
}

// The hook settings for each agent. Forward slashes in the path work in cmd, PowerShell
// and Git Bash alike.
//
// Codex and Gemini get no install guard: Codex does not support "ask" yet and Gemini only
// has allow/deny, and silently blocking the agent is not what we want.
//
// options.node is the node program to use (see below).
// options.bin replaces the path to bin/systrail.js, for example "${CLAUDE_PLUGIN_ROOT}/bin/systrail.js"
// in the plugin's hook files (scripts/plugin.mjs).
export function hookConfig(agent = 'claude', options = {}) {
  const bin = options.bin ?? fileURLToPath(new URL('../bin/systrail.js', import.meta.url)).replace(/\\/g, '/');
  const flag = agent === 'claude' ? '' : ` --agent ${agent}`;
  // options.node: full path to node. On a Mac, apps started from the Dock (Claude, Codex,
  // Antigravity) get a short PATH without Homebrew or nvm, so plain "node" may not be found.
  const node = options.node ? `"${options.node}"` : 'node';
  const command = (sub, extra = {}) => ({ type: 'command', command: `${node} "${bin}" hook ${sub}${flag}`, ...extra });
  if (agent === 'codex') {
    // Codex: ~/.codex/hooks.json. Timeouts are in seconds; SessionEnd allows at most 3.
    return {
      hooks: {
        SessionStart: [{ hooks: [command('start', { timeout: 600 })] }],
        SessionEnd: [{ hooks: [command('end', { timeout: 3 })] }],
        // Closing the Codex window can leave the session running in the background, so
        // SessionEnd may come much later. Stop (end of each turn) keeps the receipt current.
        Stop: [{ hooks: [command('end', { timeout: 30 })] }],
        PostToolUse: [{ matcher: '^(apply_patch|Bash)$', hooks: [command('log')] }],
      },
    };
  }
  if (agent === 'gemini') {
    // Gemini CLI: ~/.gemini/settings.json. Timeouts are in milliseconds (default 60 s).
    return {
      hooks: {
        SessionStart: [{ hooks: [command('start', { name: 'systrail-start', timeout: 300000 })] }],
        SessionEnd: [{ hooks: [command('end', { name: 'systrail-end' })] }],
        // Gemini does not wait for SessionEnd, so also update the receipt after each turn.
        AfterAgent: [{ hooks: [command('end', { name: 'systrail-turn' })] }],
        AfterTool: [{ matcher: 'write_file|replace|run_shell_command', hooks: [command('log', { name: 'systrail-log' })] }],
      },
    };
  }
  if (agent === 'antigravity') {
    // Antigravity (app and CLI share it): ~/.gemini/config/hooks.json, one named block per hook set.
    // Timeouts are in seconds (default 30). There is no session-end event, so Stop (end of
    // each run) keeps the receipt current. Antigravity can "ask", so the guard works here.
    // A failing PreToolUse hook blocks the tool, so the guard always answers with JSON.
    return {
      systrail: {
        SessionStart: [command('start', { timeout: 120 })],
        PreToolUse: [{ matcher: 'run_command|write_file|edit_file', hooks: [command('guard', { timeout: 10 })] }],
        PostToolUse: [{ matcher: 'run_command|write_file|edit_file', hooks: [command('log', { timeout: 10 })] }],
        Stop: [command('end', { timeout: 30 })],
      },
    };
  }
  return {
    hooks: {
      SessionStart: [{ matcher: 'startup|resume|clear', hooks: [command('start')] }],
      SessionEnd: [{ hooks: [command('end')] }],
      // The desktop app keeps sessions open (closing the window may not end them), so also
      // update the receipt after each turn, like Codex. It opens again only when the number
      // of changes went up.
      Stop: [{ hooks: [command('end')] }],
      PreToolUse: [{ matcher: 'Bash|PowerShell|Write|Edit|MultiEdit', hooks: [command('guard')] }],
      PostToolUse: [{ matcher: 'Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell', hooks: [command('log')] }],
    },
  };
}
