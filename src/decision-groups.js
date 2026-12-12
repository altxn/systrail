// Build receipt groups from stored findings, including diffs made by older collectors.
export function decisionGroups(records) {
  const groups = new Map();
  const paired = new Set();
  function add(key, record, section, title, reason) {
    if (!groups.has(key)) groups.set(key, { key, section, title, reason, records: [] });
    const group = groups.get(key);
    if (section === 'review') group.section = section;
    group.records.push(record);
  }

  // A matching name alone is insufficient: check the value apart from the sign-in ID.
  const services = new Map();
  for (const r of records) {
    const m = r.area === 'services' && /^(.+)_([0-9a-f]{4,8})$/i.exec(r.name);
    if (!m || !['added', 'removed'].includes(r.kind)) continue;
    const normalized = r.value.replace(new RegExp('_' + m[2] + '(?=\\)|$)', 'ig'), '');
    const key = JSON.stringify([m[1], normalized]);
    if (!services.has(key)) services.set(key, { added: [], removed: [] });
    services.get(key)[r.kind].push(r);
  }
  for (const { added, removed } of services.values()) {
    if (added.length !== 1 || removed.length !== 1 || added[0].name === removed[0].name) continue;
    for (const r of [removed[0], added[0]]) {
      paired.add(r.id);
      add('rotation', r, 'routine', 'Per-user services rotated',
        'Each service reappeared with a new sign-in ID and the same recorded settings.');
    }
  }
  for (const r of records) {
    if (paired.has(r.id)) continue;
    if (r.area === 'files' && r.level === 'low' && r.pattern) {
      add(r.pattern.key, r, 'routine', 'Status files in the same folder', r.pattern.label);
      continue;
    }
    const key = JSON.stringify([r.area, r.kind, r.scope, r.level, r.meaning]);
    if (r.area === 'tasks' && /^\\Microsoft\\Windows\\Windows Defender\\/i.test(r.name)) {
      add('defender-' + r.kind, r, 'review', 'Microsoft Defender tasks ' + r.kind,
        'Check the scheduled actions that maintain the antivirus engine.');
    } else if (r.area === 'tasks' && /^\\SoftLanding\\/i.test(r.name) && ['added','removed'].includes(r.kind) && !r.value.trim()) {
      add('tips', r, 'routine', 'Windows notification tasks',
        'These Windows tips tasks have no recorded executable action.');
    } else if (r.area === 'services' && r.name === 'TrustedInstaller' && r.kind === 'changed') {
      add('installer', r, 'review', 'Windows Modules Installer startup changed',
        'Startup changed from ' + r.before.split(' (')[0].toLowerCase() + ' to ' + r.after.split(' (')[0].toLowerCase() + '.');
    } else {
      const versionUpdate = r.kind === 'changed' && ['winget', 'uninstall', 'npm', 'pip', 'brew', 'apt'].includes(r.area) &&
        [r.before, r.after].every(v => /^v?\d[\w. +-]*$/.test(v));
      const review = r.level === 'high' || r.level === 'medium' || (r.unexplained && !versionUpdate);
      add(key, r, review ? 'review' : 'other', r.areaTitle + ' · ' + r.kind, r.meaning);
    }
  }
  const result = [...groups.values()];
  for (const g of result) {
    if (g.key === 'rotation') {
      g.title = (g.records.length / 2) + ' per-user services rotated';
      const suffixes = kind => [...new Set(g.records.filter(r => r.kind === kind).map(r => r.name.slice(r.name.lastIndexOf('_'))))];
      g.pairing = 'Removed suffix ' + suffixes('removed').join(', ') + ' → added suffix ' + suffixes('added').join(', ') + '.';
    } else if (g.key === 'tips') {
      g.reason = 'Windows added or removed ' + g.records.length + ' tips tasks with no recorded executable.';
    } else if (g.key.startsWith('defender-')) {
      const stripVersion = path => path.replace(/\\Platform\\[0-9.-]+\\/gi, '/Platform/*/');
      const versionOnly = g.records.every(r => r.kind === 'changed' && r.before !== r.after && stripVersion(r.before) === stripVersion(r.after));
      if (versionOnly) g.reason = g.records.length + ' scheduled actions point to a different Defender version. Their arguments stayed the same.';
    } else if (g.records.every(r => r.area === 'ports' && r.kind === 'removed')) {
      g.title = g.records.length === 1 ? 'A port stopped listening' : g.records.length + ' ports stopped listening';
    } else if (g.records.length === 1 && g.key !== 'installer' && !g.key.startsWith('file-pattern|')) {
      const r = g.records[0];
      if (r.area === 'ports' && r.kind === 'added') {
        g.title = (r.value === 'Code' ? 'VS Code' : r.value || 'A program') + ' opened a listening port';
        g.reason = /^(127\.|::1|\[::1\])/.test(r.name) ? 'Reachable from this computer only.' : 'Other computers may be able to connect.';
      } else if (!/[\\/]|[a-f0-9]{8}-[a-f0-9]{4}/i.test(r.title)) g.title = r.title;
    }
    const levels = g.records.map(r => r.level);
    g.level = levels.includes('high') ? 'high' : levels.includes('medium') ? 'medium' : 'low';
    const steps = g.records.flatMap(r => r.steps);
    g.commands = [...new Set(steps.map(s => s.command).filter(Boolean))];
    const manualStep = step => !step.command || /^(Opens |Shows which program|Shows the app)/.test(step.does || '');
    g.unavailable = g.records.filter(r => !r.steps.length || r.steps.every(manualStep));
    if (g.unavailable.length) {
      g.unavailableTitle = g.key === 'rotation' ? 'Removed service instances' : g.key === 'tips' ? 'Removed notification tasks' :
        g.records[0].area === 'uninstall' && g.unavailable.length === 1 ? 'Installed-apps entry for ' + g.unavailable[0].name : g.title;
    }
    g.manualOnly = g.commands.length > 0 && g.unavailable.length === g.records.length;
    g.partial = g.commands.length > 0 && !g.manualOnly && (g.unavailable.length > 0 || g.records.some(r => r.area === 'ports') ||
      steps.some(s => /partial|cannot restore|does not restore/i.test(s.note || '')));
  }
  const levels = ['high', 'medium', 'low'];
  return result.sort((a, b) => levels.indexOf(a.level) - levels.indexOf(b.level));
}
