import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderReceipt } from '../src/receipt.js';
import { renderDashboard } from '../src/dashboard.js';

test('imported text stays data in HTML and in the embedded scripts', () => {
  const marker = 'Example<literal>&"';
  const diff = {
    before: '2026-01-01', after: '2026-01-02', totalChanges: 'invalid count',
    collectors: { [marker]: { added: [{ name: marker, version: '1' }], removed: [], changed: [] } },
    commands: [{ tool: 'Bash', command: marker, time: '2026-01-01' }],
  };
  const receipt = renderReceipt(diff, { id: marker, agent: marker });
  assert.ok(!receipt.includes('Example<literal>'));
  assert.ok(receipt.includes('Example&lt;literal&gt;'));
  assert.ok(receipt.includes('Example\\u003cliteral>'));
  assert.match(receipt, /<title>Systrail receipt \(1\)<\/title>/);
  const dashboard = renderDashboard([{ id: marker, agent: marker, project: marker }]);
  assert.ok(!dashboard.includes('Example<literal>'));
  assert.ok(dashboard.includes('Example\\u003cliteral>'));
});
