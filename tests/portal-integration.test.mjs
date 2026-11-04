import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import vm from 'node:vm';
import {createDocumentFeedbackObserver} from '../public-journeys/document-feedback.mjs';
import {createApp} from '../server/app.mjs';
const C='client-avery',S='staff-maya',N='staff-noah',SUP='supervisor-jules',ADMIN='admin-robin',A='app-avery-united',P='p1',NOW='2026-10-28T17:00:00.000Z';
async function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'portal-integrated-'));let now=NOW,n=0;
 const app=createApp({slice:'portal',statePath:join(dir,'portal-state.json'),clock:{now:()=>now,digest:v=>createHash('sha256').update(v).digest('hex')}});
 // Exercise the real Node request handler without binding a denied socket.
 const origin='http://127.0.0.1:4796';app.server.address=()=>({port:4796,address:'127.0.0.1',family:'IPv4'});
 t.after(()=>{app.server.emit('close');app.store.close();rmSync(dir,{recursive:true,force:true});});
 async function raw(method,path,body){const req=Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]);req.method=method;req.url=path;req.headers={host:'127.0.0.1:4796',origin,'content-type':'application/json'};return new Promise((resolve,reject)=>{const headers={};const res={statusCode:200,setHeader(k,v){headers[k.toLowerCase()]=v;},writeHead(code,h={}){this.statusCode=code;Object.assign(headers,h);},end(text){resolve({status:this.statusCode,text:String(text),headers});}};try{app.server.emit('request',req,res);}catch(e){reject(e);}});}
 async function get(path){const res=await raw('GET',path);return {...res,body:JSON.parse(res.text)};}
 async function post(c,status=200){const command={key:`SYN-PORTAL-${++n}`,...c};const res=await raw('POST','/api/command',command);const body=JSON.parse(res.text);assert.equal(res.status,status,JSON.stringify(body));if(status===200){assert.equal(body.ok,true);assert.equal(typeof body.replayed,'boolean');assert.deepEqual(body.operation,{version:1,actorId:command.actorId,key:command.key});const recovery=await get('/api/recovery?'+new URLSearchParams({actorId:command.actorId,key:command.key}));assert.equal(recovery.status,200);assert.equal(recovery.body.state,'confirmed');assert.deepEqual(recovery.body.operation,body.operation);assert.deepEqual(recovery.body.result,body.result);}else {assert.equal(body.ok,false);assert(!('operation'in body));}return {body,command};}
 const workspace=async(actorId,screen='documents')=>{const r=await get('/api/workspace?'+new URLSearchParams({actorId,practiceId:P,screen}));assert.equal(r.status,200);return r.body;};
 return {...app,origin,get,raw,post,workspace,time(v){now=v;}};
}
function upload(actorId=C,requirementId='req-w9',extra={}){return {actorId,type:'upload',requirementId,source:actorId===C?'portal':'email',receivedAt:NOW,fileName:'synthetic-integrated-portal.txt',syntheticContent:`SYNTHETIC integrated portal ${requirementId}`,...extra};}
async function ready(f){const v=(await f.post(upload())).body.result.versionId;await f.post({actorId:S,type:'review',requirementId:'req-w9',versionId:v,decision:'approved'});return v;}
async function submitted(f){await ready(f);return f.post({actorId:S,type:'payer.submit',applicationId:A,occurredAt:NOW,method:'portal',reference:'SYN-PORTAL-SUBMISSION'});}

test('one portal store joins client request/upload, support link, staff review/send/followup and admin effect retry',async t=>{
 const f=await fixture(t);assert((await f.workspace(C)).actions.some(a=>a.kind==='document.upload'&&a.targetId==='req-w9'));
 await f.post({actorId:S,type:'request',requirementId:'req-w9'});
 const thread=(await f.post({actorId:C,type:'support.open',practiceId:P,applicationId:A,subject:'SYNTHETIC shared context',text:'SYNTHETIC request assistance'})).body.result;
 const link=(await f.post({actorId:S,type:'support.link-action',threadId:thread.threadId,targetType:'requirement',targetId:'req-w9',reason:'SYNTHETIC exact request link'})).body.result;
 const path='/api/action?'+new URLSearchParams({actorId:C,threadId:thread.threadId,linkId:link.linkId});assert.equal((await f.get(path)).body.route.action,'upload');
 const saved=await f.post(upload());assert.deepEqual((await f.get('/api/document-interactions?actorId='+C)).body.events.map(e=>e.type),['DocumentReceived']);await f.post(saved.command);await f.post({...saved.command,key:'SYN-PORTAL-CROSS-KEY'});assert.equal(f.store.state.events.filter(e=>e.type==='document.received').length,1);
 assert.equal((await f.get(path)).body.route.action,'view');assert((await f.workspace(S)).actions.some(a=>a.kind==='document.approve'&&a.targetId===saved.body.result.versionId));
 await f.post({actorId:S,type:'review',requirementId:'req-w9',versionId:saved.body.result.versionId,decision:'approved'});assert.equal((await f.get(path)).body.state,'complete');
 assert.deepEqual((await f.get('/api/document-interactions?actorId='+C)).body.events.map(e=>e.type),['DocumentReceived','StaffDocumentApproved']);
 assert((await f.workspace(S,'applications')).actions.some(a=>a.kind==='application.submit'&&a.targetId===A));
 await f.post({actorId:S,type:'payer.submit',applicationId:A,occurredAt:NOW,method:'portal',reference:'SYN-PORTAL-SENT'});
 await f.post({actorId:S,type:'payer.followup.record',applicationId:A,externalEventId:'SYN-PORTAL-CALL',occurredAt:NOW,channel:'phone',reference:'SYN-PORTAL-REFERENCE',summary:'Payer confirmed review is continuing.',sourceSummary:'PRIVATE SYNTHETIC SOURCE',nextAction:'PRIVATE SYNTHETIC NEXT',nextFollowupAt:'2026-11-15T12:00:00Z'});
 const client=await f.workspace(C,'activity'),text=JSON.stringify(client);assert(text.includes('SYN-PORTAL-REFERENCE'));assert(!text.includes('PRIVATE SYNTHETIC'));assert(!text.includes('2026-11-15'));
 await f.post({actorId:S,type:'support.reply',threadId:thread.threadId,text:'SYNTHETIC received and reviewed'});assert.equal((await f.workspace(C,'support')).data.threads[0].status,'waiting-on-client');
 const admin=await f.workspace(ADMIN,'outbox'),job=admin.actions.find(a=>a.kind==='effect.fail');assert(job);
 for(let i=0;i<2;i++)await f.post({actorId:ADMIN,type:'effect.run',jobId:job.jobId,simulateFailure:true});assert.equal(f.store.state.failureReports.length,1);
 await f.post({actorId:ADMIN,type:'effect.run',jobId:job.jobId,simulateFailure:false});assert.equal(f.store.state.failureReports[0].state,'recovered');assert.equal(f.store.state.payer.submissions.length,1);assert.equal(f.store.state.payer.followups.length,1);
 assert.equal(f.store.state.events.filter(e=>e.type==='document.reviewed'&&e.details.versionId===saved.body.result.versionId).length,1);
});
test('phone effective state, later reviewed written proof, maintenance and admin reminder share preserved enrollment history',async t=>{
 const f=await fixture(t);await submitted(f);const effectiveAt='2026-10-28T18:00:00.000Z';
 const outcome=(await f.post({actorId:S,type:'payer.outcome',applicationId:A,externalEventId:'SYN-PORTAL-FINAL',occurredAt:NOW,status:'Active in Network',basis:'phone',reference:'SYN-PORTAL-FINAL-PHONE',summary:'Final participation confirmed.',sourceSummary:'PRIVATE SYNTHETIC final call',effectiveAt,finalConfirmation:true,writtenProofRequested:true,conditionsSatisfied:true,contradictoryHold:false})).body.result;
 const before=structuredClone(f.store.state.payer.submissions),notices=f.store.state.notices.filter(n=>n.kind==='outcome').length;
 f.time(effectiveAt);f.store.tick();assert.equal(f.store.state.applications.find(a=>a.id===A).status,'Active in Network');
 const proofReq=f.store.state.requirements.find(r=>r.proofOutcomeId===outcome.outcomeId);assert(proofReq);
 const v=(await f.post(upload(S,proofReq.id,{receivedAt:effectiveAt}))).body.result.versionId;
 await f.post({actorId:S,type:'review',requirementId:proofReq.id,versionId:v,decision:'approved'});
 await f.post({actorId:S,type:'payer.attach-confirmation',applicationId:A,outcomeId:outcome.outcomeId,versionId:v,occurredAt:effectiveAt,matching:true,confirmedApplicationId:A,confirmedEffectiveAt:effectiveAt});
 assert.equal(f.store.state.tasks.find(t=>t.id===proofReq.taskId).status,'complete');assert.equal(f.store.state.notices.filter(n=>n.kind==='outcome').length,notices);assert.deepEqual(f.store.state.payer.submissions,before);
 const episode=(await f.post({actorId:S,type:'renewal.record',applicationId:A,episodeKey:'SYN-PORTAL-RENEWAL',reference:'SYN-PORTAL-RENEWAL-PROOF',dueAt:'2027-10-28T18:00:00Z'})).body.result;
 await f.post({actorId:S,type:'renewal.start',episodeId:episode.episodeId},400);
 await f.post({actorId:ADMIN,type:'maintenance.set',practiceId:P,enabled:true,reason:'SYNTHETIC explicit maintenance opt-in'});
 await f.post({actorId:ADMIN,type:'renewal.schedule-admin-reminder',episodeId:episode.episodeId,remindAdminAt:effectiveAt,reason:'SYNTHETIC explicit admin timing'});f.store.tick();f.store.tick();assert.equal(f.store.state.operations.adminNotices.length,1);
 const renewal=(await f.post({actorId:S,type:'renewal.start',episodeId:episode.episodeId})).body.result;
 await f.post({actorId:S,type:'renewal.record-work',episodeId:episode.episodeId,taskId:renewal.taskId,occurredAt:effectiveAt,reference:'SYN-PORTAL-RENEWAL-CONTACT',summary:'SYNTHETIC actual maintenance work'});
 assert.deepEqual(f.store.state.payer.submissions,before);assert.equal(f.store.state.operations.renewals[0].workLog.length,1);assert(!(JSON.stringify(await f.workspace(C,'activity'))).includes('RENEWAL-CONTACT'));
});
test('supervisor urgent coverage and permanent transfer keep exact authority, original staff credit and current shell context',async t=>{
 const f=await fixture(t);await submitted(f);const prior=structuredClone(f.store.state.events),task=f.store.state.tasks.find(t=>t.applicationId===A&&t.kind==='followup'&&t.status==='open');
 await f.post({actorId:SUP,type:'practice.set-leave',practiceId:P,onLeave:true,reason:'SYNTHETIC owner absence'});
 await f.post({actorId:SUP,type:'coverage.assign',practiceId:P,taskId:task.id,coverageActorId:N,urgent:true,reason:'SYNTHETIC exact urgent task'});
 const covered=await f.workspace(N,'tasks');assert(covered.actions.some(a=>a.kind==='application.followup'&&a.taskId===task.id));assert(!JSON.stringify(covered).includes('Jordan Ellis'));
 await f.post({actorId:N,type:'payer.followup.record',applicationId:A,taskId:task.id,externalEventId:'SYN-PORTAL-COVERED',occurredAt:NOW,channel:'phone',reference:'SYN-PORTAL-COVERED-CALL',summary:'Payer confirmed continued review.',sourceSummary:'PRIVATE SYNTHETIC covered source',nextAction:'Continue actual follow-up'});
 await f.post({actorId:N,type:'maintenance.set',practiceId:P,enabled:true,reason:'SYNTHETIC forbidden grant expansion'},403);
 await f.post({actorId:SUP,type:'practice.reassign',practiceId:P,newOwnerId:N,reason:'SYNTHETIC whole-practice permanent handoff'});
 assert.deepEqual(f.store.state.events.slice(0,prior.length),prior);assert.equal(f.store.state.practices.find(p=>p.id===P).ownerOnLeave,false);assert.equal(f.store.state.coverage.length,0);
 const current=await f.workspace(N,'tasks');assert.equal(current.data.practice.ownerId,N);assert.equal(current.data.credit.submission,0);assert.equal(current.data.operations.responsibilities.actualCreditsByActor[S].submission,1);assert.equal(current.data.operations.responsibilities.actualCreditsByActor[N].followup,1);
 assert.equal((await f.get('/api/workspace?'+new URLSearchParams({actorId:S,practiceId:P,screen:'tasks'}))).status,403);assert.equal((await f.workspace(C)).data.practice.ownerId,N);
});
test('portal atomic save failure retains unknown receipt until explicit same-key retry; pending confirmation is never manufactured',async t=>{
 const f=await fixture(t),command={...upload(),key:'SYN-PORTAL-AUDIT-RETRY'},before=readFileSync(f.store.path,'utf8');f.store.beforeCommit=()=>{throw Error('SYNTHETIC audit failure');};
 await f.post(command,500);assert.equal(readFileSync(f.store.path,'utf8'),before);assert.equal(f.store.state.versions.filter(v=>v.requirementId==='req-w9').length,0);
 const unknown=await f.get('/api/recovery?'+new URLSearchParams({actorId:C,key:command.key}));assert.deepEqual(unknown.body,{state:'unknown',operation:{version:1,actorId:C,key:command.key}});
 f.store.beforeCommit=undefined;await f.post(command);await f.post(command);assert.equal(f.store.state.events.filter(e=>e.type==='document.received').length,1);
});
test('portal serves its current functional shell assets and leaves current policy/configuration gates closed',async t=>{
 const f=await fixture(t);const root=await f.raw('GET','/');assert.equal(root.text,readFileSync(new URL('../public-journeys/index.html',import.meta.url),'utf8'));
 for(const [path,file] of [['/app.js','app.js'],['/commands.mjs','commands.mjs']]){const res=await f.raw('GET',path);assert.equal(res.text,readFileSync(new URL('../public-journeys/'+file,import.meta.url),'utf8'));}
 const config=await f.workspace(ADMIN,'configuration');assert.deepEqual(config.environment.policyGates,['N02','O03','Q06','R06','T07']);assert.equal(config.environment.productionConnections,false);assert.equal(config.environment.taskDistribution,false);assert.deepEqual(config.actions,[]);
 assert.equal((await f.get('/api/workspace?'+new URLSearchParams({actorId:C,practiceId:P,screen:'configuration'}))).status,403);
});
test('actual initial submission credit stays distinct from status, approval, confirmation and effective activation',async t=>{
 const f=await fixture(t);const initial=await submitted(f);await f.post(initial.command);
 for(const [index,status] of ['Dependent On','In Review'].entries()){const at=`2026-10-28T17:0${index+1}:00.000Z`;f.time(at);await f.post({actorId:S,type:'payer.status',applicationId:A,status,occurredAt:at,reference:`SYN-PORTAL-STATUS-${index}`,sourceSummary:'SYNTHETIC actual scoped status observation'});}
 f.time('2026-10-28T17:03:00.000Z');await f.post({actorId:S,type:'payer.outcome',applicationId:A,status:'Approved',basis:'phone',occurredAt:'2026-10-28T17:03:00.000Z',reference:'SYN-PORTAL-APPROVAL',externalEventId:'SYN-PORTAL-APPROVAL-ID',summary:'Payer approved the application.',sourceSummary:'SYNTHETIC actual approval reference'});
 const effectiveAt='2026-10-28T17:04:00.000Z';f.time(effectiveAt);await f.post({actorId:S,type:'payer.outcome',applicationId:A,status:'Active in Network',basis:'phone',occurredAt:effectiveAt,reference:'SYN-PORTAL-ACTIVE',externalEventId:'SYN-PORTAL-ACTIVE-ID',summary:'Final participation confirmed.',sourceSummary:'SYNTHETIC actual final confirmation',effectiveAt,finalConfirmation:true,writtenProofRequested:true,conditionsSatisfied:true,contradictoryHold:false});f.store.tick();
 const events=f.store.state.events.filter(e=>e.applicationId===A);for(const type of ['payer.status-recorded','payer.outcome-recorded','payer.activated']){assert(events.some(e=>e.type===type));assert(events.filter(e=>e.type===type).every(e=>e.credit===null));}
 assert.equal(events.filter(e=>e.type==='payer.submitted'&&e.credit==='submission').length,1);assert.equal(f.store.state.payer.submissions.length,1);assert.equal((await f.workspace(S,'tasks')).data.credit.submission,1);
});
function feedbackShell(f,workspace,storage=new Map()){
 const source=readFileSync(new URL('../public-journeys/app.js',import.meta.url),'utf8');
 const feedback=source.slice(source.indexOf('let feedbackContext;'),source.indexOf('async function refresh('));
 const protocol=source.slice(source.indexOf('async function api('),source.indexOf('function controlsBusy('));
 const post=source.slice(source.indexOf('async function postPending('),source.indexOf('function renderRecovery('));
 const state={actorId:C,practiceId:P,workspace,pending:{},drafts:new Map()},document=new EventTarget(),events=[];document.addEventListener('phorzen:document-interaction',e=>events.push(e.detail));
 let ctx,strip=false;
 ctx=vm.createContext({state,document,CustomEvent,URLSearchParams,createDocumentFeedbackObserver,localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},
  clearPending:id=>delete state.pending[id],main:{replaceChildren(){}},node:()=>({}),
  fetch:async(path,options)=>{if(path==='/api/command'){const result=await f.post(JSON.parse(options.body));return {ok:true,status:200,json:async()=>strip?{ok:true}:result.body};}const result=await f.get(path);return {ok:result.status===200,status:result.status,json:async()=>result.body};},
  recovery:async pending=>(await f.get('/api/recovery?'+new URLSearchParams({actorId:pending.command.actorId,key:pending.command.key}))).body,
  refresh:async()=>{state.workspace=await f.workspace(C);await ctx.synchronizeDocumentFeedback(state.workspace);}});
 vm.runInContext(protocol+'\n'+feedback+'\n'+post,ctx);return {ctx,state,events,storage,stripAcknowledgement(){strip=true;}};
}
test('actual J1 save/recovery and wired observer share one portal: bad acknowledgement recovers once, reload hydrates without replay',async t=>{
 const f=await fixture(t),shell=feedbackShell(f,await f.workspace(C));await shell.ctx.synchronizeDocumentFeedback(shell.state.workspace);assert.deepEqual(shell.events,[]);
 const command={...upload(),key:'SYN-COUPLED-PORTAL-UPLOAD'},pending={command,practiceId:P,draftId:'SYN-OWN-DRAFT',acknowledgementVersion:1};shell.state.pending[C]=pending;shell.state.drafts.set(pending.draftId,'SYNTHETIC draft');shell.state.drafts.set('SYN-OTHER-DRAFT','SYNTHETIC unrelated');shell.stripAcknowledgement();
 assert.equal((await shell.ctx.postPending(pending)).confirmed,true);assert.equal(shell.state.pending[C],undefined);assert(!shell.state.drafts.has(pending.draftId));assert(shell.state.drafts.has('SYN-OTHER-DRAFT'));assert.deepEqual(shell.events.map(e=>e.type),['DocumentReceived']);
 const version=f.store.state.versions.find(v=>v.requirementId==='req-w9').id;await f.post({actorId:S,type:'review',requirementId:'req-w9',versionId:version,decision:'approved'});await shell.ctx.synchronizeDocumentFeedback(await f.workspace(C));await shell.ctx.synchronizeDocumentFeedback(await f.workspace(C));assert.deepEqual(shell.events.map(e=>e.type),['DocumentReceived','StaffDocumentApproved']);
 const reloaded=feedbackShell(f,await f.workspace(C),shell.storage);await reloaded.ctx.synchronizeDocumentFeedback(reloaded.state.workspace);assert.deepEqual(reloaded.events,[]);assert.equal(f.store.state.events.filter(e=>e.type==='document.received').length,1);assert.equal(f.store.state.events.filter(e=>e.type==='document.reviewed'&&e.details.versionId===version).length,1);
});
test('J1 protocol, result/recovery validators and postPending remain byte-identical to accepted source',()=>{
 const current=readFileSync(new URL('../public-journeys/app.js',import.meta.url),'utf8'),accepted=readFileSync(new URL('./fixtures/baselines/7b02d26a9b2e609861f07179430f45ef862fa80f--public-journeys_app.js.txt',import.meta.url),'utf8');
 for(const [start,end] of [['async function api(','function controlsBusy('],['async function postPending(','function renderRecovery('],['function renderRecovery(','byId(\'identity\').addEventListener']])assert.equal(current.slice(current.indexOf(start),current.indexOf(end)),accepted.slice(accepted.indexOf(start),accepted.indexOf(end)));
});
