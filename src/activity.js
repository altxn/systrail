// Activity log: what the agent did during the session, recorded by a hook after each
// tool call. Two kinds of entries, both stored in the session folder:
//   commands.jsonl - every shell command the agent ran (Bash / PowerShell / run_shell_command)
//   files.jsonl    - files it wrote outside the project with its own file tools (see files.js)
// The receipt uses the commands to show a timeline and the likely cause of each change.

import { appendFile, readFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { sessionDir } from './session.js';
import { fileEntries } from './files.js';
import { checkCommand } from './guard.js';
import { hideSecrets } from './secrets.js';

const SHELL_TOOLS = new Set(['Bash', 'PowerShell', 'run_shell_command', 'shell', 'run_command']);

export function commandEntry(input) {
  const command = input.tool_input?.command;
  if (!SHELL_TOOLS.has(input.tool_name) || typeof command !== 'string' || !command.trim()) return null;
  const exitCode = input.tool_response?.exitCode ?? input.tool_response?.exit_code;
  return {
    time: new Date().toISOString(),
    tool: input.tool_name,
    command: hideSecrets(command.trim()),
    ...(Number.isInteger(exitCode) && !input.tool_response?.interrupted && !input.tool_response?.is_error ? { exitCode } : {}),
    risk: checkCommand(command),
    permissionMode: input.permission_mode ?? null,
  };
}

export async function logActivity(input, id = input.session_id) {
  if (!id) return;
  const dir = sessionDir(id);
  const files = fileEntries(input);
  const command = commandEntry(input);
  if (!files.length && !command) return;
  await mkdir(dir, { recursive: true });
  if (files.length) await appendFile(join(dir, 'files.jsonl'), files.map((e) => JSON.stringify(e) + '\n').join(''));
  if (command) await appendFile(join(dir, 'commands.jsonl'), JSON.stringify(command) + '\n');
}

export async function readCommands(dir) {
  try {
    const text = await readFile(join(dir, 'commands.jsonl'), 'utf8');
    // hideSecrets again for logs written before secrets were hidden.
    return text.split('\n').filter(Boolean).map((line) => JSON.parse(line)).map((c) => ({ ...c, command: hideSecrets(c.command) }));
  } catch {
    return [];
  }
}
