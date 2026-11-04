import test from 'node:test';
import assert from 'node:assert/strict';
import {bounded,budgets} from '../staging/bounded.mjs';
import {createIdentityBoundary} from '../staging/identity.mjs';
import {PostgresStore,sql} from '../staging/postgres-store.mjs';
import {PrivateStorage} from '../staging/private-storage.mjs';
import {fixture,config,clock,principal,token,authProvider,deferred,ProtocolDatabase} from './helpers/staging-fixture.mjs';

const limits={connect:30,query:40,rollback:20,auth:30,storage:30};
const cmd={type:'support.open',key:'deadline-operation-1',practiceId:'p1',subject:'SYNTHETIC deadline fixture',text:'SYNTHETIC message'};
const request=()=>new Request(config.origin,{headers:{authorization:`Bearer ${token()}`}});
const facts={key:'deadline-private-upload-1',requirementId:'req-w9',synthetic:true,bytes:12,digest:'a'.repeat(64),contentType:'text/plain'};
const ready=i=>({private:true,projectRef:config.projectRef,bucket:i.bucket,objectKey:i.objectKey,bytes:i.bytes,digest:i.digest,contentType:i.contentType,validation:'accepted'});
const flush=async()=>{await Promise.resolve();await Promise.resolve();await Promise.resolve();};

test('provider deadline aborts signal, ignores late resolution and never retries',async()=>{
  const gate=deferred();let calls=0,signal;
  await assert.rejects(()=>bounded(s=>{calls++;signal=s;return gate.promise;},{milliseconds:20,code:'FIXTURE_TIMEOUT'}),e=>e.code==='FIXTURE_TIMEOUT');
  assert.equal(signal.aborted,true);assert.equal(calls,1);gate.resolve('too late');await flush();assert.equal(calls,1);
});
test('provider cancellation before invocation makes no provider call',async()=>{
  const c=new AbortController();c.abort();let calls=0;
  await assert.rejects(()=>bounded(()=>{calls++;},{signal:c.signal}),e=>e.code==='OPERATION_CANCELLED');assert.equal(calls,0);
});
test('provider cancellation during wait signals abort and rejects late success',async()=>{
  const c=new AbortController(),entered=deferred(),late=deferred();let signal;
  const p=bounded(s=>{signal=s;entered.resolve();return late.promise;},{signal:c.signal,milliseconds:100});await entered.promise;c.abort();
  await assert.rejects(()=>p,e=>e.code==='OPERATION_CANCELLED');assert.equal(signal.aborted,true);late.resolve(true);await flush();
});
test('provider deadline budgets are bounded server configuration',()=>{
  for(const b of [{connect:0},{query:10001},{storage:Infinity},{auth:'20'},{unknown:1}])assert.throws(()=>budgets(b));
  const db=new ProtocolDatabase();assert.throws(()=>new PostgresStore({config,pool:db,deadlines:{connect:0}}));assert.equal(db.log.length,0);
});
test('hung JWKS provider fails authentication with no later DB/write opportunity',async()=>{
  const auth=authProvider(),late=deferred();let signal;
  auth.keys=async x=>{signal=x.signal;return late.promise;};
  const boundary=createIdentityBoundary({config,provider:auth,now:()=>Date.parse(clock.now()),deadlines:limits});
  await assert.rejects(()=>boundary(request()),e=>e.code==='AUTH_KEYS_TIMEOUT');assert.equal(signal.aborted,true);late.resolve([]);await flush();
});
test('hung session provider stays unconfirmed, even when it later says active',async()=>{
  const auth=authProvider(),late=deferred();let signal;
  auth.checkSession=async x=>{signal=x.signal;return late.promise;};
  const boundary=createIdentityBoundary({config,provider:auth,now:()=>Date.parse(clock.now()),deadlines:limits});
  await assert.rejects(()=>boundary(request()),e=>e.code==='AUTH_SESSION_TIMEOUT');assert.equal(signal.aborted,true);late.resolve({active:true});await flush();
});
test('session liveness timeout after row lock rolls back and preserves exact explicit retry',async()=>{
  const f=await fixture(),auth=authProvider(),late=deferred(),before=f.db.snapshot();let calls=0;
  const original=auth.checkSession;auth.checkSession=async function(x){calls++;return calls===1?original.call(this,x):late.promise;};
  const boundary=createIdentityBoundary({config,provider:auth,now:()=>Date.parse(clock.now()),deadlines:limits});
  const verified=await boundary(request()),store=new PostgresStore({config,pool:f.db,clock,deadlines:limits});
  await assert.rejects(()=>store.command(verified,cmd),e=>e.code==='AUTH_SESSION_TIMEOUT');assert.deepEqual(f.db.snapshot(),before);assert.equal(f.db.log.some(x=>x.text===sql.write),false);
  late.resolve({active:true});await flush();assert.equal((await f.store.command(principal('staff'),cmd)).replayed,false);assert.equal(f.db.row.payload.state.threads.length,1);
});
test('late database connection is discarded after timeout without beginning a transaction',async()=>{
  const db=new ProtocolDatabase(),late=deferred(),client=await db.connect();
  const pool={kind:'postgres',projectRef:config.projectRef,connect:()=>late.promise},store=new PostgresStore({config,pool,clock,deadlines:limits});
  await assert.rejects(()=>store.command(principal('staff'),cmd),e=>e.code==='DATABASE_CONNECT_TIMEOUT');assert.equal(db.log.length,0);
  late.resolve(client);await flush();assert.deepEqual(db.released,[true]);assert.equal(db.row.revision,0);
});
test('timed-out write never issues COMMIT; late provider completion cannot save business state',async()=>{
  const db=new ProtocolDatabase(),late=deferred(),before=db.snapshot();let calls=0;
  db.hook=async at=>{if(at==='beforeWrite'&&++calls===1)await late.promise;};
  const store=new PostgresStore({config,pool:db,clock,deadlines:limits});
  await assert.rejects(()=>store.command(principal('staff'),cmd),e=>e.code==='DATABASE_QUERY_TIMEOUT');assert.equal(db.log.some(x=>x.text===sql.commit),false);assert.equal(db.released.includes(true),true);assert.deepEqual(db.snapshot(),before);
  late.resolve();await flush();assert.deepEqual(db.snapshot(),before);
  const retried=await store.command(principal('staff'),cmd);assert.equal(retried.replayed,false);assert.equal(db.row.payload.state.threads.length,1);
});
test('COMMIT acknowledgement timeout returns uncertain and restart recovers same committed receipt',async()=>{
  const db=new ProtocolDatabase(),late=deferred();db.hook=async at=>{if(at==='afterCommit')await late.promise;};
  const store=new PostgresStore({config,pool:db,clock,deadlines:limits});
  await assert.rejects(()=>store.command(principal('staff'),cmd),e=>e.code==='COMMIT_OUTCOME_UNCERTAIN');assert.equal(db.row.payload.state.threads.length,1);assert.equal(db.released.includes(true),true);
  const recovery=await new PostgresStore({config,pool:db,clock,deadlines:limits}).read(principal('staff'),{kind:'recovery',key:cmd.key});assert.equal(recovery.state,'confirmed');
  late.resolve();await flush();db.hook=async()=>{};assert.equal((await store.command(principal('staff'),cmd)).replayed,true);assert.equal(db.row.payload.state.threads.length,1);
});
test('hung rollback cannot hold the request forever and forces connection discard',async()=>{
  const db=new ProtocolDatabase(),late=deferred(),originalConnect=db.connect.bind(db),before=db.snapshot();
  db.hook=async at=>{if(at==='beforeWrite')throw Error('simulated write failure');};
  db.connect=async()=>{const c=await originalConnect();return {...c,query:(text,params)=>text===sql.rollback?late.promise:c.query(text,params)};};
  const store=new PostgresStore({config,pool:db,clock,deadlines:limits});
  await assert.rejects(()=>store.command(principal('staff'),cmd),e=>e.code==='ATOMIC_SAVE_NOT_CONFIRMED');assert.equal(db.released.includes(true),true);assert.deepEqual(db.snapshot(),before);late.resolve({rowCount:0,rows:[]});
});
test('hung upload capability retains one pending intent and retries only capability',async()=>{
  const f=await fixture(),late=deferred(),original=f.objects.createUpload;let signal;
  f.objects.createUpload=async x=>{signal=x.signal;return late.promise;};
  const storage=new PrivateStorage({config,store:f.store,provider:f.objects,deadlines:limits});
  await assert.rejects(()=>storage.prepare(principal('client'),facts),e=>e.code==='STORAGE_CAPABILITY_TIMEOUT');assert.equal(signal.aborted,true);assert.equal(f.db.row.payload.uploads.length,1);const id=f.db.row.payload.uploads[0].id;
  late.resolve({});await flush();f.objects.createUpload=original;const retry=await storage.prepare(principal('client'),facts);assert.equal(retry.intentId,id);assert.equal(f.db.row.payload.uploads.length,1);assert.equal(retry.documentReceived,false);
});
test('hung object verification cannot mark a late HEAD response as received or verified',async()=>{
  const f=await fixture(),storage=new PrivateStorage({config,store:f.store,provider:f.objects,deadlines:limits});
  const prepared=await storage.prepare(principal('client'),facts),intent=f.db.row.payload.uploads[0],late=deferred();let signal;
  f.objects.head=async x=>{signal=x.signal;return late.promise;};
  await assert.rejects(()=>storage.verify(principal('client'),{intentId:prepared.intentId}),e=>e.code==='STORAGE_VERIFY_TIMEOUT');assert.equal(signal.aborted,true);assert.equal(f.db.row.payload.uploads[0].state,'pending');
  late.resolve(ready(intent));await flush();assert.equal(f.db.row.payload.uploads[0].state,'pending');
  f.objects.head=async()=>ready(intent);const retry=await storage.verify(principal('client'),{intentId:prepared.intentId});assert.equal(retry.state,'object-verified');assert.equal(retry.documentReceived,false);
});
