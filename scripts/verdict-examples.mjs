// Rebuild synthetic review examples with the actual offline renderer. No local session data.
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { renderReceipt } from '../src/receipt.js';
import { diffSnapshots } from '../src/diff.js';
import { collectorsFor } from '../src/snapshot.js';

export function example(review = true) {
  const before = {
    schema: 1, platform: { os: 'win32' }, createdAt: '2026-12-10T08:41:00Z',
    collectors: Object.fromEntries(collectorsFor('win32').map(key => [key, { ok: true, data: {} }])),
  };
  const after = structuredClone(before);
  after.createdAt = '2026-12-10T18:04:00Z';
  const meta = { id: review ? 'demo-review' : 'demo-clean', agent: 'Codex', cwd: 'C:/Projects/systrail-hooktest', platform: 'win32', os: 'Windows 11' };
  if (review) {
    const service = (s, key, value) => { s.collectors.services.data[key] = value; };
    service(before, 'TrustedInstaller', 'Manual (Windows Modules Installer)');
    service(after, 'TrustedInstaller', 'Automatic (Windows Modules Installer)');
    for (let i = 1; i <= 24; i++) {
      service(before, 'UserService' + i + '_1af03', 'Manual (User service_1af03)');
      service(after, 'UserService' + i + '_31abe', 'Manual (User service_31abe)');
    }
    for (const task of ['Cache Maintenance', 'Cleanup', 'Scheduled Scan', 'Verification']) {
      const name = '\\Microsoft\\Windows\\Windows Defender\\Windows Defender ' + task;
      before.collectors.tasks.data[name] = 'C:\\Defender\\Platform\\4.18.1\\MpCmdRun.exe';
      after.collectors.tasks.data[name] = 'C:\\Defender\\Platform\\4.18.2\\MpCmdRun.exe';
    }
    for (let i = 1; i <= 8; i++) after.collectors.tasks.data['\\SoftLanding\\Demo\\Tips-' + i] = '';
    before.collectors.ports.data = { '127.0.0.1:5100': 'Code', '127.0.0.1:5200': 'Code' };
    after.collectors.ports.data = { '127.0.0.1:5300': 'Code' };
    before.collectors.winget.data = { 'Microsoft.VisualStudioCode': '1.110', 'Git.Git': '2.52' };
    after.collectors.winget.data = { 'Microsoft.VisualStudioCode': '1.111', 'Git.Git': '2.53' };
    before.collectors.uninstall.data = { user: { 'Microsoft Visual Studio Code (User)': '1.110' } };
    after.collectors.uninstall.data = { user: { 'Microsoft Visual Studio Code (User)': '1.111' } };
    after.collectors.defender = { ok: false, error: 'An Administrator terminal is required to read exclusions.' };
  }
  return { meta, diff: diffSnapshots(before, after) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (!process.argv[2]) throw new Error('Provide an output directory for the sample HTML files.');
  await mkdir(process.argv[2], { recursive: true });
  for (const review of [true, false]) {
    const { meta, diff } = example(review);
    await writeFile(join(process.argv[2], meta.id + '.html'), renderReceipt(diff, meta));
  }
}
