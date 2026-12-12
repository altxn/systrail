import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { example } from '../scripts/verdict-examples.mjs';
import { RECEIPT_VIEW, receiptDecisionModel, renderReceipt } from '../src/receipt.js';
import { decisionGroups } from '../src/decision-groups.js';
import { decisionView } from '../src/decision-view.js';
import { receiptVerdict } from '../src/verdict.js';
import { writeDashboard } from '../src/dashboard.js';

const meta = { id: 'test', agent: 'Codex' };
const change = (name, from, to) => ({ added: [], removed: [], changed: [{ name, from, to }] });
const dated = (collectors) => ({ before: '2026-12-01', after: '2026-12-02', collectors });
const markup = diff => renderReceipt(diff, meta).split('<main>')[1].split('</main>')[0];
const verdict = diff => markup(diff).split('</header>')[0];
const testContext = { checks: 20, skipped: 0, canIgnore: true };

test('one group is one finding, including the four Defender records, with 67 records reconciled', () => {
  const { diff } = example();
  const { records } = receiptDecisionModel(diff, meta);
  const groups = decisionGroups(records);
  const result = receiptVerdict(groups, testContext);
  assert.deepEqual(result.counts.map(c => c.n), [6, 56, 5]);
  assert.equal(result.review.length, 3);
  assert.equal(result.total, records.length);
  const html = markup(diff);
  const summary = verdict(diff);
  assert.deepEqual(summary.replace(/<[^>]*>/g, ' ').match(/\d+/g), ['3', '1', '67', '6', '56', '5']);
  assert.doesNotMatch(summary, /\d+\s*\+\s*\d+/);
  assert.match(html, /data-state="attention"/);
  assert.match(html, /3 things to check/);
  assert.match(html, /set to start automatically\. The cause is unknown\./);
  assert.match(html, /1 check was skipped/);
  assert.doesNotMatch(verdict(diff), /#lucide-check/);
  const positions = ['class="verdict"', '<h2>Needs review', '<h2>Remaining changes', '<h2>Session details', '<h2>Check coverage', '<h2>Local storage', 'id="raw-records"'].map(s => html.indexOf(s));
  assert.ok(positions.every((n, i) => n > (positions[i - 1] ?? -1)));
  assert.match(html, /<details class="other"><summary>Likely routine/);
  assert.match(html, /<details class="group-undo"><summary>Show undo/);
  assert.match(html, /Systrail never runs this for you/);
  assert.doesNotMatch(html, /class="open-undo"/);
});

test('only a complete, unchanged session gets the green check', () => {
  const { diff } = example(false);
  assert.match(verdict(diff), /data-state="clean"[\s\S]*#lucide-check/);
  assert.doesNotMatch(markup(diff), /id="solve"|class="distribution"/);
  for (const input of [
    { ...diff, warnings: ['The before snapshot changed.'] },
    { ...diff, after: undefined },
    { ...diff, before: null },
    { ...diff, totalChanges: 2 },
    dated({}),
    dated({ npm: { skipped: true, reason: 'missing' } }),
    { ...diff, collectors: { ...diff.collectors, npm: { skipped: true } } },
  ]) {
    assert.match(verdict(input), /data-state="attention"/);
    assert.doesNotMatch(verdict(input), /#lucide-check|No changes detected|\bsafe\b/i);
  }
});

test('a flagged command with no snapshot changes has a neutral marker and a link to the log', () => {
  const { diff } = example(false);
  diff.commands = [{ time: diff.before, command: 'npm install -g example' }];
  const head = verdict(diff);
  assert.match(head, /data-state="neutral"/);
  assert.match(head, /href="#timeline"/);
  assert.doesNotMatch(head, /#lucide-check/);
  assert.match(markup(diff), /id="timeline"/);
  assert.doesNotMatch(markup(diff), /changed the system/);
});

test('ignored changes stay in the distribution, including an all-ignored receipt', () => {
  const { records } = receiptDecisionModel(example().diff, meta);
  const visible = records.filter(r => r.area !== 'winget');
  const html = decisionView(decisionGroups(visible), String, testContext, 2);
  assert.deepEqual(html.split('</header>')[0].replace(/<[^>]*>/g, ' ').match(/\d+/g), ['3', '67', '6', '56', '3', '2']);
  assert.match(html, /Manage ignored records/);
  const result = receiptVerdict([], testContext, 2);
  assert.equal(result.heading, 'Only ignored changes');
  assert.equal(result.state, 'neutral');
  assert.equal(result.total, 2);
});

test('high impact is explicit and a command match is evidence, never proof of cause', () => {
  const diff = dated({ services: change('TrustedInstaller', 'Automatic', 'Manual') });
  diff.commands = [{ time: diff.before, command: 'Set-Service TrustedInstaller -StartupType Manual' }];
  const html = markup(diff);
  assert.match(html, /1 thing to check/);
  assert.match(html, /start on demand/);
  assert.match(html, /command matches, but the cause is unconfirmed/);
  assert.match(html, /High impact/);
  assert.doesNotMatch(html, /class="ignore-record"|data-pattern/);
  const off = dated({ defender: change('Real-time protection','on','off') });
  assert.match(verdict(off), /Real-time virus protection was turned off/);
});

test('file tool evidence is distinguished from a command match and from unknown cause', () => {
  const diff = dated({ agentconfig: { 'Claude Code · settings': change('permissions.defaultMode', 'default', 'bypassPermissions') },
    files: { written: ['/home/example/.claude/settings.json'] } });
  assert.match(verdict(diff), /agent wrote a matching file/);
  delete diff.collectors.agentconfig;
  assert.match(verdict(diff), /agent’s file tool recorded the write/);
});

test('the first five review groups are visible, later ones remain part of review', () => {
  const diff = dated(Object.fromEntries(Array.from({ length: 7 }, (_, i) => ['area-' + i, change('item-' + i, 'old', 'new')])));
  const html = markup(diff);
  const [visible, more] = html.split('<details class="more-review">');
  assert.match(visible, /7 things to check/);
  assert.equal(visible.match(/data-review="true"/g).length, 5);
  assert.equal(more.match(/data-review="true"/g).length, 2);
});

test('an older saved receipt stays intact and gains the current view alongside it', async t => {
  const home = await mkdtemp(join(tmpdir(), 'verdict-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const dir = join(home, 'sessions', meta.id);
  await mkdir(dir, { recursive: true });
  const original = '<meta name="systrail-view" content="decision-table-v7"><p>Old view</p>';
  await writeFile(join(dir, 'receipt.html'), original);
  await writeFile(join(dir, 'diff.json'), JSON.stringify(dated({ services: change('TrustedInstaller', 'Manual', 'Disabled') })));
  await writeFile(join(dir, 'meta.json'), JSON.stringify(meta));
  await writeDashboard(home);
  assert.equal(await readFile(join(dir, 'receipt.html'), 'utf8'), original);
  const report = await readFile(join(dir, 'receipt-review.html'), 'utf8');
  assert.ok(report.includes(RECEIPT_VIEW));
  assert.match(report, /installer is now disabled/);
  assert.match(report, /data-state="attention"/);
});
