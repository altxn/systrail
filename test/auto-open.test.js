import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { maybeOpenSession } from '../src/session-review.js';

const change = (name, version) => ({ name, version });
const cases = [
  // Label, collectors, number of records, modes allowed to open, integrity warnings.
  ['clean', {}, 0, []],
  ['low', { files: { written: ['/tmp/example.txt'] } }, 1, ['always']],
  ['medium', { gitconfig: { added: [change('user.name', 'User')], changed: [], removed: [] } }, 1, ['always']],
  ['routine service rotation', { services: {
    removed: [change('Example_abcde', 'Manual')], added: [change('Example_12abc', 'Manual')], changed: [],
  } }, 2, ['always']],
  ['high', { services: { added: [change('Example', 'Automatic')] } }, 1, ['always', 'review-only']],
  ['warning without changes', {}, 0, ['always', 'review-only'], ['Receipt integrity warning']],
];

for (const [label, collectors, totalChanges, modes, warnings] of cases) {
  test(`automatic opening for ${label} follows the configured mode and happens at most once`, async t => {
    for (const mode of ['review-only', 'always', 'never']) {
      const dir = await mkdtemp(join(tmpdir(), 'systrail-open-'));
      t.after(() => rm(dir, { recursive: true, force: true }));
      const receipt = join(dir, 'receipt.html');
      const diff = { before: '2026-01-01', after: '2026-01-02', collectors, totalChanges, warnings };
      const session = { dir, receipt, diff, meta: { id: 'auto-open' } };
      const opened = [];
      const finish = () => maybeOpenSession(session, mode, path => opened.push(path));
      // Stop and SessionEnd may arrive concurrently. A later turn may finish again.
      await Promise.all([finish(), finish()]);
      await finish();
      assert.deepEqual(opened, modes.includes(mode) ? [receipt] : [], mode);
    }
  });
}
