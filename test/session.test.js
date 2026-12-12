import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startSession, finishSession, sessionDir, lockSession } from '../src/session.js';
import { hookStart, hookConfig } from '../src/hook.js';
import { renderReceipt } from '../src/receipt.js';
import { diffSnapshots } from '../src/diff.js';

const fixture = (name) => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8');
const bin = fileURLToPath(new URL('../bin/systrail.js', import.meta.url));

before(() => {
  process.env.SYSTRAIL_HOME = mkdtempSync(join(tmpdir(), 'systrail-test-'));
});

// A fake runner whose npm output we can change between snapshots.
function fakeNpm(packages) {
  return async () => JSON.stringify({ path: join(tmpdir(), 'lib'), dependencies: Object.fromEntries(Object.entries(packages).map(([n, v]) => [n, { version: v }])) });
}

test('session: start then finish writes diff and receipt', async () => {
  await startSession('s1', { agent: 'test' }, { run: fakeNpm({ npm: '10' }), only: ['npm'] });
  const again = await startSession('s1', {}, { run: fakeNpm({}), only: ['npm'] });
  assert.equal(again.created, false, 'a resumed session keeps its first before snapshot');
  const { diff, receipt } = await finishSession('s1', { run: fakeNpm({ npm: '10', cowsay: '1.6.0' }), only: ['npm'] });
  assert.deepEqual(diff.collectors.npm.added, [{ name: 'cowsay', version: '1.6.0' }]);
  assert.match(readFileSync(receipt, 'utf8'), /cowsay/);
});

test('session: finish without start fails clearly', async () => {
  await assert.rejects(finishSession('nope', { only: [] }), /No before snapshot/);
});

test('hook start uses session_id from Claude Code and sanitizes it', async () => {
  const { dir } = await hookStart({ session_id: '../evil', cwd: 'C:\\proj' }, { run: fakeNpm({}), only: ['npm'], version: '0' });
  assert.equal(dir, sessionDir('../evil'));
  assert.ok(!dir.includes('..'));
  assert.equal(sessionDir('..'), sessionDir('__'));
  assert.equal(JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')).cwd, 'C:\\proj');
});

test('hook config uses forward slashes and both events', () => {
  const config = hookConfig();
  const cmd = config.hooks.SessionStart[0].hooks[0].command;
  assert.match(cmd, /^node ".*systrail\.js" hook start$/);
  assert.ok(!cmd.includes('\\'));
  assert.match(config.hooks.SessionEnd[0].hooks[0].command, /hook end$/);
});

test('receipt escapes HTML and shows skipped collectors', () => {
  const diff = diffSnapshots(JSON.parse(fixture('snapshot-before.json')), JSON.parse(fixture('snapshot-after.json')));
  diff.collectors.npm.added.push({ name: '<script>alert(1)</script>', version: '1' });
  const html = renderReceipt(diff, { cwd: 'C:\\proj' });
  assert.ok(!html.includes('<script>alert'));
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /not checked: winget not found/);
  assert.match(html, /\.local\\bin/);
});

test('CLI run wraps a command, keeps its exit code and writes a receipt', () => {
  let status = 0;
  let stderr = '';
  try {
    execFileSync(process.execPath, [bin, 'run', '--no-open', '--only', 'npm', '--', process.execPath, '-e', 'process.exit(3)'], { stdio: 'pipe' });
  } catch (err) {
    status = err.status;
    stderr = err.stderr.toString();
  }
  assert.equal(status, 3);
  const receipt = stderr.match(/Receipt: (.+)/)[1].trim();
  assert.ok(existsSync(receipt));
});

test('finishing twice reports the previous total, and the lock blocks a second run', async () => {
  await startSession('t2', {}, { run: fakeNpm({}), only: ['npm'] });
  const first = await finishSession('t2', { run: fakeNpm({ a: '1' }), only: ['npm'] });
  assert.equal(first.previousTotal, 0);
  const second = await finishSession('t2', { run: fakeNpm({ a: '1' }), only: ['npm'] });
  assert.equal(second.previousTotal, 1);
  assert.equal(second.diff.totalChanges, 1, 'same change: receipt would not reopen');
  const release = await lockSession('t2');
  assert.ok(release);
  assert.equal(await lockSession('t2'), null);
  await release();
  assert.ok(await lockSession('t2'));
});
