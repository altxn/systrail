// File logging: a Claude Code PostToolUse hook that records every file Claude writes
// or edits OUTSIDE the project folder (e.g. ~/.npmrc, ~/.gitconfig, a file in Program
// Files). Only Claude's own file tools are seen; files written by shell commands are not.

import { appendFile, readFile, mkdir } from 'node:fs/promises';
import { join, relative, isAbsolute, resolve } from 'node:path';
import { sessionDir } from './session.js';

export function isOutside(projectDir, file) {
  const rel = relative(resolve(projectDir), resolve(projectDir, file));
  return rel.startsWith('..') || isAbsolute(rel);
}

// Codex edits files with apply_patch; the patch text names each file it touches.
export function pathsInPatch(patch = '') {
  const paths = [];
  for (const match of patch.matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm)) {
    paths.push(match[1].trim());
  }
  return paths;
}

// Returns log entries for a hook input: files written outside the project, if any.
// Claude Code and Gemini give tool_input.file_path; Codex gives a patch.
export function fileEntries(input) {
  const ti = input.tool_input ?? {};
  const files = ti.file_path ?? ti.notebook_path ? [ti.file_path ?? ti.notebook_path]
    : input.tool_name === 'apply_patch' ? pathsInPatch(ti.command ?? ti.patch ?? ti.input)
    : [];
  if (!input.cwd) return [];
  return files
    .filter((file) => isOutside(input.cwd, file))
    .map((file) => ({
      time: new Date().toISOString(), tool: input.tool_name, path: resolve(input.cwd, file),
      ...(input.tool_name === 'Write' && input.tool_response?.type === 'create' ? { created: true } : {}),
    }));
}

export async function logFileWrite(input, id = input.session_id) {
  const entries = fileEntries(input);
  if (!entries.length || !id) return;
  const dir = sessionDir(id);
  await mkdir(dir, { recursive: true });
  await appendFile(join(dir, 'files.jsonl'), entries.map((e) => JSON.stringify(e) + '\n').join(''));
}

// Unique paths written during the session, in order.
export async function readFileEvents(dir) {
  let text = '';
  try {
    text = await readFile(join(dir, 'files.jsonl'), 'utf8');
  } catch {
    return [];
  }
  return text.split('\n').filter(Boolean).map(line => JSON.parse(line));
}

export async function readFileLog(dir) {
  return [...new Set((await readFileEvents(dir)).map(e => e.path))];
}
