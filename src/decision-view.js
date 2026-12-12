import { icon } from './icons.js';
import { receiptVerdict } from './verdict.js';

// Rendered by Node and again in the offline receipt when saved rules change.
export function decisionView(groups, esc, context, ignored = 0) {
  const { state, heading, lead, review, routine, other, counts, total, notes } = receiptVerdict(groups, context, ignored);
  const { canIgnore } = context;
  const count = (n, noun) => n + ' ' + noun + (n === 1 ? '' : 's');
  const symbol = state === 'attention' ? 'M12 4v10 M12 20h.01' : 'M12 5h.01 M11 10h1v9h1';
  const marker = state === 'clean' ? icon('check')
    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="${symbol}"/></svg>`;
  const missing = review.filter(g => g.unavailable.length);
  function distribution() {
    if (!total) return '';
    return `<div class="distribution">
      <strong class="sum">${count(total, 'record')}</strong>
      <div class="segments" aria-hidden="true">${counts.filter(c => c.n).map(c =>
        `<span class="part-${c.key}" style="flex-grow:${c.n}"></span>`).join('')}</div>
      <div class="legend">${counts.map(c =>
        `<span class="part-${c.key}"><b>${c.n}</b> ${c.label}</span>`).join('')}</div>
    </div>`;
  }
  function ignoreButton(r) {
    if (!canIgnore || r.level === 'high') return '';
    return `<button type="button" class="ignore-record" data-record="${esc(r.id)}" aria-label="Ignore ${esc(r.title)}">${icon('eye-off')}Ignore</button>`;
  }
  function detail(g) {
    const [first] = g.records;
    const single = g.records.length === 1;
    const causes = [...new Set(g.records.map(r => r.causeText))];
    const steps = g.records.flatMap(r => r.steps);
    const notices = [...new Set(steps.filter(s => s.command).flatMap(s => [s.does, s.note]).filter(Boolean))];
    const manual = [...new Set(steps.filter(s => !s.command).map(s => s.note).filter(n => n && n !== 'No automatic undo.'))];
    if (g.key === 'rotation') notices.unshift('Usually best left alone. This removes the new service instances. It cannot recreate the previous ones.');
    const admin = steps.some(s => s.admin);
    const undo = g.commands.length ? `<details class="group-undo"><summary>${g.manualOnly ? 'Show manual steps' : g.partial ? 'Show undo (partial)' : 'Show undo'}</summary>
<p>Systrail never runs this for you. Read the entire script and decide whether to use it.</p>
<p>${esc(admin ? first.adminText : first.shellText)}.</p>
${notices.map(n => '<p>' + esc(n) + '</p>').join('')}
<div class="cmd"><pre><code>${esc(g.commands.join('\n'))}</code></pre><button type="button" class="btn ghost copy" aria-label="Copy command">${icon('copy')}<span>Copy</span></button></div></details>`
      : '<p class="meta">No undo command is available.</p>';
    const pattern = canIgnore && first.level === 'low' && first.pattern
      ? `<button class="ignore-record" type="button" data-pattern data-record="${esc(first.id)}">${icon('eye-off')}Ignore similar status files · ${esc(first.pattern.label)}</button>` : '';
    return `<div class="decision-detail">
      ${single && first.kind === 'changed' ? `<dl class="facts">${[['Before',first.before],['After',first.after]].map(([k,v]) =>
        `<div class="fact"><dt>${k}</dt><dd class="mono">${esc(v || '(empty)')}</dd></div>`).join('')}</dl>` : ''}
      <p><strong>Likely cause</strong> ${esc(causes.join(' '))}</p>
      ${g.pairing ? '<p>' + esc(g.pairing) + '</p>' : ''}
      ${manual.map(note => '<p>' + esc(note) + '</p>').join('')}
      <details class="sources"><summary>Source records (${g.records.length})</summary>
      <ul>${g.records.map(r => `<li><a href="#${r.id}">${esc(r.title)}</a>${single ? '' : ignoreButton(r)}</li>`).join('')}</ul></details>
      ${undo}
      ${single ? ignoreButton(first) : ''}${pattern}
    </div>`;
  }
  function row(g) {
    const isReview = g.section === 'review';
    const key = g.records.map(r => r.id).join(' ');
    const priority = isReview && g.level === 'high' ? '<span class="priority">High impact</span>' : '';
    return `<details class="decision">
      <summary class="open-decision" data-group="${key}" data-review="${isReview}">
        <span class="row-copy"><strong>${g.key === 'installer' ? 'Windows Modules Installer' : esc(g.title)}</strong><span>${esc(g.reason)}</span></span>
        <span class="row-info">${priority}<span>${count(g.records.length,'record')}</span></span>
        ${icon('chevron-right')}
      </summary>
      ${detail(g)}
    </details>`;
  }
  function folded(title, list) {
    if (!list.length) return '';
    const rest = list.slice(5);
    return `<details class="other"><summary>${title}${icon('chevron-right')}</summary>
      ${list.slice(0, 5).map(row).join('')}
      ${rest.length ? `<details><summary>Show ${count(rest.length, 'more group')}</summary>${rest.map(row).join('')}</details>` : ''}
    </details>`;
  }
  const more = review.slice(5);
  return `<header class="verdict" data-state="${state}">
    <div class="verdict-text"><h1><span class="marker" aria-hidden="true">${marker}</span>${esc(heading)}</h1>
      <p>${esc(lead)}</p>
      ${context.flagged ? '<p class="caveat"><a href="#timeline">See flagged commands</a></p>' : ''}
      ${notes.length ? `<p class="caveat">${esc(notes.join(' '))} <a href="${context.warning ? '#integrity' : '#coverage'}">View details</a></p>` : ''}
    </div>
    ${distribution()}
  </header>
  ${review.length ? `<section class="decision-section">
    <h2>Needs review</h2>
    ${review.slice(0,5).map(row).join('')}
    ${more.length ? `<details class="more-review"><summary>Show ${count(more.length,'more finding')}</summary>${more.map(row).join('')}</details>` : ''}
  </section>` : ''}
  ${routine.length || other.length || ignored ? `<section class="decision-section remaining"><h2>Remaining changes</h2>
    ${folded('Likely routine', routine)}
    ${folded('Other changes', other)}
    ${ignored ? `<button type="button" class="manage-ignored" data-manage-ignored>${icon('eye-off')}Manage ignored records</button>` : ''}
  </section>` : ''}
  ${missing.length ? `<details id="no-automatic-undo"><summary>${count(missing.length, 'finding')} without an undo command</summary>
    <ul class="missing">${missing.map(g => `<li>${esc(g.unavailableTitle)} · ${count(g.unavailable.length, 'record')}</li>`).join('')}</ul></details>` : ''}`;
}
