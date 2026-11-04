import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { FileStore } from '../server/store.mjs';
import { createApp } from '../server/app.mjs';

const clock={now:()=> '2026-10-28T12:50:00.000Z',digest:s=>createHash('sha256').update(s).digest('hex')};
const upload={actorId:'client-avery',key:'upload-persist-001',type:'upload',requirementId:'req-w9',source:'portal',fileName:'synthetic-w9.txt',receivedAt:'2026-10-28T12:40:00Z',syntheticContent:'SYNTHETIC persisted upload fixture'};
function fixture(t){const dir=mkdtempSync(join(tmpdir(),'phorzen-v2-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return {dir,path:join(dir,'state.json')};}

test('durable upload receipt survives restart; retries do not duplicate metadata, bytes, audit or tasks',t=>{
  const f=fixture(t);let store=new FileStore(f.path,clock);const first=store.command(upload),snapshot=structuredClone(store.state);store.close();
  assert.equal(statSync(f.path).mode&0o777,0o600);
  store=new FileStore(f.path,clock);t.after(()=>store.close());
  assert.equal(store.recover(upload.actorId,upload.key).state,'confirmed');
  assert.deepEqual(store.command(upload).result,first.result);assert.deepEqual(store.state,snapshot);
  const v=store.state.versions.find(v=>v.id===first.result.versionId);assert.equal(store.state.blobs.find(b=>b.id===v.blobId).content,upload.syntheticContent);
});

test('S09 injected audit/snapshot failure commits nothing, logs redacted deduplicated local report, then same-key retry works',t=>{
  const f=fixture(t);const store=new FileStore(f.path,clock);t.after(()=>store.close());
  const baseline=readFileSync(f.path,'utf8'),memory=structuredClone(store.state);
  store.beforeCommit=()=>{throw new Error('SYNTHETIC private request diagnostic must never appear in sink');};
  assert.throws(()=>store.command(upload));assert.throws(()=>store.command(upload));
  assert.equal(readFileSync(f.path,'utf8'),baseline);assert.deepEqual(store.state,memory);
  assert.equal(store.recover(upload.actorId,upload.key).state,'unknown');
  const report=JSON.parse(readFileSync(join(f.dir,'audit-persistence-failures.json'),'utf8'));
  assert.equal(report.occurrences,2);assert.equal(report.environment,'local-v2');assert(!JSON.stringify(report).includes('private request'));
  store.beforeCommit=undefined;const saved=store.command(upload);assert.equal(saved.replayed,false);assert.equal(store.state.versions.length,memory.versions.length+1);
});

test('single writer lock blocks concurrent persistence without changing existing state',t=>{
  const f=fixture(t);const first=new FileStore(f.path,clock);t.after(()=>first.close());
  const before=readFileSync(f.path,'utf8');assert.throws(()=>new FileStore(f.path,clock),/already locked/);assert.equal(readFileSync(f.path,'utf8'),before);
});

test('unsafe/unknown existing snapshot fails closed without automatic reset or migration',t=>{
  const f=fixture(t);const store=new FileStore(f.path,clock);store.close();const s=JSON.parse(readFileSync(f.path));s.settings.taskDistribution=true;writeFileSync(f.path,JSON.stringify(s));
  assert.throws(()=>new FileStore(f.path,clock),/unsafe state/);assert.equal(JSON.parse(readFileSync(f.path)).settings.taskDistribution,true);assert.equal(existsSync(`${f.path}.lock`),false);
});

async function running(t){
  const f=fixture(t);const app=createApp({statePath:f.path,clock});
  await new Promise((resolve,reject)=>{app.server.once('error',reject);app.server.listen(0,'127.0.0.1',resolve);});
  t.after(()=>new Promise(resolve=>{app.server.closeAllConnections();app.server.close(resolve);}));
  return {...app,...f,origin:`http://127.0.0.1:${app.server.address().port}`};
}
const post=(origin,command,headers={})=>fetch(`${origin}/api/command`,{method:'POST',headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(command)});

test('HTTP first slice saves upload, enters review gate, approves exact version, changes only linked readiness',async t=>{
  const app=await running(t);let response=await post(app.origin,upload);assert.equal(response.status,200);const saved=await response.json();
  assert.equal(saved.view.applications.find(a=>a.id==='app-avery-united').readiness.approved,1);assert.equal(saved.view.requirements.find(r=>r.id==='req-w9').status,'pending-review');
  response=await post(app.origin,{actorId:'staff-maya',key:'review-http-001',type:'review',requirementId:'req-w9',versionId:saved.result.versionId,decision:'approved'});assert.equal(response.status,200);const approved=await response.json();
  assert.equal(approved.view.applications.find(a=>a.id==='app-avery-united').readiness.ready,true);assert.equal(approved.view.applications.find(a=>a.id==='app-jordan-aetna').readiness.ready,false);
  const history=await (await fetch(`${app.origin}/api/view?actorId=client-avery`)).json();assert(history.history.some(h=>h.summary==='Current W-9 reviewed and approved.'));assert(!('internalHistory' in history));assert(!('blobs' in history));
});

test('HTTP denies cross-origin, missing origin, wrong host, cross-practice and arbitrary paths',async t=>{
  const {origin}=await running(t);
  assert.equal((await post(origin,upload,{origin:'http://127.0.0.1:9'})).status,403);
  assert.equal((await fetch(`${origin}/api/command`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(upload)})).status,403);
  assert.equal((await fetch(`${origin}/api/view?actorId=client-other&practiceId=p1`)).status,403);
  const wrongHost=await new Promise((resolve,reject)=>{const req=httpRequest(`${origin}/api/session`,{headers:{host:'evil.invalid'}},res=>{res.resume();resolve(res.statusCode);});req.once('error',reject);req.end();});
  assert.equal(wrongHost,403);
  assert.equal((await fetch(`${origin}/server/store.mjs`)).status,404);
  assert.equal((await fetch(`${origin}/data/local-state.json`)).status,404);
});

test('HTTP response security headers constrain browser to local origin and disable sensitive capabilities',async t=>{
  const {origin}=await running(t);const response=await fetch(`${origin}/api/session`);
  assert.match(response.headers.get('content-security-policy'),/connect-src 'self'/);assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  assert.equal(response.headers.get('cache-control'),'no-store');assert.match(response.headers.get('permissions-policy'),/payment=\(\)/);
});

test('S03 simulated effect failure is durable without rollback; repeated report dedups; retry runs effect only',t=>{
  const f=fixture(t);let store=new FileStore(f.path,clock);
  store.command({actorId:'staff-maya',key:'request-effect-001',type:'request',requirementId:'req-w9'});
  store.command(upload);const business=structuredClone({versions:store.state.versions,tasks:store.state.tasks,blobs:store.state.blobs});const jobId=store.state.effects[0].id;
  const command=(key,simulateFailure)=>({actorId:'admin-robin',key,type:'effect.run',jobId,simulateFailure});
  store.command(command('effect-fail-001',true));store.close();store=new FileStore(f.path,clock);t.after(()=>store.close());
  store.command(command('effect-fail-002',true));assert.equal(store.state.failureReports.length,1);assert.equal(store.state.failureReports[0].occurrences,2);
  store.command(command('effect-retry-001',false));assert.equal(store.state.effects[0].state,'complete');assert.equal(store.state.failureReports[0].state,'recovered');
  assert.deepEqual({versions:store.state.versions,tasks:store.state.tasks,blobs:store.state.blobs},business);
  assert.equal(store.recover(upload.actorId,upload.key).state,'confirmed');
});

test('approved pre-submission pause stops only scoped future work/reminders, keeps evidence and unrelated application',t=>{
  const f=fixture(t);const store=new FileStore(f.path,clock);t.after(()=>store.close());store.command(upload);
  const baseline=structuredClone(store.state.versions);
  store.command({actorId:'staff-maya',key:'pause-scoped-001',type:'application.pause',applicationId:'app-avery-united',reason:'Synthetic requested pause'});
  assert.equal(store.state.reminders.find(r=>r.id==='reminder-w9').state,'cancelled');assert.deepEqual(store.state.versions,baseline);
  assert.throws(()=>store.command({actorId:'staff-maya',key:'paused-review-001',type:'review',requirementId:'req-w9',versionId:store.state.versions.at(-1).id,decision:'approved'}),e=>e.code==='WORK_PAUSED');
  store.command({actorId:'staff-maya',key:'unrelated-request-001',type:'request',requirementId:'req-jordan'});
  assert.equal(store.view('client-avery').applications.find(a=>a.id==='app-jordan-aetna').paused,false);assert(!JSON.stringify(store.view('client-avery')).includes('Synthetic requested pause'));
});

test('outbound guard rejects fetch, TCP, HTTPS, TLS and DNS while allowing only literal loopback listener lookup',()=>{
  const script=`import {installNoOutboundGuard} from './server/network-guard.mjs'; import net from 'node:net'; import https from 'node:https'; import tls from 'node:tls'; import dns from 'node:dns'; import assert from 'node:assert/strict';installNoOutboundGuard();const denied=e=>e.code==='LOCAL_ONLY_OUTBOUND_DENIED';await assert.rejects(fetch('https://example.invalid'),denied);assert.throws(()=>net.connect(443,'example.invalid'),denied);assert.throws(()=>https.get('https://example.invalid'),denied);assert.throws(()=>tls.connect(443,'example.invalid'),denied);assert.throws(()=>dns.lookup('example.invalid',()=>{}),denied);await new Promise((resolve,reject)=>dns.lookup('127.0.0.1',{all:true},(e,result)=>e?reject(e):(assert.equal(result[0].address,'127.0.0.1'),resolve())));process.stdout.write('blocked');`;
  assert.equal(execFileSync(process.execPath,['--input-type=module','-e',script],{cwd:new URL('..',import.meta.url)}).toString(),'blocked');
});
