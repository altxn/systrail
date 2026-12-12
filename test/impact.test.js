import { test } from 'node:test';
import assert from 'node:assert/strict';
import { impactOf, overallImpact } from '../src/impact.js';

test('impact levels by area', () => {
  assert.equal(impactOf('npm', { added: [{ name: 'cowsay', version: '1.6.0' }], removed: [], changed: [] }).level, 'low');
  assert.equal(impactOf('npm', { added: [], removed: [], changed: [] }), null);
  const run = { you: { added: [{ name: 'Updater', value: 'C:\\x.exe' }], removed: [], changed: [] } };
  assert.equal(impactOf('runkeys', run).level, 'high');
  const gone = { you: { added: [], removed: [{ name: 'Updater', value: 'C:\\x.exe' }], changed: [] } };
  assert.equal(impactOf('runkeys', gone).level, 'medium');
  const startup = { written: ['C:\\Users\\a\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\x.bat'] };
  assert.equal(impactOf('files', startup).level, 'high');
});

test('overall impact is the highest area', () => {
  const diff = { collectors: {
    npm: { added: [{ name: 'cowsay', version: '1' }], removed: [], changed: [] },
    path: { added: ['C:\\tools'], removed: [] },
  } };
  assert.equal(overallImpact(diff), 'medium');
  assert.equal(overallImpact({ collectors: {} }), 'none');
});
