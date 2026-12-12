import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { diffMaps, diffLists, diffSnapshots } from '../src/diff.js';
import { takeSnapshot } from '../src/snapshot.js';

const fixturePath = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const load = (name) => JSON.parse(readFileSync(fixturePath(name), 'utf8'));

test('diffMaps finds added, removed and changed', () => {
  assert.deepEqual(diffMaps({ a: '1', b: '1' }, { b: '2', c: '1' }), {
    added: [{ name: 'c', version: '1' }],
    removed: [{ name: 'a', version: '1' }],
    changed: [{ name: 'b', from: '1', to: '2' }],
  });
});

test('diffLists ignores case and trailing backslash', () => {
  assert.deepEqual(diffLists(['C:\\Tools\\'], ['c:\\tools', 'C:\\New']), {
    added: ['C:\\New'],
    removed: [],
  });
});

test('diffSnapshots on fixtures', () => {
  const diff = diffSnapshots(load('snapshot-before.json'), load('snapshot-after.json'));
  assert.deepEqual(diff.collectors.npm, {
    added: [{ name: 'serve', version: '14.2.4' }],
    removed: [],
    changed: [{ name: 'typescript', from: '5.6.0', to: '5.7.2' }],
  });
  assert.deepEqual(diff.collectors.pip['C:\\Python313\\python.exe'].added, [{ name: 'requests', version: '2.32.3' }]);
  assert.deepEqual(diff.collectors.path.user.added, ['C:\\Users\\example\\.local\\bin']);
  assert.equal(diff.collectors.winget.skipped, true);
  assert.equal(diff.totalChanges, 4);
});

test('takeSnapshot records a failing collector instead of crashing', async () => {
  const snap = await takeSnapshot({ run: async () => null, only: ['npm'] });
  assert.deepEqual(Object.keys(snap.collectors), ['npm']);
  assert.equal(snap.collectors.npm.ok, false);
});

test('CLI diff prints JSON', () => {
  const bin = fileURLToPath(new URL('../bin/systrail.js', import.meta.url));
  const out = execFileSync(process.execPath, [bin, 'diff', fixturePath('snapshot-before.json'), fixturePath('snapshot-after.json')]);
  assert.equal(JSON.parse(out).totalChanges, 4);
});
