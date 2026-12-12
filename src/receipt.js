// Self-contained HTML. The same rendering functions run offline when a rule changes.
import { createHash } from 'node:crypto';
import { icon } from './icons.js';
import { receiptVerdict } from './verdict.js';
import { RECEIPT_CSS } from './receipt-style.js';
import { receiptDiff } from './diff.js';
import { decisionGroups } from './decision-groups.js';
import { markerPattern } from './file-markers.js';
import { decisionView } from './decision-view.js';
import { undoSteps } from './undo.js';
import { renderMarkdown } from './markdown.js';
import { agentBadge, AGENT_BADGE_CSS } from './agents.js';
import { FOLDER, BASE_CSS, BUTTON_CSS, THEME_CSS, DATE_CSS, DATE_SCRIPT, siteHeader, THEME_HEAD, SETTINGS_SCRIPT, SOLVED_CSS, SOLVED_SCRIPT, IGNORE_SCRIPT, IGNORE_TIP, ignoreKey } from './ui.js';
import { describeProgram } from './programs.js';
import { checkCommand } from './guard.js';
import { impactOf, LEVELS } from './impact.js';
import { TITLES, changeRows, eachChange, isHooksPath, findingTitle, fileMeaning, groupLabel, when, duration, likelyCause, sessionFacts } from './present.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Text inside <script> must not contain "</" or it could end the script early.
const scriptSafe = (text) => text.replace(/</g, '\\u003c');

const countBadge = (n, word) => `<span class="badge count" aria-label="${plural(n, word)}">${n}</span>`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const clip = (text, n) => { const t = String(text ?? ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const lastPart = (path) => String(path ?? '').replace(/[\\/]+$/, '').split(/[\\/]/).pop();

// "Windows can need an Administrator terminal": said under the command.
function requirement(admin, platform) {
  const shell = platform === 'darwin' || platform === 'linux' ? 'Terminal' : 'PowerShell';
  if (admin === 'sudo') return `Run it yourself in ${shell}; it asks for your password`;
  if (admin) return 'Requires Administrator: run it yourself in an admin PowerShell';
  return `Run it yourself in ${shell}`;
}

// One row of a finding's fact list: a muted label in a fixed column, then the value.
// A time the browser formats in the chosen date format; the text inside is the fallback.
const timeTag = (iso, kind = 'datetime') => !iso || !Number.isFinite(Date.parse(iso)) ? 'Time unknown' : `<time datetime="${esc(iso)}" data-t="${kind}">${esc(when(iso, kind === 'time'))}</time>`;

const fact = (label, value, cls = '') => `<div class="fact${cls ? ` ${cls}` : ''}"><dt>${label}</dt><dd>${value}</dd></div>`;

function programRow(program) {
  const p = describeProgram(program);
  if (!p) return '';
  // Information about the program file, never a verdict on the change itself.
  const [path, ...rest] = p.text.split(' · ');
  return fact('Program', `<span class="mono">${esc(path)}</span>${rest.length ? ` · ${esc(rest.join(' · '))}` : ''}`, p.level === 'warn' ? 'warn' : '');
}

// The command shown with the word that ties it to the change marked.
function markWord(command, word) {
  const text = clip(command, 110);
  const at = word ? text.toLowerCase().indexOf(word) : -1;
  if (at < 0) return esc(text);
  return `${esc(text.slice(0, at))}<mark>${esc(text.slice(at, at + word.length))}</mark>${esc(text.slice(at + word.length))}`;
}

function causeRow(cause, unexplained, commands, area) {
  const label = icon('lightbulb') + 'Likely cause';
  if (cause?.file) {
    const name = cause.ref ? `<a href="#${cause.ref}">${esc(cause.file)}</a>` : esc(cause.file);
    return fact(label, `the agent's file tool wrote ${name}`, 'cause-tip');
  }
  if (cause) {
    const index = commands.indexOf(commands.find((c) => c.command === cause.command && c.time === cause.time));
    const at = timeTag(cause.time, 'time');
    const link = index >= 0 ? `<a href="#cmd-${index + 1}">${at}</a>` : at;
    return fact(label, `<code>${markWord(cause.command, cause.word)}</code> <span class="meta">${link}</span>`, 'cause-tip');
  }
  if (area === 'files') return fact('Written by', 'the agent\'s file tool');
  const reason = !commands.length ? 'Unknown. No commands were recorded for this session.'
    : unexplained ? 'No matching command was found. An install script may have made this change.'
    : 'The recorded commands do not identify the cause.';
  return fact(label, reason, 'cause-tip');
}

// The values of one change: before and after, or the value it was added with.
function valueRows(row, area) {
  const v = (text) => `<span class="mono">${esc(text === '' ? '(empty)' : text)}</span>`;
  if (row.kind === 'changed') return fact('Before', v(row.from)) + fact('After', v(row.to));
  if (row.kind === 'written') return fact('File', v(row.name));
  // A port's value is the program name, which the sentence already says.
  if (area === 'ports') return '';
  return row.detail ? fact(row.kind === 'removed' ? 'Was' : 'Value', v(row.detail)) : '';
}

// One area (npm, services...) with each of its changes.
function areaSection(area, diff, commands, platform, withSolve = false, areaNeedsReview = false) {
  const meaningOf = (f) => {
    if (area.name === 'files') return fileMeaning(f.row.name) ?? f.impact.text;
    return f.impact.text;
  };
  const items = area.findings.map((f) => {
    const program = diff.programs?.[`${area.name}|${f.row.group ? `${f.row.group}|` : ''}${f.row.name}`];
    const sign = { added: '+', removed: '−', changed: '~', written: '+' }[f.row.kind] ?? '·';
    const ignorable = withSolve && f.impact.level !== 'high';
    const ignore = ignorable ? `<button type="button" class="btn ghost ignore" title="${esc(IGNORE_TIP)}">${icon('eye-off')}<span>Ignore</span></button>` : '';
    return `<li class="finding" id="${f.id}" data-key="${esc(ignoreKey(area.name, f.row))}" data-level="${f.impact.level}" data-title="${esc(f.title)}">
<div class="finding-head"><span class="item-number" aria-label="Item ${f.id.slice(2)}">${f.id.slice(2).padStart(2, '0')}</span><h3><span aria-hidden="true">${sign} </span>${esc(isHooksPath(area.name, f.row) ? 'core.hooksPath' : f.row.name)}</h3>${ignore}</div>
<div class="finding-content">
<div class="observation"><span class="observation-label">What happened</span><p class="item-description">${esc(f.title)}</p></div>
${f.row.group ? `<p class="meta">${esc(groupLabel(f.row.group))}</p>` : ''}
<p class="meaning">${esc(meaningOf(f))}</p>
<dl class="facts">${valueRows(f.row, area.name)}${programRow(program)}${causeRow(f.cause, f.unexplained, commands, area.name)}</dl>
</div>
</li>`;
  });
  return `<section class="area" data-impact="${area.impact.level}" id="area-${esc(area.name)}">
<header class="card-head"><h2>${esc(TITLES[area.name] ?? area.name)}</h2>${countBadge(area.findings.length, 'change')}${withSolve && areaNeedsReview ? `<button type="button" class="btn solve-area" data-area="${esc(area.name)}" aria-pressed="false" title="Mark area reviewed" aria-label="Mark reviewed — ${esc(TITLES[area.name] ?? area.name)}">Mark reviewed</button>` : ''}</header>
<ol class="findings">${items.join('\n')}</ol>
</section>`;
}

function timeline(commands) {
  if (!commands.length) return '';
  const risky = commands.filter((c) => c.risk).length;
  const items = commands.map(
    (c, i) =>
      `<li id="cmd-${i + 1}"${c.risk ? ' class="risky"' : ''}><span class="meta time">${timeTag(c.time, 'time')}</span><div><code>${esc(c.command)}</code>` +
      (c.risk ? `<p><span class="badge warn">${esc(c.risk)}</span></p>` : '') +
      '</div></li>',
  );
  return `<details class="timeline" id="timeline"><summary class="card-head"><h2>Commands the agent ran</h2>${countBadge(commands.length, 'command')}${
    risky ? `<span class="end badge warn">${risky} flagged</span>` : ''
  }</summary><ol>${items.join('')}</ol></details>`;
}

// "systrail-codex-2026-12-10-2153": agent and start time, so downloads are easy to tell apart.
function fileName(meta, diff) {
  const agent = String(meta.agent ?? 'session').toLowerCase().replace(/ cli$| code$/, '').replace(/[^a-z0-9]+/g, '-');
  const start = new Date(meta.startedAt ?? diff.before ?? Date.now());
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = Number.isNaN(start.getTime())
    ? 'unknown'
    : `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}-${pad(start.getHours())}${pad(start.getMinutes())}`;
  return `systrail-${agent}-${stamp}`;
}

// Everything the page shows, worked out once: areas in order (highest impact first, then
// the busiest), each change with an id, its sentence, impact and likely cause.
export function receiptModel(diff) {
  const commands = (diff.commands ?? []).map((c) => ({ ...c, risk: checkCommand(c.command) }));
  const entries = Object.entries(diff.collectors ?? {});
  const areas = entries
    .filter(([, c]) => !c.skipped && changeRows(c).length > 0)
    .map(([name, c]) => ({ name, changes: c, impact: impactOf(name, c) }));
  areas.sort((a, b) => LEVELS.indexOf(b.impact.level) - LEVELS.indexOf(a.impact.level) || changeRows(b.changes).length - changeRows(a.changes).length);
  const written = diff.collectors.files?.written ?? [];
  let n = 0;
  for (const area of areas) {
    area.findings = eachChange(area.changes, area.name).map(({ row, single }) => {
      const cause = likelyCause(area.name, row, commands, written);
      return {
        id: `f-${++n}`,
        row,
        single,
        title: findingTitle(area.name, row),
        impact: impactOf(area.name, single) ?? area.impact,
        cause,
        // In hook mode every command is known, so a change none of them names is worth a
        // look. Files come from the agent's own file tools; ports name no command.
        unexplained: !cause && commands.length > 0 && !['ports', 'files'].includes(area.name),
      };
    });
  }
  // A settings change made by a file edit links to that file's own entry.
  const all = areas.flatMap((a) => a.findings);
  for (const f of all) {
    if (f.cause?.file) f.cause.ref = areas.find((a) => a.name === 'files')?.findings.find((g) => g.row.name === f.cause.file)?.id;
  }
  const skipped = entries.filter(([, c]) => c.skipped).map(([name, c]) => ({ name, reason: c.reason }));
  const quiet = entries.filter(([, c]) => !c.skipped && changeRows(c).length === 0).map(([name]) => name);
  return { commands, areas, findings: areas.flatMap((a) => a.findings.map((f) => ({ ...f, area: a.name }))), skipped, quiet, checks: entries.length };
}

function sessionDetails(diff, meta) {
  const facts = sessionFacts(diff, meta).map(([label, value]) =>
    fact(esc(label), label === 'Time' ? sessionTime(diff) : esc(value)));
  if (meta.id) facts.push(fact('Session ID', esc(meta.id)));
  return `<section class="session-details">
    <h2>Session details</h2>
    <div class="session-line"><div class="context">${contextLine(diff, meta)}</div>
      <details><summary>Full details</summary><dl class="facts">${facts.join('')}</dl></details>
    </div>
  </section>`;
}

function coverageSection({ skipped, quiet, checks, areas }) {
  const done = checks - skipped.length;
  const titles = names => names.map(name => esc(TITLES[name] ?? name)).join(', ');
  const checked = areas.map(a => a.name);
  return `<section class="coverage" id="coverage">
    <h2>Check coverage</h2>
    <p>${checks ? `${done} of ${checks} checks completed` : 'No checks recorded'}${skipped.length ? ` · ${plural(skipped.length,'check')} skipped` : ''}</p>
    ${skipped.map(s => `<p class="skipped">${icon('triangle-alert')}<span><strong>${titles([s.name])}</strong> was not checked: ${esc(s.reason || 'No reason recorded.')}</span></p>`).join('')}
    ${checked.length ? `<p class="meta">Changes in ${titles(checked)}</p>` : ''}
    ${quiet.length ? `<details><summary>${quiet.length === done ? 'See completed checks' : plural(quiet.length,'check') + ' with no changes'}</summary><p class="meta">${titles(quiet)}</p></details>` : ''}
  </section>`;
}

// Agent, session time, duration and project name.
function contextLine(diff, meta) {
  const agent = [meta.agent, meta.agentVersion].filter(Boolean).join(' ');
  const project = meta.cwd ? lastPart(meta.cwd) : meta.command ? clip(meta.command, 40) : '';
  const span = duration(diff.before, diff.after);
  const time = timeTag(meta.startedAt || diff.before, 'short');
  return `${project ? `<span class="proj" title="${esc(meta.cwd ?? project)}">${FOLDER}<span>${esc(project)}</span></span>` : ''}${agent ? `<span class="context-agent">${agentBadge(meta.agent)}<span>${esc(agent)}</span></span>` : ''}${time}${span ? `<span>${esc(span)}</span>` : ''}`;
}

// "11.12.2026 21:53 → 21:57 (4 min)" in the session details.
function sessionTime(diff) {
  const span = duration(diff.before, diff.after);
  return `${timeTag(diff.before)} → ${timeTag(diff.after)}${span ? ` (${esc(span)})` : ''}`;
}

export function receiptDecisionModel(savedDiff, meta = {}) {
  const diff = receiptDiff(savedDiff);
  const model = receiptModel(diff);
  const platform = diff.platform ?? 'win32';
  const records = model.findings.map(f => ({
    id: f.id, area: f.area, areaTitle: TITLES[f.area] ?? f.area, name: f.row.name,
    value: String(f.row.detail ?? ''), before: String(f.row.from ?? ''), after: String(f.row.to ?? ''),
    kind: f.row.kind, scope: f.row.group, title: f.title, meaning: f.impact.text, level: f.impact.level,
    unexplained: f.unexplained, ignoreKey: ignoreKey(f.area, f.row),
    pattern: f.area === 'files' && f.impact.level === 'low' ? markerPattern(f.row.name, meta, diff.verifiedMarkers) : null,
    evidence: f.area === 'files' ? 'written' : f.cause?.file ? 'file' : f.cause ? 'command' : 'unknown',
    causeText: f.area === 'files' ? 'The agent’s file tool recorded this write.' : f.cause?.file ? 'The agent wrote a matching file.' : f.cause ? 'A recorded command mentions this change. See the source record for the match.' : 'Unknown.',
    steps: undoSteps(f.area, f.single, platform, diff), adminText: requirement(platform === 'win32' ? true : 'sudo', platform),
    shellText: requirement(false, platform),
  }));
  const reviewKey = createHash('sha256').update(JSON.stringify(records.map(r =>
    [r.area, r.scope, r.kind, r.name, r.value, r.before, r.after, r.level]))).digest('hex');
  return { diff, model, records, reviewKey };
}

export const RECEIPT_VIEW = 'verdict-v4';

export function renderReceipt(savedDiff, meta = {}) {
  const { diff, model, records, reviewKey } = receiptDecisionModel(savedDiff, meta);
  const platform = diff.platform ?? 'win32';
  const total = records.length;
  const unexplained = records.filter(r => r.unexplained).length;
  const groups = decisionGroups(records);
  const reviewAreas = new Set(groups.filter(g => g.section === 'review').flatMap(g => g.records.map(r => r.area)));
  const needsReview = reviewAreas.size > 0;
  const context = {
    canIgnore: Boolean(meta.id), checks: model.checks, skipped: model.skipped.length,
    incomplete: !diff.before || !diff.after || !duration(diff.before, diff.after),
    warning: Boolean(diff.warnings?.length),
    flagged: model.commands.some(c => c.risk),
    recorded: Number.isSafeInteger(diff.totalChanges) ? diff.totalChanges : null,
  };
  const decisionHtml = decisionView(groups, esc, context);
  const exportData = scriptSafe(JSON.stringify({ meta, diff: savedDiff }));
  const markdown = scriptSafe(JSON.stringify(renderMarkdown(diff, meta)));
  const warnings = diff.warnings ?? [];

  return `<!DOCTYPE html>
<html lang="en" data-default-theme="dark">
<head>
<meta charset="utf-8">
<meta name="systrail-view" content="${RECEIPT_VIEW}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Systrail receipt${total ? ` (${total})` : ''}</title>
<style>
  ${THEME_CSS}
  ${BASE_CSS}
  ${AGENT_BADGE_CSS}
  ${BUTTON_CSS}
  ${DATE_CSS}
  ${SOLVED_CSS}
  ${RECEIPT_CSS}
</style>
${THEME_HEAD}
</head>
<body>
${siteHeader({ dashboardHref: meta.id ? "../../index.html" : null,
  content: '<span class="receipt-label">Session receipt</span>', menuLabel: "Export", menuItems: `    <button type="button" class="btn ghost file-action" id="copy-md" title="Copy as Markdown" aria-label="Copy as Markdown">${icon('copy')}<span>Copy as Markdown</span></button>
    <button type="button" class="btn ghost file-action" id="download-json" title="Download JSON" aria-label="Download JSON">${icon('download')}<span>Download JSON</span></button>
    <button type="button" class="btn ghost file-action" id="print" title="Save PDF" aria-label="Save PDF">${icon('printer')}<span>Print / Save PDF</span></button>` })}
<main>
<div id="decision-view">${decisionHtml}</div>
${meta.id && needsReview ? '<div class="review-status"><button type="button" class="btn" id="solve" disabled aria-describedby="review-help" aria-pressed="false"><span>Mark reviewed</span></button><small id="review-help" aria-live="polite"></small></div>' : ''}
${warnings.length ? `<section id="integrity" class="card tamper"><header class="card-head">${icon('triangle-alert')}<h2>This receipt may be unreliable</h2></header><ul>${warnings.map((w) => `<li>${esc(w).replace(/`([^`]+)`/g, '<code>$1</code>')}</li>`).join('')}</ul><p class="meaning">The agent runs as your user account, so it can change Systrail's own files.</p></section>` : ''}
${sessionDetails(diff, meta)}
<div class="trust">
${coverageSection(model)}
<section class="storage">
  <h2>Local storage</h2><p>Saved on this computer</p>
  <p class="meta">Default folder <code>~/.systrail/sessions/</code></p>
  <p class="meta">Systrail never runs undo commands. You decide what to undo.</p>
</section>
</div>
${total || model.commands.length ? `<details id="raw-records" class="raw-records"><summary>Raw records</summary>
${unexplained ? `<p class="meta">Systrail found ${plural(unexplained, 'change')} no command explains. The cause is unknown.</p>` : ''}
${model.areas.length ? `<div class="card changes">${model.areas.map((area) => areaSection(area, diff, model.commands, platform, Boolean(meta.id), reviewAreas.has(area.name))).join('\n')}</div>` : ''}
<div class="card folded">
${timeline(model.commands)}
${meta.id && model.findings.some((f) => f.impact.level !== 'high') ? `<details class="ignored-card" id="ignored" hidden><summary class="card-head"><h2>Ignored</h2><span class="badge count">0</span></summary><p class="meaning">Hidden in every receipt, future ones too, and not counted on the dashboard. Saved in this browser only. Stop ignoring brings an item back.</p><ol class="findings"></ol></details>` : ''}
</div>
</details>` : ''}
<footer>Read-only checks · Local receipt</footer>
</main>
<script type="application/json" id="data">${exportData}</script>
<script>
  ${DATE_SCRIPT}
  setupDates();
  ${SOLVED_SCRIPT}
  var SESSION_ID = ${scriptSafe(JSON.stringify(meta.id ?? ''))};
  // Area actions are available only for areas with a finding to review.
  var AREAS = ${scriptSafe(JSON.stringify([...reviewAreas]))};
  var reviewedKey = SESSION_ID + '#review-' + ${JSON.stringify(reviewKey)};
  var solveButton = document.getElementById('solve');
  function areaKey(area) { return SESSION_ID + '#' + area; }
  function areaSolved(area) { return (isSolved(SESSION_ID) && isSolved(reviewedKey)) || isSolved(areaKey(area)); }
  function clearAreas() { AREAS.forEach(function (a) { setSolved(areaKey(a), false); }); }
  function setArea(area, on) {
    if (on) {
      setSolved(areaKey(area), true);
      if (AREAS.every(areaSolved)) { clearAreas(); setSolved(reviewedKey, true); setSolved(SESSION_ID, true); }
    } else {
      if (isSolved(SESSION_ID)) { setSolved(reviewedKey, false); setSolved(SESSION_ID, false); AREAS.forEach(function (a) { setSolved(areaKey(a), true); }); }
      setSolved(areaKey(area), false);
    }
  }
  function showSolved() {
    var all = isSolved(SESSION_ID) && isSolved(reviewedKey);
    var remaining = document.querySelectorAll('.open-decision[data-review="true"]:not([data-seen])').length;
    if (solveButton) {
      solveButton.disabled = !all && remaining > 0;
      document.getElementById('review-help').textContent = solveButton.disabled ? 'Open ' + remaining + (remaining === 1 ? ' remaining finding' : ' remaining findings') + ' under Needs review.' : '';
      solveButton.setAttribute('aria-pressed', String(all));
      solveButton.querySelector('span').textContent = all ? 'Reviewed' : 'Mark reviewed';
      solveButton.title = all ? 'Clear reviewed status' : solveButton.disabled ? 'Open each finding that needs review first' : 'Mark this session as reviewed';
    }
    document.querySelectorAll('.solve-area').forEach(function (button) {
      var on = areaSolved(button.dataset.area);
      button.disabled = !on && Boolean(solveButton && solveButton.disabled);
      button.setAttribute('aria-pressed', String(on));
      button.textContent = on ? 'Reviewed' : 'Mark reviewed';
      button.title = on ? 'Clear reviewed status' : 'Mark area reviewed';
      button.setAttribute('aria-label', button.textContent + ' — ' + button.closest('.area').querySelector('h2').textContent);
      button.closest('.area').classList.toggle('solved', on);
    });
  }
  if (SESSION_ID) {
    if (solveButton) solveButton.addEventListener('click', function () { var on = solveButton.getAttribute('aria-pressed') !== 'true'; clearAreas(); setSolved(reviewedKey, on); setSolved(SESSION_ID, on); showSolved(); });
    document.querySelectorAll('.solve-area').forEach(function (button) {
      button.addEventListener('click', function () { setArea(button.dataset.area, !areaSolved(button.dataset.area)); showSolved(); });
    });
    window.addEventListener('storage', function (e) { if (e.key === SOLVED_KEY) showSolved(); });
    showSolved();
  }
  ${IGNORE_SCRIPT}
  const decisionRecords = ${scriptSafe(JSON.stringify(records))};
  const icon = ${icon.toString()};
  const receiptVerdict = ${receiptVerdict.toString()};
  const context = ${scriptSafe(JSON.stringify(context))};
  const groupRecords = ${decisionGroups.toString()};
  const renderGroups = ${decisionView.toString()};
  const escapeText = ${esc.toString()};
  const decisionRoot = document.getElementById('decision-view');
  const seen = new Set();
  function refreshDecisions() {
    const saved = ignoreMap();
    const visible = !SESSION_ID ? decisionRecords : decisionRecords.filter(r =>
      r.level === 'high' || (!saved[r.ignoreKey] && !(r.pattern && saved[r.pattern.key])));
    const groups = groupRecords(visible);
    if (solveButton) solveButton.parentElement.hidden = !groups.some(g => g.section === 'review');
    decisionRoot.innerHTML = renderGroups(groups, escapeText, context, decisionRecords.length - visible.length);
    decisionRoot.querySelectorAll('.open-decision').forEach(b => {
      if (seen.has(b.dataset.group)) b.dataset.seen = 'true';
    });
    if (SESSION_ID) showSolved();
  }
  decisionRoot.addEventListener('click', function(e) {
    const ignore = e.target.closest('.ignore-record');
    if (ignore) {
      const record = decisionRecords.find(r => r.id === ignore.dataset.record);
      if (SESSION_ID && record && record.level !== 'high') {
        if (ignore.hasAttribute('data-pattern') && record.pattern) changeIgnore(record.pattern.key, record.pattern.label, true);
        else changeIgnore(record.ignoreKey, record.title, true);
      }
      return;
    }
  });
  decisionRoot.addEventListener('toggle', function (e) {
    const group = e.target;
    if (!group.matches('.decision')) return;
    if (!group.open) {
      const undo = group.querySelector('.group-undo');
      if (undo) undo.open = false;
      return;
    }
    // A print expansion must never count as reading a finding.
    if (printDetails?.includes(group)) return;
    const summary = group.querySelector('.open-decision');
    seen.add(summary.dataset.group);
    summary.dataset.seen = 'true';
    if (SESSION_ID) showSolved();
  }, true);
  // Ignored items move to the "Ignored" card at the bottom; counts and the overall impact
  // above are worked out again from what is left.
  var ignoredBox = document.getElementById('ignored');
  var changes = document.querySelector('.changes');
  function applyIgnores() {
    refreshDecisions();
    if (!ignoredBox) return;
    var list = ignoredBox.querySelector('ol');
    document.querySelectorAll('li.finding[data-key]').forEach(function (li) {
      if (!li.querySelector('.ignore')) return;
      var record = decisionRecords.find(r => r.id === li.id);
      var on = isIgnored(li.dataset.key) || Boolean(record?.pattern && isIgnored(record.pattern.key));
      if (!li.dataset.home) li.dataset.home = li.closest('.area').id;
      if (on && li.parentNode !== list) list.appendChild(li);
      if (!on && li.parentNode === list) document.getElementById(li.dataset.home).querySelector('ol.findings').appendChild(li);
      li.classList.toggle('is-ignored', on);
      var button = li.querySelector('.ignore');
      button.querySelector('span').textContent = on ? 'Stop ignoring' : 'Ignore';
      button.querySelector('use').setAttribute('href', on ? '#lucide-eye' : '#lucide-eye-off');
      button.title = on ? 'Show this again in every receipt and on the dashboard' : ${JSON.stringify(IGNORE_TIP)};
    });
    document.querySelectorAll('section.area').forEach(function (card) {
      var n = card.querySelectorAll('ol.findings > li').length;
      card.hidden = n === 0;
      var count = card.querySelector('.card-head .count');
      if (count) { count.textContent = n; count.setAttribute('aria-label', n + (n === 1 ? ' change' : ' changes')); }
    });
    changes.hidden = !changes.querySelector('.area:not([hidden])');
    var ignored = list.children.length;
    ignoredBox.hidden = ignored === 0;
    ignoredBox.querySelector('.count').textContent = ignored;
  }
  document.querySelectorAll('.ignore').forEach(function (button) {
    button.addEventListener('click', function () {
      var li = button.closest('li.finding');
      const record = decisionRecords.find(r => r.id === li.id);
      if (record?.pattern && isIgnored(record.pattern.key)) changeIgnore(record.pattern.key, record.pattern.label, false);
      else changeIgnore(li.dataset.key, li.dataset.title, !isIgnored(li.dataset.key));
    });
  });
  window.addEventListener('systrail-ignore-change', applyIgnores);
  applyIgnores();
  var FILE_NAME = ${JSON.stringify(fileName(meta, diff))};
  var MARKDOWN = ${markdown};

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      // Fallback for browsers that block the clipboard API on local files.
      var area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
  }
  // A short "done" state: the icon turns into a check, the label says what happened.
  function flash(button, text) {
    var before = button.innerHTML;
    button.classList.add('done');
    button.innerHTML = (button.classList.contains('icon') ? '<span class="sr">' : '<span>') + text + '</span>';
    setTimeout(function () { button.classList.remove('done'); button.innerHTML = before; }, 1500);
  }

  // Export buttons.
  document.getElementById('copy-md').addEventListener('click', async function () {
    await copyText(MARKDOWN);
    flash(this, 'Copied');
  });
  document.getElementById('download-json').addEventListener('click', function () {
    var text = document.getElementById('data').textContent;
    var link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    link.download = FILE_NAME + '.json';
    link.click();
    URL.revokeObjectURL(link.href);
  });
  var printDetails = [];
  window.addEventListener('beforeprint', function () {
    printDetails = Array.from(document.querySelectorAll('main details:not([open]):not(.group-undo)'));
    printDetails.forEach(function (d) { d.open = true; });
  });
  window.addEventListener('afterprint', function () {
    printDetails.forEach(function (d) { d.open = false; });
    printDetails = [];
  });
  document.getElementById('print').addEventListener('click', function () {
    // The browser suggests the page title as the PDF file name.
    var title = document.title;
    document.title = FILE_NAME;
    window.print();
    document.title = title;
  });

  // Light/dark switch, remembered in this browser.
  ${SETTINGS_SCRIPT}

  // Copy buttons: copy the command in the same undo box.
  document.addEventListener('click', async function (e) {
    var button = e.target.closest('.copy');
    if (!button) return;
    await copyText(button.closest('.cmd').querySelector('pre').textContent);
    flash(button, 'Copied');
  });

  // A link to a command opens the command list first, so the browser can scroll to it.
  function openFor(hash) {
    if (hash === '#timeline' || /^#(?:f-|cmd-)/.test(hash)) document.getElementById('raw-records')?.setAttribute('open', '');
    var section = hash === '#timeline' || /^#cmd-/.test(hash) ? 'timeline' : hash === '#no-automatic-undo' ? 'no-automatic-undo' : null;
    var details = section && document.getElementById(section);
    if (details) details.open = true;
    if (/^#f-/.test(hash)) {
      const target = document.getElementById(hash.slice(1));
      const ignored = target?.closest('#ignored');
      if (ignored) ignored.open = true;
    }
  }
  document.addEventListener('click', function (e) {
    var link = e.target.closest && e.target.closest('a[href^="#"]');
    if (link) openFor(link.getAttribute('href'));
  });
  window.addEventListener('hashchange', function () { openFor(location.hash); });
  openFor(location.hash);
</script>
</body>
</html>
`;
}
