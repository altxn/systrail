// Also embedded in the offline receipt. Keep all evidence and counting rules here
// so changing an ignore rule can never leave a stale headline or a stale total.
export function receiptVerdict(groups, context, ignored = 0) {
  const review = groups.filter(g => g.section === 'review');
  const routine = groups.filter(g => g.section === 'routine');
  const other = groups.filter(g => g.section === 'other');
  const size = list => list.reduce((n, g) => n + g.records.length, 0);
  const counts = [
    { key: 'review', label: 'Needs review', n: size(review) },
    { key: 'routine', label: 'Likely routine', n: size(routine) },
    { key: 'other', label: 'Other', n: size(other) },
  ];
  if (ignored) counts.push({ key: 'ignored', label: 'Ignored', n: ignored });
  const total = counts.reduce((n, part) => n + part.n, 0);
  const { checks, skipped, warning, incomplete, recorded } = context;
  const mismatch = recorded != null && recorded !== total;
  const partial = !checks || skipped > 0 || incomplete || mismatch;
  const clean = !total && !partial && !warning && !context.flagged;
  const state = clean ? 'clean' : review.length || partial || warning ? 'attention' : 'neutral';
  const notes = [];
  if (warning) notes.push('The saved receipt may be unreliable.');
  if (mismatch) notes.push(`The saved total (${recorded}) differs from the ${total} records available.`);
  if (incomplete) notes.push('The session time range is incomplete.');
  if (!checks) notes.push('No snapshot checks are recorded.');
  if (skipped) notes.push(`${skipped} ${skipped === 1 ? 'check was' : 'checks were'} skipped.`);

  function describe(g) {
    const [r] = g.records;
    if (g.key === 'installer') {
      if (/^Automatic\b/i.test(r.after)) return 'The Windows update installer is now set to start automatically.';
      if (/^Manual\b/i.test(r.after)) return 'The Windows update installer is now set to start on demand.';
      if (/^Disabled\b/i.test(r.after)) return 'The Windows update installer is now disabled.';
      return 'The way Windows starts its update installer changed.';
    }
    if (g.key.startsWith('defender-')) return 'The scheduled tasks for Windows antivirus changed.';
    if (r.area === 'defender' && r.kind === 'added' && g.records.every(x => x.name !== 'Real-time protection')) {
      return `Windows antivirus now skips ${g.records.length === 1 ? 'one more item' : g.records.length + ' more items'}.`;
    }
    if (r.area === 'ports' && r.kind === 'added') {
      return g.records.length === 1 ? g.title + '. ' + g.reason : 'More programs are listening for connections.';
    }
    // The first record is a concrete example even when the group has several records.
    if (r.area === 'files') return 'A file was written outside your project.';
    if (r.area === 'tasks') return 'A task that runs on a schedule changed.';
    if (r.title.length <= 104 && !/[\\/]/.test(r.title)) return r.title + '.';
    return `A change was recorded in ${r.areaTitle}.`;
  }
  let heading, lead;
  if (review.length) {
    heading = review.length === 1 ? '1 thing to check' : review.length + ' things to check';
    const first = review[0];
    lead = describe(first);
    const evidence = new Set(first.records.map(r => r.evidence));
    if (evidence.size > 1) lead += ' Evidence varies by record.';
    else if (evidence.has('written')) lead += ' The agent’s file tool recorded the write.';
    else if (evidence.has('file')) lead += ' The agent wrote a matching file.';
    else if (evidence.has('command')) lead += ' A recorded command matches, but the cause is unconfirmed.';
    else lead += ' The cause is unknown.';
  } else if (warning || partial) {
    heading = warning ? 'Check this receipt' : 'Incomplete checks';
    lead = total ? 'No findings need a closer look in the available records. Some information may be missing.'
      : checks > skipped ? 'The completed checks found no changes. Some information may be missing.'
      : 'There is no completed check to compare.';
  } else if (!total && context.flagged) {
    heading = 'Check the command log';
    lead = 'The settings matched before and after the session. A recorded command could affect settings outside your project.';
  } else if (clean) {
    heading = 'No changes detected';
    lead = 'The settings Systrail checked matched at the start and end of this session.';
  } else if (!groups.length) {
    heading = 'Only ignored changes';
    lead = 'Your saved rules hide every change in this receipt.';
  } else {
    heading = 'No findings need a closer look.';
    lead = routine.length && !other.length ? 'The visible changes look routine.' : 'The recorded changes are listed below.';
  }
  return { state, heading, lead, review, routine, other, counts, total, notes };
}
