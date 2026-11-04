import test from 'node:test';
import assert from 'node:assert/strict';
import {createDeployment} from '../staging/deployment.mjs';
import {sessionCookie} from '../staging/sessions.mjs';
import {portalModel,route} from '../web/portal-model.mjs';
import {commandAcknowledged} from '../web/acknowledgements.mjs';
import {fixture,input,registry,clock,principal,token,subjects,sessionId} from './helpers/staging-fixture.mjs';
import {digest} from '../staging/config.mjs';
const bytes=Buffer.from('SYNTHETIC exact private file');
const metadata={key:'full-object-upload-1',requirementId:'req-w9',synthetic:true,bytes:bytes.length,digest:digest(bytes),contentType:'text/plain',fileName:'synthetic-w9.txt',receivedAt:'2026-10-28T11:00:00Z'};
async function setup(){const f=await fixture();f.objects.read=async({objectKey})=>f.objects.body.get(objectKey);f.objects.body=new Map();return f;}
async function uploaded(f,who='client',extra={}){const a=await f.storage.prepare(principal(who),{...metadata,...extra}),i=f.db.row.payload.uploads.find(x=>x.id===a.intentId);f.objects.objects.set(i.objectKey,{private:true,projectRef:input.projectRef,bucket:i.bucket,objectKey:i.objectKey,bytes:bytes.length,digest:digest(bytes),contentType:'text/plain',validation:'accepted'});f.objects.body.set(i.objectKey,new Uint8Array(bytes));return a;}
test('object finalization joins exact saved bytes, domain receipt/audit/task and feedback once',async()=>{
 const f=await setup(),a=await uploaded(f);assert.equal(f.db.row.payload.state.versions.length,1);const result=await f.storage.finalize(principal('client'),{intentId:a.intentId});assert.equal(result.result.state,'confirmed');
 const row=f.db.snapshot(),v=row.payload.state.versions.find(x=>x.id===result.result.versionId),b=row.payload.state.blobs.find(x=>x.id===v.blobId);assert.equal(b.digest,metadata.digest);assert.equal(b.content,bytes.toString());assert.equal(v.status,'pending');assert.equal(row.payload.state.events.filter(x=>x.type==='document.received').length,1);
 const replay=await f.storage.finalize(principal('client'),{intentId:a.intentId});assert.equal(replay.replayed,true);assert.equal(replay.result.versionId,v.id);assert.deepEqual(f.db.snapshot(),row);
 const feed=await f.store.read(principal('client'),{kind:'feedback',practiceId:'p1'});assert.deepEqual(feed.events.map(x=>x.type),['DocumentReceived']);
 await f.store.command(principal('staff'),{type:'review',key:'full-private-review-1',requirementId:'req-w9',versionId:v.id,decision:'approved'});
 assert.deepEqual((await f.store.read(principal('client'),{kind:'feedback',practiceId:'p1'})).events.map(x=>x.type),['DocumentReceived','StaffDocumentApproved']);
});
test('finalization audit failure preserves object and retry key, no received event until durable save',async()=>{
 const f=await setup(),a=await uploaded(f);await f.storage.verify(principal('client'),{intentId:a.intentId});const prior=f.db.snapshot();f.db.hook=async stage=>{if(stage==='beforeCommit')throw Error('audit fault');};
 await assert.rejects(()=>f.storage.finalize(principal('client'),{intentId:a.intentId}));assert.deepEqual(f.db.snapshot(),prior);assert.equal(f.db.row.payload.state.events.some(x=>x.type==='document.received'),false);
 f.db.hook=async()=>{};await f.storage.finalize(principal('client'),{intentId:a.intentId});assert.equal(f.db.row.payload.state.events.filter(x=>x.type==='document.received').length,1);
});
test('finalization post-commit loss recovers same exact version and permits private authorized inspection',async()=>{
 const f=await setup(),a=await uploaded(f);await f.storage.verify(principal('client'),{intentId:a.intentId});f.db.hook=async stage=>{if(stage==='afterCommit')throw Error('lost ACK');};
 await assert.rejects(()=>f.storage.finalize(principal('client'),{intentId:a.intentId}),e=>e.code==='COMMIT_OUTCOME_UNCERTAIN');f.db.hook=async()=>{};
 const retry=await f.storage.finalize(principal('client'),{intentId:a.intentId});assert.equal(retry.replayed,true);const data=await f.storage.download(principal('staff'),{versionId:retry.result.versionId});assert.deepEqual(Buffer.from(data.bytes),bytes);await assert.rejects(()=>f.storage.download(principal('other'),{versionId:retry.result.versionId}));
});
test('private finalizer rejects noncanonical, mismatched or non-synthetic bytes without receipt',async()=>{
 for(const content of ['SYNTHETIC trailing\n','real document','SYNTHETIC replaced']){const f=await setup(),a=await uploaded(f);const i=f.db.row.payload.uploads[0];f.objects.body.set(i.objectKey,new Uint8Array(Buffer.from(content)));await assert.rejects(()=>f.storage.finalize(principal('client'),{intentId:a.intentId}));assert.equal(f.db.row.payload.state.events.some(x=>x.type==='document.received'),false);}
});
test('staff external receipt uses same finalizer and one client-safe per-version gate',async()=>{
 const f=await setup(),a=await uploaded(f,'staff');const r=await f.storage.finalize(principal('staff'),{intentId:a.intentId});const v=f.db.row.payload.state.versions.find(x=>x.id===r.result.versionId);assert.equal(v.source,'email');assert.equal(v.uploaderId,'staff-maya');assert.equal(v.onBehalfOfId,'client-avery');
});
test('auth sign-in requires verified provider token and binding, sets HttpOnly cookie, and never returns token',async()=>{
 const f=await fixture();f.auth.signIn=async()=>({accessToken:token()});f.auth.signOut=async()=>({revoked:true});
 const deployment=await createDeployment({input,verifiedTargets:registry,clock,providers:{postgres:async()=>f.db,auth:async()=>f.auth,storage:async()=>f.objects}});
 const response=await deployment.fetch(new Request(input.origin+'/api/auth/sign-in',{method:'POST',headers:{origin:input.origin,'content-type':'application/json'},body:JSON.stringify({email:'staff@synthetic.invalid',password:'synthetic-local-only'})}));
 assert.equal(response.status,200);const body=await response.json(),cookie=response.headers.get('set-cookie');assert.equal(body.actor.id,'staff-maya');assert.equal(body.accessToken,undefined);assert.match(cookie,/Secure; HttpOnly; SameSite=Strict/);
 const current=await deployment.fetch(new Request(input.origin+'/api/session',{headers:{cookie:cookie.split(';')[0]}}));assert.equal(current.status,200);assert.equal((await current.json()).actor.id,'staff-maya');
 const rejected=await deployment.fetch(new Request(input.origin+'/api/session',{headers:{cookie:sessionCookie+'=unsigned'}}));assert.equal(rejected.status,401);
});
test('unconfigured health is explicit and configured mocks never claim production readiness',async()=>{
 const f=await fixture();let r=await f.call('/api/health');assert.equal(r.status,503);assert.equal((await r.json()).productionReady,false);
 f.db.probe=f.auth.probe=f.objects.probe=async()=>({ready:true});f.auth.signIn=async()=>({accessToken:token()});f.auth.signOut=async()=>({revoked:true});f.objects.read=async()=>bytes;
 const d=await createDeployment({input,verifiedTargets:registry,clock,providers:{postgres:async()=>f.db,auth:async()=>f.auth,storage:async()=>f.objects}});r=await d.fetch(new Request(input.origin+'/api/health'));const health=await r.json();assert.equal(health.ready,true);assert.equal(health.productionReady,false);assert.equal(health.features.realDocuments,false);
});
test('R15 view model uses safe exact domain IDs and does not infer confirmation from status text',async()=>{
 const f=await fixture();const w=await f.store.read(principal('client'),{kind:'workspace',practiceId:'p1',screen:'documents'}),prior=structuredClone(w);const m=portalModel(w);assert.equal(m.checks.approved,1);assert.equal(m.milestones.sent,0);assert.equal(m.milestones.confirmed,0);assert.deepEqual(w,prior);
 w.data.applications[0].status='Approved';assert.equal(portalModel(w).milestones.confirmed,0);assert.throws(()=>route('#/client/provider/../../private'));assert.throws(()=>route('#/admin/anything'));
});
test('R15 acknowledgement preserves J1 malformed matching and adds exact whole-practice transfer',()=>{
 const pending={acknowledgementVersion:1,practiceId:'p1',command:{actorId:'admin-robin',key:'reassign-operation',type:'practice.reassign',practiceId:'p1',newOwnerId:'staff-noah'}};
 assert.equal(commandAcknowledged(pending,{}),false);const data={ok:true,replayed:false,operation:{version:1,actorId:'admin-robin',key:'reassign-operation'},result:{practiceId:'p1',ownerId:'staff-noah',affectedOpenTaskIds:['task-w9']}};assert.equal(commandAcknowledged(pending,data),true);data.result.ownerId='staff-maya';assert.equal(commandAcknowledged(pending,data),false);
});
