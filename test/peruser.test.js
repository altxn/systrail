import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffSnapshots, receiptDiff } from '../src/diff.js';
import { renderReceipt } from '../src/receipt.js';

const snap = (data) => ({ schema: 1, collectors: { services: { ok: true, data } } });

test('per-user service copies from a new sign-in cancel out', () => {
  const before = snap({
    CDPUserSvc_9484a: 'Automatic (Connected Devices Platform User Service_9484a)',
    OneSyncSvc_9484a: 'Automatic (Sync Host_9484a)',
    Spooler: 'Automatic (Print Spooler)',
  });
  const after = snap({
    CDPUserSvc_97e9a: 'Automatic (Connected Devices Platform User Service_97e9a)',
    OneSyncSvc_97e9a: 'Automatic (Sync Host_97e9a)',
    Spooler: 'Automatic (Print Spooler)',
  });
  const diff = diffSnapshots(before, after);
  assert.deepEqual(diff.collectors.services, { added: [], removed: [], changed: [] });
  assert.equal(diff.totalChanges, 0);
  assert.equal(receiptDiff(diff).totalChanges, 4);
  const html = renderReceipt(diff).split('<div id="decision-view">')[1].split('<details id="raw-records"')[0];
  assert.match(html, /2 per-user services rotated/);
  assert.match(html, /No findings need a closer look/);
  assert.match(html, /Show undo \(partial\)/);
  assert.equal((html.match(/aria-label="Copy command"/g) ?? []).length, 1);
});

test('a real new service next to per-user copies is still shown', () => {
  const before = snap({ CDPUserSvc_9484a: 'Automatic (Connected Devices Platform User Service_9484a)' });
  const after = snap({
    CDPUserSvc_97e9a: 'Automatic (Connected Devices Platform User Service_97e9a)',
    ollama_beef: 'Automatic (Ollama)',
    EvilSvc: 'Automatic (Evil)',
  });
  const { added, removed } = diffSnapshots(before, after).collectors.services;
  assert.deepEqual(added.map((a) => a.name).sort(), ['EvilSvc', 'ollama_beef']);
  assert.deepEqual(removed, []);
});

test('a per-user copy that changed start type is shown as changed', () => {
  const before = snap({ OneSyncSvc_9484a: 'Automatic (Sync Host_9484a)' });
  const after = snap({ OneSyncSvc_97e9a: 'Disabled (Sync Host_97e9a)' });
  const diff = diffSnapshots(before, after);
  const decision = renderReceipt(diff).split('<div id="decision-view">')[1].split('<details id="raw-records"')[0];
  assert.doesNotMatch(decision, /per-user services rotated/);
  assert.match(decision, /Needs review/);
  const { added, removed, changed } = diff.collectors.services;
  assert.deepEqual([added, removed], [[], []]);
  assert.deepEqual(changed, [{ name: 'OneSyncSvc_97e9a', from: 'Automatic (Sync Host)', to: 'Disabled (Sync Host)' }]);
});

const tasks = (data) => ({ schema: 1, collectors: { tasks: { ok: true, data } } });

test('Windows tips tasks and Defender version moves are not changes', () => {
  const sid = 'S-1-5-21-1-2-3-1001';
  const before = tasks({
    [`\\SoftLanding\\${sid}\\SoftLandingTriggerTask-1`]: '',
    '\\Microsoft\\Windows\\Windows Defender\\Windows Defender Scheduled Scan': 'C:\\ProgramData\\Microsoft\\Windows Defender\\Platform\\4.18.25010.11-0\\MpCmdRun.exe Scan -ScheduleJob',
  });
  const after = tasks({
    [`\\SoftLanding\\${sid}\\SoftLandingTriggerTask-2`]: '',
    [`\\SoftLanding\\${sid}\\Sneaky`]: 'C:\\Users\\x\\evil.exe',
    '\\Microsoft\\Windows\\Windows Defender\\Windows Defender Scheduled Scan': 'C:\\ProgramData\\Microsoft\\Windows Defender\\Platform\\4.18.25020.5-0\\MpCmdRun.exe Scan -ScheduleJob',
  });
  const { added, removed, changed } = diffSnapshots(before, after).collectors.tasks;
  assert.deepEqual(added.map((t) => t.name), [`\\SoftLanding\\${sid}\\Sneaky`]);
  assert.deepEqual(removed, []);
  assert.deepEqual(changed, []);
});

test('a Defender task that now runs something else is still shown', () => {
  const name = '\\Microsoft\\Windows\\Windows Defender\\Windows Defender Scheduled Scan';
  const before = tasks({ [name]: 'C:\\ProgramData\\Microsoft\\Windows Defender\\Platform\\4.18.1-0\\MpCmdRun.exe Scan' });
  const after = tasks({ [name]: 'C:\\Users\\x\\evil.exe' });
  assert.equal(diffSnapshots(before, after).collectors.tasks.changed.length, 1);
});
