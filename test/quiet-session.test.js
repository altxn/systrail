import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileEntries} from '../src/files.js';
import {markerPattern,sensitiveWrite,verifiedMarkers} from '../src/file-markers.js';
import {decisionGroups} from '../src/decision-groups.js';
import {receiptDecisionModel,renderReceipt} from '../src/receipt.js';
import {maybeOpenSession,sessionReview} from '../src/session-review.js';
import {readConfig,setConfig} from '../src/config.js';
const makeDiff=(collectors,totalChanges=1)=>({platform:process.platform,before:'2026-01-01',after:'2026-01-02',totalChanges,collectors});
const meta={id:'sample',agent:'Claude Code'};
const base=()=>mkdtemp(join(tmpdir(),'status-check-'));
test('a new ordinary marker is grouped and its opt-in pattern is bound to one agent, folder, stem and type',async()=>{
  const dir=await base(), files=['marker-1.txt','marker-2.txt'].map(f=>join(dir,f));
  for(const f of files) await writeFile(f,'checked\n');
  const events=files.flatMap(f=>fileEntries({cwd:join(dir,'project'),tool_name:'Write',tool_input:{file_path:f},tool_response:{type:'create'}}));
  const verified=await verifiedMarkers(events,[]);assert.deepEqual(verified,files);
  const diff={...makeDiff({files:{written:files}},2),verifiedMarkers:verified};
  const {records}=receiptDecisionModel(diff,meta),groups=decisionGroups(records);
  assert.equal(groups.length,1);assert.equal(groups[0].section,'routine');assert.equal(records[0].pattern.key,records[1].pattern.key);
  assert.notEqual(records[0].pattern.key,markerPattern(files[0],{...meta,agent:'Codex'},verified).key);
  assert.equal(markerPattern(files[0],{...meta,importedAt:'2026'},verified),null);
  const html=renderReceipt(diff,meta).split('</main>')[0];assert.match(html,/<details class="other"><summary>Likely routine/);assert.match(html,/Ignore similar status files/);
  assert.doesNotMatch(html,/<button[^>]+id="solve"|<button[^>]+class="[^"]*solve-area|<(?:section|details) id="no-automatic-undo"/);
});
test('unknown content, sensitive destinations and permission changes cannot match an ignore pattern',async()=>{
  const dir=await base(), marker=join(dir,'marker.txt');const event={path:marker,created:true};
  for(const path of ['credentials.txt','tool.exe','a.ps1','key.pem','.env','.ssh/marker.txt','Startup/marker.txt','permissions.json']){
    assert(sensitiveWrite(path),path);assert.equal(markerPattern(path,meta,[path]),null);
  }
  await writeFile(marker,'private content');assert.deepEqual(await verifiedMarkers([event],[]),[]);
  await writeFile(marker,'done');assert.deepEqual(await verifiedMarkers([event],[{command:'chmod 600 marker.txt'}]),[]);
  assert.deepEqual(await verifiedMarkers([event,event],[]),[]);assert.deepEqual(await verifiedMarkers([{path:marker}],[]),[]);
  if(process.platform!=='win32'){await chmod(marker,0o755);assert.deepEqual(await verifiedMarkers([event],[]),[]);}
  const {records}=receiptDecisionModel(makeDiff({files:{written:[join(dir,'credentials.txt'),join(dir,'tool.exe')]}}),meta);
  assert(records.every(r=>r.pattern===null && r.level!=='low'));
});
test('quiet default, explicit migration and one automatic open per session',async()=>{
  const dir=await base();process.env.SYSTRAIL_HOME=dir;
  assert.equal((await readConfig()).autoOpenMode,'review-only');
  await writeFile(join(dir,'config.json'),'{"autoOpen":false}');assert.equal((await readConfig()).autoOpenMode,'never');
  await writeFile(join(dir,'config.json'),'{"autoOpen":true}');assert.equal((await readConfig()).autoOpenMode,'always');
  await setConfig('autoOpenMode','review-only');assert.equal((await readConfig()).autoOpenMode,'review-only');
  const ordinary=makeDiff({files:{written:['/tmp/ordinary.txt']}}),high=makeDiff({services:{added:[{name:'ExampleService',version:'Automatic'}]}});
  const session={dir,meta,diff:ordinary,receipt:join(dir,'receipt.html')},opened=[];const open=p=>opened.push(p);
  await maybeOpenSession(session,'review-only',open);await maybeOpenSession({...session,diff:makeDiff({},0)},'always',open);
  assert.deepEqual(opened,[]);assert.equal(sessionReview(ordinary,meta).review,0);
  await maybeOpenSession({...session,diff:high},'never',open);assert.deepEqual(opened,[]);
  await Promise.all([1,2].map(()=>maybeOpenSession({...session,diff:high},'review-only',open)));
  assert.deepEqual(opened,[session.receipt]);
});
