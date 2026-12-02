import test from 'node:test';
import assert from 'node:assert/strict';
import {validateConfig,digest} from '../staging/config.mjs';
import {createDeployment} from '../staging/deployment.mjs';
import entry from '../api/index.mjs';
import {PostgresStore,sql} from '../staging/postgres-store.mjs';
import {createIdentityBoundary} from '../staging/identity.mjs';
import {execute} from '../build/domain/service.js';
import {fixture,input,registry,config,clock,principal,token,subjects,sessionId,jwk,authProvider,ProtocolDatabase,deferred} from './helpers/staging-fixture.mjs';

const open=(key='staging-operation-1',extra={})=>({type:'support.open',key,practiceId:'p1',subject:'Synthetic request',text:'SYNTHETIC support request only',...extra});
const upload=(extra={})=>({key:'private-upload-operation-1',requirementId:'req-w9',synthetic:true,bytes:24,digest:digest('SYNTHETIC PRIVATE BYTES!'),contentType:'text/plain',...extra});
const savedObject=(intent,extra={})=>({projectRef:config.projectRef,private:true,bucket:intent.bucket,objectKey:intent.objectKey,bytes:intent.bytes,digest:intent.digest,contentType:intent.contentType,validation:'accepted',...extra});
const response=async r=>({status:r.status,body:await r.json()});

test('staging default Vercel entrypoint is unavailable without installed real providers',async()=>{
  const r=await response(await entry.fetch(new Request(input.origin)));
  assert.equal(r.status,503);assert.equal(r.body.confirmed,false);
});
for(const [name,override,allow] of [
  ['live Supabase',{projectRef:'eytylcxdpdurkiulwfsw'},registry],
  ['live Vercel',{vercelProjectId:'prj_KoUnBIH6tijMnUkVkrGLuheuMKfS'},registry],
  ['missing registry',{},[]],['unverified registry',{},[{...registry[0],verified:false}]],
  ['mismatched origin',{origin:'https://example.invalid/other'},registry],
  ['wrong storage/auth host',{supabaseOrigin:'https://example.invalid'},registry],
  ['wrong issuer',{issuer:'https://example.invalid'},registry],
  ['real data mode',{dataClass:'real'},registry],['delivery enabled',{delivery:'email'},registry],
  ...['email','authEmailSends','sms','push','payments','webhooks','capi','payerAutomation','scheduledJobs','automaticTicks','taskDistribution','productionConnections'].map(k=>[k,{[k]:true},registry])
])test(`staging refuses ${name} before any provider construction`,async()=>{
  let calls=0;const f=async()=>{calls++;throw Error('must not connect');};
  await assert.rejects(()=>createDeployment({input:{...input,...override},verifiedTargets:allow,providers:{postgres:f,auth:f,storage:f}}));assert.equal(calls,0);
});
test('staging target/config validates only exact explicit server registry tuple',()=>{
  assert.equal(validateConfig(input,registry).projectRef,input.projectRef);
  assert.throws(()=>validateConfig({...input,environmentId:'another-stage'},registry));
  assert.throws(()=>validateConfig({...input,email:undefined},registry));
});

for(const [name,changes,head] of [
 ['wrong issuer',{iss:'https://example.invalid'}],['wrong audience',{aud:'anon'}],['expired',{exp:1}],['future issuance',{iat:9999999999}],['future nbf',{nbf:9999999999}],['missing session',{session_id:null}],['anonymous',{is_anonymous:true}],['service role',{role:'service_role'}],['forged algorithm',{}, {alg:'none'}],['HS algorithm',{}, {alg:'HS256'}],['untrusted kid',{}, {kid:'elsewhere'}],['untrusted key URL',{}, {jku:'https://example.invalid'}]
])test(`staging session rejects ${name}`,async()=>{
  const f=await fixture();const r=await response(await f.call('/api/session',{accessToken:token('staff',changes,head)}));assert.equal(r.status,401);assert.equal(f.db.row.revision,0);
});
test('staging signature tampering is rejected before session verification',async()=>{
  const provider=authProvider();let calls=0;provider.checkSession=async()=>{calls++;throw Error('not reached');};
  const identity=createIdentityBoundary({config,provider,now:()=>Date.parse(clock.now())});
  const parts=token().split('.');parts[2]=`${parts[2][0]==='A'?'B':'A'}${parts[2].slice(1)}`;
  await assert.rejects(()=>identity(new Request(input.origin,{headers:{authorization:`Bearer ${parts.join('.')}`}})));assert.equal(calls,0);
});
test('staging revocation and missing/disabled/duplicate binding fail closed',async()=>{
  const f=await fixture();f.auth.revoked.add(subjects.staff);
  assert.equal((await f.call('/api/session')).status,401);f.auth.revoked.clear();
  f.db.row.payload.bindings.find(b=>b.subject===subjects.staff).enabled=false;
  assert.equal((await f.call('/api/session')).status,403);
  f.db.row.payload.bindings.find(b=>b.subject===subjects.staff).enabled=true;
  f.db.row.payload.bindings.push({...f.db.row.payload.bindings.find(b=>b.subject===subjects.staff)});
  assert.equal((await f.call('/api/session')).status,403);
});
for(const name of ['x-actor-id','x-user-id','x-practice-id','x-synthetic-identity'])test(`staging never accepts ${name} identity`,async()=>{
  const f=await fixture();assert.equal((await f.call('/api/session',{headers:{[name]:'admin-robin'}})).status,401);
});
test('staging ignores JWT metadata for authority and rejects request identity overrides',async()=>{
  const f=await fixture();const jwt=token('client',{user_metadata:{role:'admin',actorId:'admin-robin',practiceIds:['p2']},app_metadata:{role:'admin'}});
  const r=await response(await f.call('/api/session',{role:'client',accessToken:jwt}));assert.equal(r.body.actor.role,'client');
  assert.equal((await f.call('/api/view?actorId=admin-robin',{role:'client'})).status,403);
  assert.equal((await f.call('/api/command',{role:'client',method:'POST',data:open('impersonation-test-1',{actorId:'admin-robin'})})).status,403);
  assert.equal(f.db.row.revision,0);
});
test('staging client and staff reads enforce current tenant and ownership, not UI controls',async()=>{
  const f=await fixture();
  assert.equal((await f.call('/api/view?practiceId=p2',{role:'client'})).status,403);
  assert.equal((await f.call('/api/command',{role:'client',method:'POST',data:open('cross-tenant-test-1',{practiceId:'p2'})})).status,403);
  const r=await response(await f.call('/api/workspace?practiceId=p1&screen=documents',{role:'client'}));
  assert.deepEqual(r.body.authorizedPracticeChoices.map(p=>p.id),['p1']);assert.equal(JSON.stringify(r.body).includes('Cedar Care'),false);
  f.db.row.payload.state.practices.find(p=>p.id==='p1').ownerId='staff-noah';
  assert.equal((await f.call('/api/view?practiceId=p1')).status,403);assert.equal((await f.call('/api/command',{method:'POST',data:open()})).status,403);
});
test('staging admin binding ceiling filters practice choice labels',async()=>{
  const f=await fixture();f.db.row.payload.bindings.find(b=>b.subject===subjects.admin).practiceIds=['p1'];
  const r=await response(await f.call('/api/workspace?practiceId=p1',{role:'admin'}));assert.equal(r.status,200);
  assert.deepEqual(r.body.authorizedPracticeChoices.map(p=>p.id),['p1']);assert.equal((await f.call('/api/view?practiceId=p2',{role:'admin'})).status,403);
});
test('staging HTTP writes require exact origin, JSON and bounded body; errors redact drafts',async()=>{
  const f=await fixture();
  assert.equal((await f.call('/api/command',{method:'POST',data:open(),headers:{origin:'https://example.invalid/other'}})).status,403);
  assert.equal((await f.call('/api/command',{method:'POST',data:open(),headers:{'content-type':'text/plain'}})).status,415);
  assert.equal((await f.call('/api/command',{method:'POST',data:open('oversized-operation',{text:'x'.repeat(45000)})})).status,413);
  const malformed=await f.fetch(new Request(`${input.origin}/api/command`,{method:'POST',headers:{authorization:`Bearer ${token()}`,origin:input.origin,'content-type':'application/json'},body:'{'}));assert.equal(malformed.status,400);
  f.db.hook=async()=>{throw Error('raw internal draft SECRET');};
  const r=await response(await f.call('/api/command',{method:'POST',data:open()}));assert.equal(r.status,503);assert.equal(JSON.stringify(r.body).includes('SECRET'),false);
});

test('staging one committed command has matching durable receipt and safe audit before HTTP success',async()=>{
  const f=await fixture();const r=await response(await f.call('/api/command',{method:'POST',data:open()}));
  assert.equal(r.status,200);assert.equal(r.body.ok,true);assert.deepEqual(r.body.operation,{version:1,actorId:'staff-maya',key:'staging-operation-1'});
  assert.equal(f.db.row.payload.state.threads.length,1);assert.equal(f.db.row.payload.state.receipts['staff-maya:staging-operation-1'].result.threadId,r.body.result.threadId);
  assert.equal(f.db.row.payload.state.events.filter(e=>e.type==='support.opened').length,1);
  assert.equal(f.db.row.revision,1);assert.equal(f.db.log.some(x=>x.text===sql.lock),true);
});
test('staging two independent Function/store instances serialize 20 duplicate commands once',async()=>{
  const f=await fixture();const outcomes=await Promise.all(Array.from({length:20},(_,i)=>(i%2?f.store:f.store2).command(principal('staff'),open())));
  assert.equal(outcomes.filter(x=>!x.replayed).length,1);assert.equal(new Set(outcomes.map(x=>x.result.threadId)).size,1);assert.equal(f.db.row.revision,1);assert.equal(f.db.row.payload.state.threads.length,1);
});
test('staging concurrent distinct commands preserve both writes/global IDs without lost update',async()=>{
  const f=await fixture();const rs=await Promise.all([f.store.command(principal('staff'),open('distinct-command-1')),f.store2.command(principal('staff'),open('distinct-command-2'))]);
  assert.equal(f.db.row.payload.state.threads.length,2);assert.equal(new Set(rs.map(x=>x.result.threadId)).size,2);assert.equal(f.db.row.revision,2);
});
test('staging duplicate key with changed payload conflicts and preserves first receipt',async()=>{
  const f=await fixture();await f.store.command(principal('staff'),open());const before=f.db.snapshot();
  await assert.rejects(()=>f.store2.command(principal('staff'),open('staging-operation-1',{text:'different'})),e=>e.code==='IDEMPOTENCY_CONFLICT');assert.deepEqual(f.db.snapshot(),before);
});
for(const stage of ['beforeWrite','afterWrite','beforeCommit'])test(`staging ${stage} failure rolls back domain/audit/receipt/outbox together`,async()=>{
  const f=await fixture(),before=f.db.snapshot();f.db.hook=async at=>{if(at===stage)throw Error('simulated DB failure');};
  const r=await response(await f.call('/api/command',{method:'POST',data:open()}));assert.equal(r.status,503);assert.equal(r.body.confirmed,false);assert.deepEqual(f.db.snapshot(),before);
  f.db.hook=async()=>{};
  const recovery=await f.store2.read(principal('staff'),{kind:'recovery',key:'staging-operation-1'});assert.equal(recovery.state,'unknown');
  const retried=await f.store2.command(principal('staff'),open());assert.equal(retried.replayed,false);assert.equal(f.db.row.payload.state.threads.length,1);
});
test('staging COMMIT ack loss stays uncertain and restart recovery returns same receipt, no duplicate',async()=>{
  const f=await fixture();f.db.hook=async at=>{if(at==='afterCommit')throw Error('socket lost after DB COMMIT');};
  const r=await response(await f.call('/api/command',{method:'POST',data:open()}));assert.equal(r.status,503);assert.equal(r.body.code,'COMMIT_OUTCOME_UNCERTAIN');assert.equal(r.body.confirmed,false);
  f.db.hook=async()=>{};const restarted=new PostgresStore({config,pool:f.db,clock});
  const recovered=await restarted.read(principal('staff'),{kind:'recovery',key:'staging-operation-1'});assert.equal(recovered.state,'confirmed');
  const retry=await restarted.command(principal('staff'),open());assert.equal(retry.replayed,true);assert.equal(retry.result.threadId,recovered.result.threadId);assert.equal(f.db.row.payload.state.threads.length,1);assert.equal(f.db.row.revision,1);assert.equal(f.db.released.includes(true),true);
});
test('staging read-only views/feed/recovery never expose uncommitted audit or receipt during failed COMMIT',async()=>{
  const f=await fixture(),entered=deferred(),resume=deferred(),before=f.db.snapshot();
  f.db.hook=async at=>{if(at==='beforeCommit'){entered.resolve();await resume.promise;throw Error('COMMIT rollback');}};
  const pending=f.store.command(principal('staff'),open());await entered.promise;
  const [view,recovery,feed]=await Promise.all([f.store2.read(principal('staff'),{kind:'view',practiceId:'p1'}),f.store2.read(principal('staff'),{kind:'recovery',key:'staging-operation-1'}),f.store2.read(principal('client'),{kind:'feedback',practiceId:'p1'})]);
  assert.equal(view.threads.length,0);assert.equal(recovery.state,'unknown');assert.equal(JSON.stringify(feed).includes('support.opened'),false);
  resume.resolve();await assert.rejects(()=>pending);assert.deepEqual(f.db.snapshot(),before);
});
test('staging wrong database sentinel fails before any state write, even if pool label claims target',async()=>{
  const f=await fixture();f.db.sentinel.project_ref='eytylcxdpdurkiulwfsw';
  await assert.rejects(()=>f.store.command(principal('staff'),open()),e=>e.code==='DATABASE_SENTINEL_MISMATCH');assert.equal(f.db.log.some(x=>x.text===sql.write),false);
});
test('staging foreign provider target is refused without connection or key reads',()=>{
  assert.throws(()=>new PostgresStore({config,pool:{kind:'postgres',projectRef:'eytylcxdpdurkiulwfsw'}}));
  assert.throws(()=>createIdentityBoundary({config,provider:{kind:'auth',projectRef:'wrong'}}));
});
test('staging recovery obeys current binding and ownership after receipt was saved',async()=>{
  const f=await fixture();await f.store.command(principal('staff'),open());
  f.db.row.payload.state.practices.find(p=>p.id==='p1').ownerId='staff-noah';
  await assert.rejects(()=>f.store2.read(principal('staff'),{kind:'recovery',key:'staging-operation-1'}));
});
test('staging disables direct synthetic upload, local clock and mock-effect public commands',async()=>{
  const f=await fixture();for(const type of ['upload','local.retry-activation','effect.run'])assert.equal((await f.call('/api/command',{role:'admin',method:'POST',data:{type,key:'disabled-command-1'}})).status,400);
  assert.equal(f.db.row.revision,0);
});

test('staging private upload intent retries preserve one object identity and no received event/credit',async()=>{
  const f=await fixture(),before=f.db.snapshot();
  const a=await f.storage.prepare(principal('client'),upload()),b=await f.storage.prepare(principal('client'),upload());
  assert.equal(a.intentId,b.intentId);assert.equal(a.documentReceived,false);assert.equal(f.db.row.payload.uploads.length,1);assert.deepEqual(f.db.row.payload.state,before.payload.state);assert.equal(f.objects.calls.every(c=>c.overwrite===false),true);
  await assert.rejects(()=>f.storage.prepare(principal('client'),upload({bytes:25})),e=>e.code==='IDEMPOTENCY_CONFLICT');
});
test('staging storage checks tenant, current task authority and intent subject',async()=>{
  const f=await fixture();await assert.rejects(()=>f.storage.prepare(principal('client'),upload({requirementId:'req-cedar'})));
  const a=await f.storage.prepare(principal('client'),upload());
  await assert.rejects(()=>f.storage.verify(principal('other'),{intentId:a.intentId}));
  f.db.row.payload.bindings.find(b=>b.subject===subjects.client).enabled=false;
  await assert.rejects(()=>f.storage.prepare(principal('client'),upload()));
});
test('staging abandoned upload is actor-scoped, private bytes are removed, and the old intent cannot finalize',async()=>{
  const f=await fixture(),a=await f.storage.prepare(principal('client'),upload()),intent=f.db.row.payload.uploads[0],before=f.db.snapshot();f.objects.read=async()=>new Uint8Array(Buffer.from('SYNTHETIC PRIVATE BYTES!'));f.objects.objects.set(intent.objectKey,savedObject(intent));
  await assert.rejects(()=>f.storage.abandon(principal('other'),{intentId:a.intentId}),e=>e.code==='UPLOAD_INTENT_UNAVAILABLE');
  const result=await f.call('/api/storage/abandon',{role:'client',method:'POST',data:{intentId:a.intentId}});
  assert.equal(result.status,200);assert.deepEqual(await result.json(),{ok:true,intentId:a.intentId,state:'abandoned',documentReceived:false});
  assert.equal(f.db.row.payload.uploads[0].state,'abandoned');assert.equal(f.objects.objects.has(intent.objectKey),false);assert.deepEqual(f.db.row.payload.state,before.payload.state);
  await assert.rejects(()=>f.storage.finalize(principal('client'),{intentId:a.intentId}),e=>e.code==='UPLOAD_INTENT_ABANDONED');
  await assert.rejects(()=>f.storage.verify(principal('client'),{intentId:a.intentId}),e=>e.code==='UPLOAD_INTENT_ABANDONED');
  const replacement=await f.storage.prepare(principal('client'),upload({key:'private-upload-replacement'}));assert.notEqual(replacement.intentId,a.intentId);
});
test('staging cannot abandon an upload after its domain receipt is finalized',async()=>{
  const f=await fixture(),a=await f.storage.prepare(principal('client'),upload()),intent=f.db.row.payload.uploads[0];intent.state='domain-finalized';intent.versionId='synthetic-final-version';
  await assert.rejects(()=>f.storage.abandon(principal('client'),{intentId:a.intentId}),e=>e.code==='UPLOAD_ALREADY_FINALIZED');
  assert.equal(f.db.row.payload.uploads[0].state,'domain-finalized');
});
for(const [name,bad] of [['bytes',{bytes:25}],['digest',{digest:'0'.repeat(64)}],['private',{private:false}],['scope',{objectKey:'other/key'}],['target',{projectRef:'eytylcxdpdurkiulwfsw'}],['scanner',{validation:'pending'}]])test(`staging private object verification rejects ${name} mismatch without domain finalization`,async()=>{
  const f=await fixture(),a=await f.storage.prepare(principal('client'),upload()),intent=f.db.row.payload.uploads[0];f.objects.objects.set(intent.objectKey,savedObject(intent,bad));
  await assert.rejects(()=>f.storage.verify(principal('client'),{intentId:a.intentId}),e=>e.code==='OBJECT_NOT_VERIFIED');assert.equal(f.db.row.payload.uploads[0].state,'pending');assert.equal(f.db.row.payload.state.versions.length,1);
});
test('staging verified object retry is idempotent, durable and expressly not document approval/receipt',async()=>{
  const f=await fixture(),a=await f.storage.prepare(principal('client'),upload()),intent=f.db.row.payload.uploads[0],domain=structuredClone(f.db.row.payload.state);f.objects.objects.set(intent.objectKey,savedObject(intent));
  const b=await f.storage.verify(principal('client'),{intentId:a.intentId}),revision=f.db.row.revision;
  const c=await f.storage.verify(principal('client'),{intentId:a.intentId});assert.deepEqual(b,c);assert.equal(f.db.row.revision,revision);assert.equal(b.documentReceived,false);assert.equal(b.domainFinalization,'not-enabled');assert.deepEqual(f.db.row.payload.state,domain);
});
test('staging object HEAD success followed by commit failure stays pending and retryable',async()=>{
  const f=await fixture(),a=await f.storage.prepare(principal('client'),upload()),intent=f.db.row.payload.uploads[0];f.objects.objects.set(intent.objectKey,savedObject(intent));
  f.db.hook=async at=>{if(at==='beforeCommit')throw Error('no metadata commit');};await assert.rejects(()=>f.storage.verify(principal('client'),{intentId:a.intentId}));assert.equal(f.db.row.payload.uploads[0].state,'pending');
  f.db.hook=async()=>{};assert.equal((await f.storage.verify(principal('client'),{intentId:a.intentId})).state,'object-verified');
});
test('staging mint capability failure retains saved intent and retries only capability',async()=>{
  const f=await fixture(),original=f.objects.createUpload;f.objects.createUpload=async()=>{throw Error('provider temporarily unavailable');};
  await assert.rejects(()=>f.storage.prepare(principal('client'),upload()));assert.equal(f.db.row.payload.uploads.length,1);const id=f.db.row.payload.uploads[0].id;
  f.objects.createUpload=original;const a=await f.storage.prepare(principal('client'),upload());assert.equal(a.intentId,id);assert.equal(f.db.row.payload.uploads.length,1);
});
test('staging private capability cannot point at unrelated host or bucket',async()=>{
  const f=await fixture();f.objects.createUpload=async x=>({...x,projectRef:config.projectRef,private:true,url:'https://example.invalid'});
  await assert.rejects(()=>f.storage.prepare(principal('client'),upload()),e=>e.code==='INVALID_STORAGE_CAPABILITY');
});
test('staging capability URL must contain the exact reserved private object key',async()=>{
  const f=await fixture();f.objects.createUpload=async x=>({...x,projectRef:config.projectRef,private:true,url:`${config.supabaseOrigin}/storage/v1/object/upload/sign/${x.bucket}/another-object`});
  await assert.rejects(()=>f.storage.prepare(principal('client'),upload()),e=>e.code==='INVALID_STORAGE_CAPABILITY');
});
test('staging revocation during provider capability mint denies its return after fresh read',async()=>{
  const f=await fixture(),entered=deferred(),resume=deferred(),original=f.objects.createUpload;
  f.objects.createUpload=async function(x){entered.resolve();await resume.promise;return original.call(this,x);};
  const pending=f.storage.prepare(principal('client'),upload());await entered.promise;
  f.db.row.payload.bindings.find(x=>x.subject===subjects.client).enabled=false;
  resume.resolve();await assert.rejects(()=>pending,e=>e.code==='IDENTITY_BINDING_REQUIRED');assert.equal(f.db.row.payload.uploads.length,1);
});
test('staging revocation during object verification blocks state change after provider I/O',async()=>{
  const f=await fixture(),a=await f.storage.prepare(principal('client'),upload()),intent=f.db.row.payload.uploads[0];
  f.objects.head=async()=>{f.db.row.payload.bindings.find(x=>x.subject===subjects.client).enabled=false;return savedObject(intent);};
  await assert.rejects(()=>f.storage.verify(principal('client'),{intentId:a.intentId}));assert.equal(f.db.row.payload.uploads[0].state,'pending');
});
test('staging prepare rejects size/type/non-synthetic input before any storage provider action',async()=>{
  const f=await fixture();for(const data of [upload({bytes:0}),upload({bytes:11*1024*1024}),upload({contentType:'text/html'}),upload({synthetic:false})])await assert.rejects(()=>f.storage.prepare(principal('client'),data));assert.equal(f.objects.calls.length,0);assert.equal(f.db.row.revision,0);
});
test('staging authenticated staff review, client feedback, payer send and admin transfer preserve accepted contracts',async()=>{
  const f=await fixture();
  // Existing persisted synthetic document fixture; binary-domain finalization is
  // expressly not implemented by this adapter and is not bypassed through HTTP.
  const received=execute(f.db.row.payload.state,{type:'upload',actorId:'client-avery',key:'fixture-received-document',requirementId:'req-w9',source:'portal',fileName:'synthetic-w9.txt',receivedAt:'2026-10-28T11:00:00Z',syntheticContent:'SYNTHETIC persisted W9 fixture'},clock);
  f.db.row.payload.state=received.state;
  let feed=await response(await f.call('/api/document-interactions?practiceId=p1',{role:'client'}));assert.deepEqual(feed.body.events.map(e=>e.type),['DocumentReceived']);
  const review={type:'review',key:'authenticated-review-1',requirementId:'req-w9',versionId:received.result.versionId,decision:'approved'};
  const approved=await response(await f.call('/api/command',{method:'POST',data:review}));assert.equal(approved.status,200);
  assert.equal((await response(await f.call('/api/command',{method:'POST',data:review}))).body.replayed,true);
  feed=await response(await f.call('/api/document-interactions?practiceId=p1',{role:'client'}));assert.deepEqual(feed.body.events.map(e=>e.type),['DocumentReceived','StaffDocumentApproved']);assert.equal(feed.body.events[1].currentlyApproved,true);
  const sent={type:'payer.submit',key:'authenticated-send-1',applicationId:'app-avery-united',occurredAt:clock.now(),method:'portal',reference:'SYNTHETIC-PAYER-REF-1'};
  assert.equal((await f.call('/api/command',{method:'POST',data:sent})).status,200);
  assert.equal((await response(await f.call('/api/command',{method:'POST',data:sent}))).body.replayed,true);
  const historic=f.db.row.payload.state.events.filter(e=>e.credit).map(e=>({id:e.id,actorId:e.actorId,credit:e.credit}));
  f.db.row.payload.bindings.find(b=>b.subject===subjects.noah).practiceIds=['p1','p2'];
  const transfer=await f.call('/api/command',{role:'admin',method:'POST',data:{type:'practice.reassign',key:'authenticated-reassign-1',practiceId:'p1',newOwnerId:'staff-noah',reason:'SYNTHETIC transfer'}});assert.equal(transfer.status,200);
  assert.equal((await f.call('/api/view?practiceId=p1')).status,403);assert.equal((await f.call('/api/view?practiceId=p1',{role:'noah'})).status,200);
  assert.deepEqual(f.db.row.payload.state.events.filter(e=>e.credit).map(e=>({id:e.id,actorId:e.actorId,credit:e.credit})),historic);
  assert.equal(f.db.row.payload.state.payer.submissions.length,1);
});
test('staging failed required audit snapshot saves no request notice, task change, receipt or effect',async()=>{
  const f=await fixture(),before=f.db.snapshot();
  f.db.hook=async at=>{if(at==='beforeCommit')throw Error('audit persistence failure');};
  const cmd={type:'request',key:'failed-notice-request',requirementId:'req-w9'};
  assert.equal((await f.call('/api/command',{method:'POST',data:cmd})).status,503);assert.deepEqual(f.db.snapshot(),before);
  f.db.hook=async()=>{};assert.equal((await f.call('/api/command',{method:'POST',data:cmd})).status,200);
  assert.equal(f.db.row.payload.state.notices.length,1);assert.equal(f.db.row.payload.state.effects.length,1);
});
test('staging SQL identifiers are fixed and caller values stay parameterized',async()=>{
  const f=await fixture();await f.store.command(principal('staff'),open('parameterized-key-1',{text:"SYNTHETIC ' ; DROP TABLE nothing; --"}));
  assert.equal(f.db.log.some(x=>x.text.includes('DROP TABLE nothing')),false);
  assert.equal(f.db.log.filter(x=>x.text===sql.write).every(x=>x.params.length===4&&typeof x.params[0]==='string'),true);
});
test('staging session revoked while waiting for another writer cannot commit queued command',async()=>{
  const f=await fixture(),entered=deferred(),resume=deferred(),verified=deferred();
  f.db.hook=async at=>{if(at==='beforeCommit'){entered.resolve();await resume.promise;}};
  const first=f.store.command(principal('staff'),open('writer-holds-lock-1'));await entered.promise;
  const original=f.auth.checkSession;f.auth.checkSession=async function(x){const r=await original.call(this,x);verified.resolve();return r;};
  const queued=f.call('/api/command',{method:'POST',data:open('queued-revoked-session-1')});await verified.promise;f.auth.revoked.add(subjects.staff);resume.resolve();await first;
  const denied=await response(await queued);assert.equal(denied.status,401);assert.equal(denied.body.code,'SESSION_REVOKED');assert.equal(f.db.row.payload.state.threads.length,1);assert.equal(f.db.row.payload.state.receipts['staff-maya:queued-revoked-session-1'],undefined);
});
test('staging store rejects principal lacking a server session liveness callback',async()=>{
  const f=await fixture();await assert.rejects(()=>f.store.command({subject:subjects.staff,sessionId,issuer:config.issuer},open()),e=>e.code==='VERIFIED_SESSION_REQUIRED');assert.equal(f.db.row.revision,0);
});
