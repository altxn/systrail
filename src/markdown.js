// Markdown version of the receipt, for pasting into a GitHub issue, a support ticket or
// a chat. Same content and order as the HTML receipt, plain text.

import { receiptDiff } from './diff.js';
import { undoSteps } from './undo.js';
import { describeProgram } from './programs.js';
import { checkCommand } from './guard.js';
import { impactOf, overallImpact, IMPACT_WORDS, LEVELS } from './impact.js';
import { TITLES, LABELS, changeRows, eachChange, findingTitle, fileMeaning, groupLabel, when, likelyCause, sessionFacts } from './present.js';

const code = (s) => '`' + String(s).replace(/`/g, "'") + '`';
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function renderMarkdown(savedDiff, meta = {}) {
  const diff = receiptDiff(savedDiff);
  const commands = (diff.commands ?? []).map((c) => ({ ...c, risk: checkCommand(c.command) }));
  const platform = diff.platform ?? 'win32';
  const shell = platform === 'darwin' || platform === 'linux' ? 'Terminal' : 'PowerShell';
  const lines = ['# Systrail receipt', ''];
  for (const w of diff.warnings ?? []) lines.push(`> **This receipt may be unreliable:** ${w}`, '');
  const overall = overallImpact(diff);
  lines.push(`**${plural(diff.totalChanges, 'change')} recorded${diff.totalChanges ? `, ${IMPACT_WORDS[overall]}` : ''}.**`, '');

  const entries = Object.entries(diff.collectors);
  const changed = entries.filter(([, c]) => !c.skipped && changeRows(c).length);
  const rank = ([name, c]) => LEVELS.indexOf(impactOf(name, c).level);
  changed.sort((a, b) => rank(b) - rank(a) || changeRows(b[1]).length - changeRows(a[1]).length);

  for (const [name, changes] of changed) {
    const impact = impactOf(name, changes);
    lines.push(`## ${TITLES[name] ?? name} (${changeRows(changes).length}), ${IMPACT_WORDS[impact.level]}`, '');
    if (name !== 'files') lines.push(impact.text, '');
    for (const { row, single } of eachChange(changes, name)) {
      lines.push(`- **${LABELS[row.kind]}:** ${findingTitle(name, row)}${row.group ? ` [${groupLabel(row.group)}]` : ''}`);
      if (row.kind === 'changed') lines.push(`  - Before: ${code(row.from)} · After: ${code(row.to)}`);
      else if (row.detail) lines.push(`  - Value: ${code(row.detail)}`);
      if (name === 'files') lines.push(`  - ${fileMeaning(row.name) ?? impactOf(name, single).text}`);
      const program = describeProgram(diff.programs?.[`${name}|${row.group ? `${row.group}|` : ''}${row.name}`]);
      if (program) lines.push(`  - Program file: ${program.text}`);
      const cause = likelyCause(name, row, commands, diff.collectors.files?.written ?? []);
      if (cause?.file) lines.push(`  - Likely cause: the agent's file tool wrote ${code(cause.file)}`);
      else if (cause) lines.push(`  - Likely cause: the command at ${when(cause.time, true)}${cause.word ? ` names "${cause.word}"` : ''}: ${code(cause.command)}`);
      else if (name === 'files') lines.push("  - Written by the agent's file tool, not a shell command.");
      else if (commands.length && name !== 'ports') lines.push('  - Cause unknown: no command the agent ran names this.');
      for (const s of undoSteps(name, single, platform, diff)) {
        const needs = s.admin === 'sudo' ? 'asks for your admin password' : s.admin ? 'requires Administrator' : 'run it yourself';
        lines.push(`  - Undo (${s.command ? `${shell}, ${needs}` : 'by hand'}): ${[s.does, s.note].filter(Boolean).join(' ') || s.what}${s.command ? ` ${code(s.command)}` : ''}`);
      }
    }
    lines.push('');
  }

  if (commands.length) {
    lines.push(`## Commands the agent ran (${commands.length})`, '');
    for (const c of commands) lines.push(`- ${when(c.time, true)} ${code(c.command)}${c.risk ? ` (${c.risk})` : ''}`);
    lines.push('');
  }
  const skipped = entries.filter(([, c]) => c.skipped);
  const quiet = entries.filter(([, c]) => !c.skipped && !changeRows(c).length);
  lines.push('## Check coverage', '', `${plural(entries.length - skipped.length, 'check')} ran before and after the session${skipped.length ? `, ${plural(skipped.length, 'check')} skipped` : ''}.`, '');
  for (const [name, c] of skipped) lines.push(`- **Skipped:** ${TITLES[name] ?? name}: ${c.reason}`);
  if (quiet.length) lines.push(`- No changes: ${quiet.map(([name]) => TITLES[name] ?? name).join(', ')}`);
  lines.push('');
  lines.push('## Session details', '');
  for (const [label, value] of sessionFacts(diff, meta)) lines.push(`- **${label}:** ${value}`);
  lines.push('', '_Impact is a fixed rule based on where on the computer a change happened, not on what the program does. Undo commands are never run by Systrail. Made by Systrail (read-only, local)._', '');
  return lines.join('\n');
}
