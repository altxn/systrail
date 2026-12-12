// Export and import of sessions, e.g. to move them to another computer or send them to someone
// helping you. An export is one JSON file: { format, version, sessions: [{ id, meta, diff }] }.

import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { join } from 'node:path';
import { loadSessions, writeDashboard } from './dashboard.js';
import { sessionDir } from './session.js';
import { renderReceipt } from './receipt.js';
import { renderMarkdown } from './markdown.js';

export async function exportSessions() {
  const sessions = await loadSessions();
  return { format: 'systrail-export', version: 1, exportedAt: new Date().toISOString(), sessions: sessions.map((s) => s.full) };
}

// Adds the sessions from an export file, or one receipt's "Download JSON" file.
// Sessions that already exist here are skipped.
export async function importSessions(file) {
  let bundle = JSON.parse(await readFile(file, 'utf8'));
  if (bundle?.meta && bundle?.diff && !bundle.format) {
    const id = bundle.meta.id ?? `receipt-${String(bundle.diff.before ?? Date.now()).replace(/[^\w]/g, '')}`;
    bundle = { format: 'systrail-export', sessions: [{ id, meta: { ...bundle.meta, id }, diff: bundle.diff }] };
  }
  if (bundle.format !== 'systrail-export' || !Array.isArray(bundle.sessions)) {
    throw new Error(`${file} is not a Systrail export`);
  }
  let added = 0;
  let skipped = 0;
  for (const { id, meta, diff } of bundle.sessions) {
    if (!id || !meta) continue;
    const dir = sessionDir(id);
    if (await access(join(dir, 'meta.json')).then(() => true, () => false)) {
      skipped++;
      continue;
    }
    await mkdir(dir, { recursive: true });
    const m = { ...meta, id: meta.id ?? id, importedAt: new Date().toISOString() };
    await writeFile(join(dir, 'meta.json'), JSON.stringify(m, null, 2) + '\n');
    if (diff) {
      await writeFile(join(dir, 'diff.json'), JSON.stringify(diff, null, 2) + '\n');
      await writeFile(join(dir, 'receipt.html'), renderReceipt(diff, m));
      await writeFile(join(dir, 'receipt.md'), renderMarkdown(diff, m));
    }
    added++;
  }
  await writeDashboard();
  return { added, skipped };
}
