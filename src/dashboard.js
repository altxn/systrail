// Dashboard: one static page, ~/.systrail/index.html, listing every session with search
// and filters. It is rebuilt after each session, so reloading the page shows the newest.
// No server: the data is written into the page itself.
//
// Tabs pick what to look at (to review, solved, all); rows are grouped by priority, and
// each row is one line: the most important change, then project, agent, date and the
// number of changes in fixed columns. Several rows can be marked solved at once.

import { createHash, randomUUID } from 'node:crypto';
import { readdir, readFile, writeFile, mkdir, open, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { systrailHome } from './session.js';
import { TITLES } from './present.js';
import { icon, sectionIcons } from './icons.js';
import { RECEIPT_VIEW, receiptDecisionModel, renderReceipt } from './receipt.js';
import { decisionGroups } from './decision-groups.js';
import { AGENT_BADGE_CSS, BADGE_TABLE } from './agents.js';
import { FOLDER, DECISION_CSS, BASE_CSS, BUTTON_CSS, THEME_CSS, DATE_CSS, DATE_SCRIPT, siteHeader, THEME_HEAD, SETTINGS_SCRIPT, SOLVED_CSS, SOLVED_SCRIPT, IGNORE_SCRIPT, CHECK_BOX } from './ui.js';
import { readCommands } from './activity.js';

// The dashboard is built on the computer it is opened on, so this matches the user's terminal.
const TERMINAL = { darwin: 'Terminal', linux: 'the terminal', win32: 'PowerShell' }[process.platform] ?? 'the terminal';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));
const lastPart = (path) => String(path ?? '').replace(/[\\/]+$/, '').split(/[\\/]/).pop();
// Sort buttons above the Changes and Priority columns: off (both arrows), most first, fewest first.
const SORT_ICONS = { off: icon('chevrons-up-down'), desc: icon('arrow-down'), asc: icon('arrow-up') };
const clip = (text, n) => { const t = String(text ?? ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// What a row needs from one session's receipt: the most important change and the areas.
function summarize(diff, meta) {
  const { model, records, reviewKey } = receiptDecisionModel(diff, meta);
  const groups = decisionGroups(records);
  const lead = groups.find(g => g.section === 'review') || groups.find(g => g.section === 'routine') || groups[0];
  const words = [];
  for (const f of model.findings) words.push(f.title, f.row.name, f.row.detail, f.row.group);
  for (const c of model.commands) words.push(c.command);
  // Keep the fields needed to regroup after a browser ignore, without embedding the scripts twice.
  const items = records.map(({ causeText, adminText, shellText, steps, ...record }) => ({
    ...record, steps: steps.map(step => ({ command: Boolean(step.command), does: step.does })),
  }));
  return {
    items,
    finding: lead?.title ?? '', reviewKey,
    areas: model.areas.map((a) => ({ name: TITLES[a.name] ?? a.name, count: a.findings.length })),
    risky: model.commands.filter((c) => c.risk).length,
    commands: model.commands.length,
    words: [...words, ...groups.map(g => g.title)],
  };
}

// One summary per session folder. A session with no diff yet has no end check: Systrail
// took the before-snapshot but not the after-snapshot.
export async function loadSessions(home = systrailHome()) {
  const root = join(home, 'sessions');
  let names = [];
  try {
    names = await readdir(root);
  } catch {
    return [];
  }
  const sessions = [];
  for (const id of names) {
    const dir = join(root, id);
    const meta = await readJson(join(dir, 'meta.json')).catch(() => null);
    if (!meta) continue;
    const diff = await readJson(join(dir, 'diff.json')).catch(() => null);
    const s = diff ? summarize(diff, meta) : { items: [], finding: '', areas: [], risky: 0, commands: 0, words: [] };
    // Without an end check, the newest logged command says when the agent was last active.
    const logged = diff ? [] : await readCommands(dir);
    const project = meta.cwd ?? meta.command ?? '';
    sessions.push({
      id,
      imported: Boolean(meta.importedAt),
      full: { id, meta, diff },
      agent: meta.agent ?? 'unknown',
      version: meta.agentVersion ?? '',
      model: meta.model ?? '',
      project,
      name: meta.cwd ? lastPart(meta.cwd) : clip(meta.command ?? '', 40),
      started: meta.startedAt ?? '',
      ended: diff?.after ?? null,
      lastActive: logged.length ? logged[logged.length - 1].time : null,
      total: diff ? s.items.length : null,
      reviewKey: s.reviewKey ?? '',
      finding: s.finding,
      items: s.items,
      risky: s.risky,
      warnings: (diff?.warnings ?? []).length,
      commands: diff ? s.commands : logged.length,
      areas: s.areas,
      text: [...s.words, ...logged.map((c) => c.command)].filter(Boolean).join(' ').toLowerCase(),
    });
  }
  sessions.sort((a, b) => String(b.started).localeCompare(String(a.started)));
  return sessions;
}

export function renderDashboard(sessions) {
  const data = JSON.stringify(sessions).replace(/</g, '\\u003c');
  const agents = [...new Set(sessions.map((s) => s.agent))].sort();
  const projects = [...new Set(sessions.map((s) => s.project).filter(Boolean))].sort();
  return `<!DOCTYPE html>
<html lang="en" data-default-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Systrail sessions</title>
<style>
  ${THEME_CSS}
  ${BASE_CSS}
  ${AGENT_BADGE_CSS}
  ${BUTTON_CSS}
  ${DATE_CSS}
  ${SOLVED_CSS}
  ${DECISION_CSS}
  :root { --bar-h: 53px; }
  [hidden] { display: none !important; }
  main { max-width: var(--page); margin: 0 auto; padding: 32px 16px; }
  .panel { margin-bottom: 16px; }
  .panel p + p, .panel pre + p { margin-top: 8px; }
  .panel pre { background: var(--code); padding: 12px; border-radius: 8px; overflow-x: auto; margin: 8px 0 0; }
  /* Top bar: logo, then search and filters, then the page's icon buttons. */
  .filters { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; }
  .filters .grow { position: relative; flex: 1 1 220px; min-width: 120px; }
  .filters label:not(.grow) { flex: 0 1 180px; min-width: 0; }
  .filters input, .filters select { font: inherit; font-size: 14px; height: 36px; width: 100%; padding: 0 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--card); color: var(--text); box-shadow: var(--shadow-xs); }
  .filters select { cursor: pointer; }
  .filters select option { background: var(--card); color: var(--text); }
  .filters .grow .ui-icon { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: var(--muted); pointer-events: none; }
  .filters .grow input { padding-inline-start: 34px; }
  .filters input::placeholder { color: var(--muted); opacity: 1; }
  .filters select:hover { background: var(--hover); }
  .filters input:focus-visible, .filters select:focus-visible { outline: 2px solid var(--ring); outline-offset: 0; border-color: var(--ring); }
  /* Above the list: which sessions to show, the bulk action, and counts per priority. */
  .toolbar-row { display: flex; align-items: center; gap: 12px; margin: 16px 0 4px; min-height: 36px; }
  .tabs { display: inline-grid; grid-auto-flow: column; gap: 2px; padding: 3px; border-radius: 10px; background: var(--code); flex: none; }
  .tabs button { font: inherit; font-size: 14px; font-weight: 500; height: 30px; padding: 0 12px; display: inline-flex; align-items: center; gap: 6px; border: 1px solid transparent; border-radius: 7px; background: transparent; color: var(--muted); cursor: pointer; }
  .tabs button:hover { color: var(--text); }
  .tabs button[aria-pressed="true"] { background: var(--bg); color: var(--text); border-color: var(--border); box-shadow: var(--shadow-sm); }
  .tabs .n { color: var(--muted); font-variant-numeric: tabular-nums; }
  .btn.small { min-height: 36px; height: 36px; padding: 0 12px; }
  .verdict-context { font-size: 16px; }
  .verdict-context a { color: var(--muted); text-underline-offset: 3px; }
  .list { border-bottom: 1px solid var(--border); }
  .cols, .row { display: grid; grid-template-columns: 24px minmax(0, 1fr) 146px 154px 100px 72px 30px; align-items: center; column-gap: 12px; padding: 0 8px 0 16px; }
  .facts { display: contents; }
  .cols { position: sticky; top: var(--bar-h); z-index: 5; height: 36px; background: var(--bg); border-bottom: 1px solid var(--border); font-size: 12px; font-weight: 500; color: var(--muted); }
  .cols .r, .row .when, .row .n { text-align: right; justify-self: end; }
  .sorter { font: inherit; letter-spacing: inherit; text-transform: inherit; color: inherit; justify-self: end; display: inline-flex; align-items: center; gap: 4px; height: 32px; margin-right: -6px; padding: 0 6px; border: 0; border-radius: 6px; background: transparent; cursor: pointer; }
  .sorter:hover, .sorter[aria-pressed="true"] { color: var(--text); background: var(--ghost); }
  .sorter svg { width: 14px; height: 14px; }
  ol.rows { list-style: none; margin: 0; padding: 0; }
  .grp { display: flex; align-items: baseline; gap: 8px; padding: 16px 0 8px; border-bottom: 1px solid var(--border); color: var(--title); font-size: 20px; font-weight: 550; line-height: 1.35; }
  .grp .n, .session-fold summary .n { color: var(--muted); font-size: 13px; font-weight: 400; }
  .session-fold summary { padding: 10px 0; cursor: pointer; font-size: 14px; }
  .session-fold ol { list-style: none; margin: 0; padding: 0; }
  .session-fold .session-fold > summary { padding-left: 20px; color: var(--muted); }
  .row { position: relative; min-height: 48px; border-bottom: 1px solid var(--border); }
  .rows > li:last-child { border-bottom: 0; }
  .row:has(a.open):hover { background: var(--hover); }
  .row.picked, .row.picked:hover { background: var(--ghost); }
  .pick { position: relative; z-index: 1; display: flex; align-items: center; justify-content: center; width: 36px; height: 36px; margin-left: -6px; cursor: pointer; }
  .pick input { width: 16px; height: 16px; margin: 0; accent-color: var(--text); cursor: pointer; }
  .row .t { min-width: 0; padding: 9px 0; }
  .row .proj { border: 0; padding: 0; font-weight: 500; }
  .row h3 { display: inline; text-wrap: wrap; }
  .session-context { display: block; color: var(--muted); font-size: 13px; margin-top: 2px; }
  .priority { margin-left: 6px; color: var(--muted); font-size: 11px; white-space: nowrap; }
  .priority i { display:inline-block; width:5px; height:5px; margin-right:4px; border-radius:50%; background:var(--high); vertical-align:2px; }
  .row h3 { min-width: 0; font-size: 16px; font-weight: 500; white-space: normal; overflow-wrap: anywhere; }
  .row h3.quiet, .row.solved h3 { font-weight: 400; color: var(--muted); }
  .row .t .badge { margin-left: 6px; }
  a.open { color: inherit; text-decoration: none; }
  a.open::after { content: ""; position: absolute; inset: 0; }
  a.open:focus-visible { outline: none; }
  a.open:focus-visible::after { outline: 2px solid var(--ring); outline-offset: -2px; }
  .agent span:last-child { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .agent { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 14px; color: var(--muted); white-space: nowrap; }
  .agent .agent-badge { width: 20px; min-width: 20px; height: 20px; padding: 0; font-size: 11px; margin: 0; }
  .when { font-size: 14px; color: var(--muted); white-space: nowrap; }
  .row .n { font-size: 16px; font-weight: 500; font-variant-numeric: tabular-nums; }
  .row .n.zero { font-weight: 400; color: var(--muted); }
  .row .solve { position: relative; z-index: 1; width: 36px; height: 36px; min-height: 36px; }
  .empty { padding: 24px; }
  .empty p { margin-top: 8px; color: var(--muted); max-width: 70ch; }
  .empty .btn { margin-top: 16px; }
  #undo-summary { margin: 24px 0; scroll-margin-top: calc(var(--bar-h) + 8px); }
  #undo-summary h2 { font-size: 20px; font-weight: 550; margin-bottom: 10px; }
  #undo-summary ul { margin: 0; padding: 0; list-style: none; }
  #undo-summary li { padding: 8px 0; display: grid; grid-template-columns: minmax(140px, 24%) 1fr; gap: 16px; border-top: 1px solid var(--border); font-size: 14px; }
  #undo-summary li span { color: var(--muted); }
  /* Less room: the agent shows as its letter badge only. */
  @media (max-width: 920px) {
    .cols, .row { grid-template-columns: 24px minmax(0, 1fr) 160px 28px 104px 96px 36px; }
    .agent span:last-child { display: none; }
    .cols .facts > span:nth-child(2) { visibility: hidden; }
  }
  /* Narrow windows: the filters get their own row in the bar, and the bar stops sticking. */
  @media (max-width: 900px) {
    .cols { top: 0; }
    .grp { scroll-margin-top: 40px; }
  }
  /* Phones: project, agent and date move to a second line under the title. */
  @media (max-width: 680px) {
    .filters { flex-wrap: wrap; }
    .filters .grow { flex-basis: 100%; }
    .filters label:not(.grow) { flex: 1 1 0; }
    .toolbar-row { flex-wrap: wrap; }
    .cols, .row { grid-template-columns: 24px minmax(0, 1fr) auto 36px; }
    .cols .facts { display: none; }
    .row { padding-top: 8px; padding-bottom: 8px; row-gap: 4px; grid-template-areas: "pick t n solve" ". facts facts facts"; }
    .row > :nth-child(1) { grid-area: pick; }
    .row > :nth-child(2) { grid-area: t; }
    .row > :nth-child(4) { grid-area: n; }
    .row > :nth-child(5) { grid-area: solve; }
    .row .facts { display: flex; align-items: center; gap: 8px; grid-area: facts; min-width: 0; }
    .row h3 { white-space: normal; text-wrap: pretty; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-height: 1.4; }
    .row .when { margin-left: auto; }
    .proj { min-width: 0; }
  }
</style>
${THEME_HEAD}
</head>
<body>
${siteHeader({ dashboardHref: "./index.html", content: `<div class="filters" role="search">
    <label class="grow">${icon('search')}<span class="sr">Search</span><input type="search" id="q" placeholder="Search"></label>
    <label><span class="sr">Agent</span><select id="agent"><option value="">All agents</option>${agents.map((a) => `<option>${esc(a)}</option>`).join('')}</select></label>
    <label><span class="sr">Project</span><select id="project"><option value="">All projects</option>${projects.map((p) => `<option value="${esc(p)}">${esc(lastPart(p) || p)}</option>`).join('')}</select></label>
  </div>`, actions: `<button type="button" class="btn icon ghost" id="refresh" title="Load new sessions" aria-label="Load new sessions">${icon('refresh-cw')}<span class="sr">Load new sessions</span></button>`, menuLabel: "Files", menuItems: `<button type="button" class="btn ghost" id="export">${icon('download')}Export shown (.json)</button>
    <button type="button" class="btn ghost" id="import" aria-expanded="false" aria-controls="import-help">${icon('upload')}Import sessions</button>` })}
<main>
<header class="verdict"><h1 id="verdict"></h1><p class="verdict-context" id="verdict-context"></p></header>
<div class="card panel" id="import-help" hidden>
  <p>This page is a plain file and cannot save anything, so importing is done from ${TERMINAL}. Run this, pick the exported file, then reload this page:</p>
  <pre>systrail import</pre>
  <p class="meta">If ${TERMINAL} says "systrail" is not found, run <code>npm install -g .</code> once in the Systrail folder.</p>
</div>
<div class="toolbar-row">
  <div class="tabs" role="group" aria-label="Show">
    <button type="button" data-tab="review" aria-pressed="true">Unreviewed <span class="n"></span></button>
    <button type="button" data-tab="solved" aria-pressed="false">Reviewed <span class="n"></span></button>
    <button type="button" data-tab="all" aria-pressed="false">All <span class="n"></span></button>
  </div>
  <button type="button" class="btn small" id="bulk" hidden></button>
  <p class="sr" id="stats" aria-live="polite"></p>
</div>
<div class="list" id="table">
  <div class="cols">
    <label class="pick"><input type="checkbox" id="pick-all"><span class="sr">Select sessions eligible for a review mark</span></label>
    <span>Session</span>
    <span class="facts"><span>Project</span><span>Agent</span><span class="r">Date</span></span>
    <button type="button" class="sorter" id="sort" aria-pressed="false">Changes</button>
    <span></span>
  </div>
  <ol class="rows" id="list"></ol>
</div>
<section id="undo-summary" hidden><h2>${sectionIcons.unavailable}No automatic undo</h2><ul></ul></section>
<div id="empty"></div>
<footer>Read-only and local.</footer>
</main>
<script>
  var SESSIONS = ${data};
  var ICONS = ${JSON.stringify({ check: icon('check'), solve: CHECK_BOX, folder: FOLDER, warn: icon('triangle-alert') })};
  var sectionIcons = ${JSON.stringify(sectionIcons)};
  var BADGES = ${JSON.stringify(BADGE_TABLE)};
  var HOUR = 3600 * 1000;
  var shown = [], tab = 'review', picked = {};
  var $ = function (id) { return document.getElementById(id); };
  var esc = ${esc.toString()};
  function badge(agent) {
    var b = BADGES[agent] || { text: (String(agent || '?').trim()[0] || '?').toUpperCase(), bg: '#5b6472', fg: '#ffffff' };
    return '<span class="agent-badge" style="background:' + b.bg + ';color:' + b.fg + '" aria-hidden="true">' + esc(b.text) + '</span>';
  }
  ${DATE_SCRIPT}
  function ago(iso) {
    var ms = Date.now() - new Date(iso).getTime();
    if (isNaN(ms)) return '';
    if (ms < HOUR) return Math.max(1, Math.round(ms / 60000)) + ' min ago';
    if (ms < 48 * HOUR) return Math.round(ms / HOUR) + ' h ago';
    return Math.round(ms / (24 * HOUR)) + ' days ago';
  }
  ${SOLVED_SCRIPT}
  ${IGNORE_SCRIPT}
  var decisionGroups = ${decisionGroups.toString()};
  var views = new Map();
  var ignoredKeys = {};
  function view(s) {
    if (views.has(s)) return views.get(s);
    var items = s.items || [];
    var left = items.filter(i => i.level === 'high' || (!ignoredKeys[i.ignoreKey] && !(i.pattern && ignoredKeys[i.pattern.key])));
    var groups = decisionGroups(left);
    var review = groups.filter(g => g.section === 'review');
    var routine = groups.filter(g => g.section === 'routine');
    var lead = review[0] || routine[0] || groups[0];
    var v = {
      total: s.total === null ? null : left.length, ignored: items.length - left.length,
      finding: lead ? lead.title : '', review: review.length, routine: routine, highest: review[0]?.level,
      missing: review.filter(g => g.unavailable.length),
      bucket: s.total === null ? 'open' : !lead ? 'none' : lead.section,
    };
    views.set(s, v);
    return v;
  }
  function group(s) { var t = view(s).total; return t === null ? 'open' : t ? 'changes' : 'none'; }
  function bucket(s) { return view(s).bucket; }
  function reviewKey(s) { return s.id + '#review-' + s.reviewKey; }
  function reviewed(s) { return isSolved(s.id) && isSolved(reviewKey(s)); }
  function canMark(s) { return group(s) === 'changes' && view(s).review > 0 && reviewed(s); }
  function mark(s, on) { if (canMark(s)) { setSolved(reviewKey(s), on); setSolved(s.id, on); } }
  var GROUPS = [['review', 'Needs review'], ['routine', 'Likely routine'], ['other', 'Other observations'], ['none', 'No changes'], ['open', 'No end check']];
  function inTab(s, t) {
    if (t === 'all') return true;
    if (group(s) !== 'changes' || !view(s).review) return false;
    return t === 'solved' ? reviewed(s) : !reviewed(s);
  }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

  // No end check: say what Systrail knows, and only that.
  function openText(s) {
    var last = s.lastActive || s.started;
    var recent = Date.now() - new Date(last).getTime() < 2 * HOUR;
    var when = s.lastActive ? ', last command ' + ago(s.lastActive) : '';
    return recent
      ? ['May still be running' + when, 'The receipt comes when the agent stops.']
      : ['No receipt' + when, 'Systrail never took the after-snapshot, for example because the agent was closed first.'];
  }

  function receiptUrl(s) { return 'sessions/' + encodeURIComponent(s.id) + '/' + (s.archiveView ? 'receipt-review.html' : 'receipt.html'); }
  function row(s) {
    var g = group(s), v = view(s), b = bucket(s);
    var solved = g === 'changes' && reviewed(s);
    var tags = (v.ignored ? '<span class="badge" title="Changes you chose to ignore. They still show under Ignored in the receipt.">' + v.ignored + ' ignored</span>' : '') +
      (s.warnings ? '<span class="badge warn" title="The receipt may be unreliable. Open it to see why.">' + ICONS.warn + '<span class="sr">Receipt may be unreliable</span></span>' : '');
    var text, tip, quiet = g !== 'changes';
    if (g === 'changes') { text = v.finding; tip = v.finding; }
    else if (g === 'none') { text = v.ignored ? 'Only ignored changes' : 'No changes detected'; tip = text; }
    else { var o = openText(s); text = o[0]; tip = o[0] + '. ' + o[1]; }
    var title = esc(text);
    // The title link covers the whole row; the boxes on either side sit above it.
    if (g !== 'open') title = '<a class="open" href="' + receiptUrl(s) + '">' + title + '</a>';
    var who = s.agent + (s.version ? ' ' + s.version : '') + (s.imported ? ' (imported)' : '');
    var count = g === 'open'
      ? '<span class="n zero" title="Not known: Systrail has no end check for this session">?</span>'
      : '<span class="n' + (v.total ? '' : ' zero') + '">' + v.total + '<span class="sr"> ' + (v.total === 1 ? 'change' : 'changes') + '</span></span>';
    var label = solved ? 'Clear reviewed status' : 'Mark reviewed';
    var pick = canMark(s)
      ? '<label class="pick"><input type="checkbox" data-id="' + esc(s.id) + '"' + (picked[s.id] ? ' checked' : '') + '><span class="sr">Select ' + esc(text) + '</span></label>'
      : '<span></span>';
    var solve = canMark(s)
      ? '<button type="button" class="btn icon ghost box-btn solve" data-id="' + esc(s.id) + '" aria-pressed="' + solved + '" title="' + label + '" aria-label="' + label + '">' + ICONS.solve + '</button>'
      : '<span></span>';
    var context = [];
    if (v.review > 1) context.push(plural(v.review, 'finding') + ' to review');
    if (v.review && v.routine.length) context.push(v.routine[0].title);
    var detail = context.length ? '<small class="session-context">' + esc(context.join(' · ')) + '</small>' : '';
    var priority = v.highest === 'high' ? '<span class="priority"><i></i>High</span>' : '';
    return '<li class="row ' + b + (solved ? ' solved' : '') + (picked[s.id] ? ' picked' : '') + '">' + pick +
      '<div class="t"><h3' + (quiet ? ' class="quiet"' : '') + ' title="' + esc(tip) + '">' + title + '</h3>' + priority + tags + detail + '</div>' +
      '<span class="facts"><span class="proj" title="' + esc(s.project) + '">' + ICONS.folder + '<span>' + esc(s.name || s.project || 'Unknown') + '</span></span>' +
      '<span class="agent" title="' + esc(who) + '">' + badge(s.agent) + '<span>' + esc(who) + '</span></span>' +
      '<time class="when" datetime="' + esc(s.started) + '" title="' + esc(formatTime(s.started, 'datetime')) + '">' + esc(formatTime(s.started, 'short')) + '</time></span>' +
      count + solve + '</li>';
  }

  // Sorting by the number of changes inside each group: off (newest first), most first,
  // fewest first; remembered in this browser.
  var SORT_KEY = 'systrail-sort', SORT_ICONS = ${JSON.stringify(SORT_ICONS)};
  var sort = (function () { try { var v = JSON.parse(localStorage.getItem(SORT_KEY) || 'null'); return v && v.key === 'changes' && (v.dir === 'desc' || v.dir === 'asc') ? v.dir : null; } catch (e) { return null; } })();
  function sorted(list) {
    if (!sort) return list;
    return list.slice().sort(function (a, b) {
      var x = view(a).total, y = view(b).total;
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
      return sort === 'desc' ? y - x : x - y;
    });
  }
  function showSort() {
    var button = $('sort');
    var next = !sort ? 'most changes first' : sort === 'desc' ? 'fewest changes first' : 'default order';
    var now = !sort ? 'Sort by changes' : 'Sorted: ' + (sort === 'desc' ? 'most' : 'fewest') + ' changes first';
    button.innerHTML = 'Changes' + SORT_ICONS[sort || 'off'];
    button.setAttribute('aria-pressed', String(Boolean(sort)));
    button.setAttribute('aria-label', now + '. Click for ' + next + '.');
    button.title = now + '. Click for ' + next + '.';
  }
  $('sort').addEventListener('click', function () {
    sort = !sort ? 'desc' : sort === 'desc' ? 'asc' : null;
    try { if (sort) localStorage.setItem(SORT_KEY, JSON.stringify({ key: 'changes', dir: sort })); else localStorage.removeItem(SORT_KEY); } catch (e) {}
    render();
  });

  function pickedIds() { return shown.filter(function (s) { return picked[s.id] && canMark(s); }).map(function (s) { return s.id; }); }
  function showBulk() {
    var ids = pickedIds(), bulk = $('bulk'), all = $('pick-all');
    var pickable = shown.filter(canMark);
    all.checked = pickable.length > 0 && ids.length === pickable.length;
    all.indeterminate = ids.length > 0 && ids.length < pickable.length;
    all.disabled = !pickable.length;
    bulk.hidden = !ids.length;
    var undo = ids.length && shown.filter(s => picked[s.id]).every(reviewed);
    bulk.dataset.undo = undo ? '1' : '';
    bulk.textContent = undo ? 'Clear reviewed status (' + ids.length + ')' : 'Mark reviewed (' + ids.length + ')';
    document.querySelectorAll('.rows .pick input').forEach(function (box) { box.closest('.row').classList.toggle('picked', box.checked); });
  }

  function render() {
    var openFolds = new Set(Array.from(document.querySelectorAll('.session-fold[open]'), d => d.dataset.fold));
    views.clear(); ignoredKeys = ignoreMap();
    showSort();
    var q = $('q').value.trim().toLowerCase();
    var agent = $('agent').value, project = $('project').value;
    // Search, agent and project narrow the list; the tabs then pick from it.
    var matching = SESSIONS.filter(function (s) {
      if (agent && s.agent !== agent) return false;
      if (project && s.project !== project) return false;
      if (q && (s.text + ' ' + s.project + ' ' + s.agent + ' ' + s.finding).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    document.querySelectorAll('.tabs button').forEach(function (button) {
      var t = button.dataset.tab;
      button.setAttribute('aria-pressed', String(t === tab));
      button.querySelector('.n').textContent = matching.filter(function (s) { return inTab(s, t); }).length;
    });
    shown = matching.filter(function (s) { return inTab(s, tab); });
    var keep = {};
    shown.forEach(function (s) { if (picked[s.id] && canMark(s)) keep[s.id] = true; });
    picked = keep;
    var narrowed = q || agent || project;
    $('stats').textContent = 'Showing ' + shown.length + ' of ' + plural(narrowed ? matching.length : SESSIONS.length, 'session') + (narrowed ? ' that match' : '');
    var pending = shown.filter(s => bucket(s) === 'review' && !reviewed(s));
    var title = pending.length ? plural(pending.length, 'session') + (pending.length === 1 ? ' needs' : ' need') + ' a look.' : 'No sessions need a closer look.';
    if (tab === 'solved') title = plural(shown.length, 'reviewed session') + '.';
    if (!matching.length) title = SESSIONS.length ? 'No matching sessions.' : 'No sessions yet.';
    $('verdict').textContent = title;
    var missing = shown.filter(s => view(s).missing.length);
    var summary = [plural(shown.length, 'session') + ' shown'];
    var routine = shown.filter(s => view(s).routine.length);
    if (routine.length) summary.push(plural(routine.length, 'session') + ' with likely routine changes');
    $('verdict-context').textContent = summary.join(' · ');
    if (missing.length) {
      var link = document.createElement('a');
      link.href = '#undo-summary'; link.textContent = 'No automatic undo in ' + plural(missing.length, 'session');
      $('verdict-context').append(' · ', link);
    }
    function fold(key, label, rows) {
      return '<li><details class="session-fold" data-fold="' + esc(key) + '"' + (openFolds.has(key) ? ' open' : '') +
        '><summary>' + label + '</summary><ol>' + rows + '</ol></details></li>';
    }
    function observationRows(list) {
      var repeated = new Map();
      list.forEach(function(s) {
        var key = reviewed(s) + ':' + s.reviewKey;
        if (!repeated.has(key)) repeated.set(key, []);
        repeated.get(key).push(s);
      });
      return Array.from(repeated, ([key, sessions]) => sessions.length === 1 ? row(sessions[0]) :
        fold('repeat-' + key, esc(view(sessions[0]).finding) + ' · ' + plural(sessions.length, 'session'), sessions.map(row).join(''))).join('');
    }
    var html = '';
    GROUPS.forEach(function (gr) {
      var list = sorted(shown.filter(function (s) { return bucket(s) === gr[0]; }));
      if (!list.length) return;
      var name = gr[0] === 'review' && tab === 'solved' ? 'Reviewed findings' : gr[1];
      var label = (sectionIcons[gr[0]] || '') + name + ' <span class="n">' + list.length + '</span>';
      if (['other', 'none', 'open'].includes(gr[0])) {
        html += fold(gr[0], label, gr[0] === 'other' ? observationRows(list) : list.map(row).join(''));
        return;
      }
      if (gr[0] === 'review' && !sort) {
        var rank = ['high', 'medium', 'low'];
        list = list.slice().sort((a,b) => rank.indexOf(view(a).highest) - rank.indexOf(view(b).highest));
      }
      html += '<li class="grp" id="g-' + gr[0] + '">' + label + '</li>' + list.slice(0,5).map(row).join('');
      if (list.length > 5) html += fold(gr[0] + '-more', 'Show ' + (list.length - 5) + (list.length === 6 ? ' more session' : ' more sessions'), list.slice(5).map(row).join(''));
    });
    var undo = $('undo-summary');
    undo.hidden = !missing.length;
    undo.querySelector('ul').innerHTML = missing.map(function(s) {
      var names = view(s).missing.map(g => esc(g.unavailableTitle) + ' (' + g.unavailable.length + ')');
      var url = receiptUrl(s) + '#no-automatic-undo';
      return '<li><a href="' + url + '">' + esc(s.name || s.agent) + ' · ' + esc(formatTime(s.started, 'short')) + '</a><span>' + names.join(' · ') + '</span></li>';
    }).join('');
    $('list').innerHTML = html;
    $('table').hidden = !shown.length;
    var empty = '';
    if (!SESSIONS.length) {
      empty = '<div class="card empty"><h2>No sessions yet</h2><p>Systrail makes a receipt each time your agent works with its hooks installed. Run <code>systrail install</code>, give your agent a task, then reload this page.</p></div>';
    } else if (!shown.length && !narrowed && tab === 'review') {
      empty = '<div class="card empty"><h2>Nothing to review</h2><p>All sessions with recorded changes have been reviewed. New ones show up here.</p><button type="button" class="btn" id="reset">Show all sessions</button></div>';
    } else if (!shown.length) {
      empty = '<div class="card empty"><h2>No sessions match</h2><p>Nothing in this list fits the search and filters above.</p><button type="button" class="btn" id="reset">Show all sessions</button></div>';
    }
    $('empty').innerHTML = empty;
    var reset = $('reset');
    if (reset) reset.addEventListener('click', function () { $('q').value = ''; $('agent').value = ''; $('project').value = ''; tab = 'all'; render(); });
    showBulk();
  }
  ['q', 'agent', 'project'].forEach(function (id) { $(id).addEventListener('input', render); });
  document.querySelectorAll('.tabs button').forEach(function (button) {
    button.addEventListener('click', function () { tab = button.dataset.tab; picked = {}; render(); });
  });
  $('list').addEventListener('click', function (e) {
    var button = e.target.closest && e.target.closest('.solve');
    if (!button) return;
    var session = shown.find(s => s.id === button.dataset.id);
    if (session) mark(session, !reviewed(session));
    render();
  });
  $('list').addEventListener('change', function (e) {
    if (!e.target.matches('.pick input')) return;
    if (e.target.checked) picked[e.target.dataset.id] = true; else delete picked[e.target.dataset.id];
    showBulk();
  });
  $('pick-all').addEventListener('change', function () {
    var on = this.checked;
    picked = {};
    if (on) shown.forEach(function (s) { if (canMark(s)) picked[s.id] = true; });
    document.querySelectorAll('.rows .pick input').forEach(function (box) { box.checked = on; });
    showBulk();
  });
  $('bulk').addEventListener('click', function () {
    var undo = this.dataset.undo === '1';
    shown.filter(s => picked[s.id]).forEach(s => mark(s, !undo));
    picked = {};
    render();
  });
  // A receipt marked solved in another tab updates this list.
  window.addEventListener('systrail-ignore-change', render);
  window.addEventListener('storage', function (e) { if (e.key === SOLVED_KEY || e.key === null) render(); });
  // The column header sticks under the top bar, so it needs the bar's height.
  function barHeight() { document.documentElement.style.setProperty('--bar-h', document.querySelector('.bar').offsetHeight + 'px'); }
  window.addEventListener('resize', barHeight);
  barHeight();

  // Export the sessions currently shown (after search, filters and tab) as one JSON file.
  $('export').addEventListener('click', function () {
    var bundle = { format: 'systrail-export', version: 1, exportedAt: new Date().toISOString(),
      sessions: shown.map(function (s) { return s.full; }) };
    var link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' }));
    link.download = 'systrail-sessions.json';
    link.click();
    URL.revokeObjectURL(link.href);
  });
  $('import').addEventListener('click', function () {
    var help = $('import-help');
    help.hidden = !help.hidden;
    this.setAttribute('aria-expanded', String(!help.hidden));
  });

  ${SETTINGS_SCRIPT}
  setupDates(render);

  // New sessions without reloading the page: Systrail rewrites sessions.js next to this
  // page after every session. A plain script tag may load a local file, which fetch() may
  // not, so the newest list is read by adding the script again.
  function fillSelect(id, values, label) {
    var select = $(id), keep = select.value;
    select.innerHTML = '<option value="">' + label + '</option>' + values.map(function (v) {
      return '<option value="' + esc(v) + '">' + esc(id === 'project' ? (v.replace(/[\\\\/]+$/, '').split(/[\\\\/]/).pop() || v) : v) + '</option>';
    }).join('');
    select.value = values.indexOf(keep) >= 0 ? keep : '';
  }
  function unique(key) {
    var seen = {};
    SESSIONS.forEach(function (s) { if (s[key]) seen[s[key]] = true; });
    return Object.keys(seen).sort();
  }
  function refresh(button) {
    var tag = document.createElement('script');
    tag.src = 'sessions.js?t=' + Date.now();
    tag.onload = function () {
      tag.remove();
      if (!window.SYSTRAIL_SESSIONS) return;
      if (window.SYSTRAIL_SESSIONS.some(s => s.total !== null && !s.reviewKey)) { location.reload(); return; }
      var before = SESSIONS.length;
      SESSIONS = window.SYSTRAIL_SESSIONS;
      fillSelect('agent', unique('agent'), 'All agents');
      fillSelect('project', unique('project'), 'All projects');
      render();
      if (button) flash(button, SESSIONS.length > before ? 'Loaded ' + (SESSIONS.length - before) + ' new' : 'Up to date');
    };
    tag.onerror = function () { tag.remove(); location.reload(); };
    document.head.appendChild(tag);
  }
  function flash(button, text) {
    var before = button.innerHTML;
    button.classList.add('done');
    button.title = text;
    button.innerHTML = ICONS.check + '<span class="sr">' + esc(text) + '</span>';
    setTimeout(function () { button.classList.remove('done'); button.innerHTML = before; button.title = 'Load new sessions'; }, 1500);
  }
  $('refresh').addEventListener('click', function () { refresh(this); });
  // Coming back to the tab after a session also picks up the new receipt.
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
  render();
</script>
</body>
</html>
`;
}

// Historical receipts predate review groups. Give them a current view alongside the
// archived HTML so its review control and links work without changing the saved report.
async function headerOf(file) {
  let handle;
  try {
    handle = await open(file, 'r');
    const buffer = Buffer.alloc(512);
    const { bytesRead } = await handle.read(buffer);
    return buffer.toString('utf8', 0, bytesRead);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return '';
  } finally {
    await handle?.close();
  }
}

async function prepareReceipt(home, session) {
  if (!session.full.diff) return;
  const dir = join(home, 'sessions', session.id);
  if ((await headerOf(join(dir, 'receipt.html'))).includes(`name="systrail-view" content="${RECEIPT_VIEW}"`)) return;
  session.archiveView = true;
  const file = join(dir, 'receipt-review.html');
  const version = createHash('sha256').update(JSON.stringify(session.full)).digest('hex');
  const stamp = '<!-- ' + RECEIPT_VIEW + ' ' + version + ' -->';
  if ((await headerOf(file)).includes(stamp)) return;
  const html = renderReceipt(session.full.diff, { ...session.full.meta, id: session.id });
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temporary, html.replace('<!DOCTYPE html>', '<!DOCTYPE html>\n' + stamp));
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function writeDashboard(home = systrailHome()) {
  await mkdir(home, { recursive: true });
  const file = join(home, 'index.html');
  const sessions = await loadSessions(home);
  for (const session of sessions) await prepareReceipt(home, session);
  await writeFile(file, renderDashboard(sessions));
  // Read by the page's refresh button, so it can show new sessions without a reload.
  await writeFile(join(home, 'sessions.js'), `window.SYSTRAIL_SESSIONS = ${JSON.stringify(sessions).replace(/</g, '\\u003c')};\n`);
  return file;
}
