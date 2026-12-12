import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { receiptDecisionModel } from './receipt.js';
import { decisionGroups } from './decision-groups.js';
import { openFile } from './open.js';

export function sessionReview(diff, meta) {
  const { records } = receiptDecisionModel(diff, meta);
  const groups = decisionGroups(records).filter(g => g.section === 'review');
  const warning = Boolean(diff.warnings?.length);
  return { changes: records.length, review: groups.length, warning, high: warning || groups.some(g => g.level === 'high') };
}

export async function maybeOpenSession(session, mode, open = openFile) {
  const summary = sessionReview(session.diff, session.meta);
  const shouldOpen = mode === 'always' ? summary.changes > 0 || summary.warning : mode === 'review-only' && summary.high;
  if (shouldOpen) {
    // Stop and SessionEnd can both finish the same session. Claim its automatic open once.
    try { await writeFile(join(session.dir, 'receipt-opened'), '', { flag: 'wx' }); }
    catch (err) { if (err.code === 'EEXIST') return summary; throw err; }
    open(session.receipt);
  }
  return summary;
}
