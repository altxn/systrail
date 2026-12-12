import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { startSession, finishSession } from '../src/session.js';
import { undoSuggestions } from '../src/undo.js';
import { renderMarkdown } from '../src/markdown.js';

const bin = fileURLToPath(new URL('../bin/systrail.js', import.meta.url));
const hook = new URL('../src/hook.js', import.meta.url).href;

function fixtures(t) {
  const root = mkdtempSync(join(tmpdir(), 'systrail release '));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
function packages(prefix) {
  return process.platform === 'win32' ? join(prefix, 'node_modules') : join(prefix, 'lib', 'node_modules');
}
function put(prefix, name) {
  const dir = join(packages(prefix), name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0' }));
}
test('the printed wrapper receipt contains its hook events exactly once', t => {
  const root = fixtures(t), project = join(root, 'project'), home = join(root, 'session home');
  mkdirSync(project);
  const marker = join(root, 'marker-1.txt'), inside = join(project, 'note.txt'), driver = join(project, 'agent.mjs');
  put(join(root, 'prefix'), 'sample');
  writeFileSync(driver, [
    'import { execFileSync } from "node:child_process";',
    'import { writeFileSync } from "node:fs";',
    'import { hookStart } from '+JSON.stringify(hook)+';',
    'const input = { session_id: "native-agent-id", cwd: process.cwd() };',
    'await hookStart(input, {only:["npm"], version:"1.0"});',
    'for(const file of '+JSON.stringify([inside, marker])+') {',
    '  writeFileSync(file, "checked\\n");',
    '  execFileSync(process.execPath, '+JSON.stringify([bin,'hook','log'])+', {input:JSON.stringify({...input,tool_name:"Write",tool_input:{file_path:file},tool_response:{type:"create"}})});',
    '}',
  ].join('\n'));
  const child = spawnSync(process.execPath, [bin,'run','--no-open','--only','npm','--',process.execPath,driver], {
    cwd: project, encoding:'utf8', env:{...process.env,SYSTRAIL_HOME:home,npm_config_prefix:join(root,'prefix')}, timeout:90000,
  });
  assert.equal(child.status,0,child.stderr);
  const dir = dirname(child.stderr.trim().match(/Receipt: (.+)$/m)[1]);
  const diff = JSON.parse(readFileSync(join(dir,'diff.json'),'utf8'));
  assert.deepEqual(diff.collectors.files?.written,[marker]);
  assert.deepEqual(diff.verifiedMarkers,[marker]);
  assert.equal(readdirSync(join(home,'sessions')).length,1);
  assert.equal(JSON.parse(readFileSync(join(dir,'meta.json'),'utf8')).agent,'Claude Code');
  assert.match(readFileSync(join(dir,'receipt.html'),'utf8').split('</main>')[0],/Ignore similar status files/);
});

test('finishing in a different npm environment compares the original prefix, including real changes', async t => {
  const root = fixtures(t), first = join(root,'first prefix'), other = join(root,'other prefix');
  const oldPrefix = process.env.npm_config_prefix, oldHome = process.env.SYSTRAIL_HOME;
  t.after(() => {
    if (oldHome === undefined) delete process.env.SYSTRAIL_HOME; else process.env.SYSTRAIL_HOME=oldHome;
    if (oldPrefix === undefined) delete process.env.npm_config_prefix; else process.env.npm_config_prefix=oldPrefix;
  });
  put(first,'unchanged'); put(first,'removed'); put(other,'other-scope');
  process.env.SYSTRAIL_HOME = join(root,'home');
  process.env.npm_config_prefix = first;
  const options = { only:['npm'] };
  await startSession('scope',{},options);
  process.env.npm_config_prefix = other;
  const clean = (await finishSession('scope',options)).diff;
  assert.equal(clean.totalChanges,0,JSON.stringify(clean.collectors.npm));
  rmSync(join(packages(first),'removed'),{recursive:true});
  put(first,'added');
  const {diff} = await finishSession('scope',options);
  assert.deepEqual(diff.collectors.npm.added,[{name:'added',version:'1.0.0'}]);
  assert.deepEqual(diff.collectors.npm.removed,[{name:'removed',version:'1.0.0'}]);
  assert.equal(diff.npmPrefix, first);
});
test('npm changes without a verified install in the same prefix have manual undo', () => {
  const diff = {platform:'linux',before:'a',after:'b',totalChanges:1,npmPrefix:'/tmp/scope',
    collectors:{npm:{added:[{name:'example',version:'1.0.0'}],removed:[],changed:[]}}};
  for(const command of [undefined,'npm info example','npm install -g example --prefix /tmp/other']) {
    diff.commands=command?[{command,exitCode:0}]:[];
    assert(!undoSuggestions(diff).some(s=>s.command),'requires evidence for this prefix');
    assert.doesNotMatch(renderMarkdown(diff),/npm uninstall/);
  }
});

test('a confirmed install may only offer undo for its recorded global prefix', () => {
  const command = 'npm --prefix "/tmp/example prefix" install -g example@1.0.0';
  const diff = {
    platform: 'linux', npmPrefix: '/tmp/example prefix',
    collectors: { npm: { added: [{ name: 'example', version: '1.0.0' }], removed: [], changed: [] } },
    commands: [{ command, exitCode: 0 }],
  };
  assert.equal(undoSuggestions(diff)[0].command, "npm uninstall -g example --prefix '/tmp/example prefix'");
  diff.commands[0].exitCode = 1;
  assert.equal(undoSuggestions(diff)[0].command, undefined);
  delete diff.commands[0].exitCode;
  assert.equal(undoSuggestions(diff)[0].command, undefined);
  diff.commands[0].exitCode = 0;
  delete diff.npmPrefix;
  assert.equal(undoSuggestions(diff)[0].command, undefined);
});
