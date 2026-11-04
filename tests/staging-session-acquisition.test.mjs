import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createSessionLookup,sessionSql} from '../staging-hosted/session-lookup.mjs';
import {createSupabaseAuth} from '../staging-hosted/auth-provider.mjs';
import {databaseTarget} from '../staging-hosted/pg-provider.mjs';
import {serviceOrigin} from '../staging-hosted/http.mjs';

const subject='11111111-1111-4111-8111-111111111111',sessionId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const flush=async()=>{await turn();await turn();};
const unavailable=e=>e.code==='AUTHORITATIVE_SESSION_UNAVAILABLE';
function fixture({acquire,query,deadlines={connect:50,auth:50,rollback:50}}={}){
 const leases=[],queries=[],waiters=[];let held=false,requests=0;
 const pool={kind:'postgres',projectRef:databaseTarget.projectRef,connect(){
  const request=++requests;
  const grant=()=>{held=true;const lease={request,releases:[]};leases.push(lease);
   const client={release(discard){lease.releases.push(!!discard);assert.equal(lease.releases.length,1,'one release per acquired lease');held=false;waiters.shift()?.();},async query(text,params){queries.push({request,text});if(query)await query(text,params);if(text===sessionSql.sentinel)return {rows:[{project_ref:databaseTarget.projectRef,environment_id:databaseTarget.environmentId,vercel_project_id:databaseTarget.vercelProjectId}]};if(text===sessionSql.active)return {rows:[{active:true}]};if(text===sessionSql.metadata)return {rows:[{ready:true}]};return {rows:[]};}};
   return acquire?acquire(client,request):client;
  };
  return held?new Promise(resolve=>waiters.push(()=>resolve(grant()))):Promise.resolve(grant());
 }};
 const lookup=createSessionLookup({pool,deadlines});
 const native=createSupabaseAuth({projectRef:databaseTarget.projectRef,publishableKey:'sb_'+'publishable_SYNTHETIC_ONLY',sessionLookup:lookup,milliseconds:50,fetchImpl(){throw Error('No HTTP is needed for session lookup');}});
 return {lookup,native,leases,queries,get requests(){return requests;},get held(){return held;},get queued(){return waiters.length;}};
}
const input=signal=>({subject,sessionId,signal});
const nativeInput=signal=>({...input(signal),issuer:serviceOrigin+'/auth/v1'});
async function recovery(f){assert.equal(await f.lookup(input()),true,'same one-slot pool must remain usable');assert.equal(f.held,false);assert.equal(f.queued,0);for(const lease of f.leases)assert.equal(lease.releases.length,1);}

test('HS1 pre-aborted lookup starts no acquisition and does not consume the Auth pool',async()=>{
 const f=fixture(),controller=new AbortController();controller.abort();
 await assert.rejects(f.lookup(input(controller.signal)),unavailable);await flush();
 assert.equal(f.requests,0);assert.equal(f.queries.length,0);await recovery(f);
});
test('HS1 cancellation before bounded callback starts no acquisition',async()=>{
 const f=fixture(),controller=new AbortController(),pending=f.lookup(input(controller.signal));controller.abort();
 await assert.rejects(pending,unavailable);await flush();assert.equal(f.requests,0);await recovery(f);
});
test('HS1 cancellation between bounded ownership and connect starts no acquisition',async()=>{
 const f=fixture(),controller=new AbortController(),pending=f.lookup(input(controller.signal));queueMicrotask(()=>controller.abort());
 await assert.rejects(pending,unavailable);await flush();assert.equal(f.requests,0);await recovery(f);
});
test('HS1 abort inside pool acquisition disposes a fulfilled lease without running SQL',async()=>{
 const controller=new AbortController(),f=fixture({acquire(client,n){if(n===1)controller.abort();return client;}});
 await assert.rejects(f.lookup(input(controller.signal)),unavailable);await flush();
 assert.deepEqual(f.leases[0].releases,[true]);assert.equal(f.queries.length,0);await recovery(f);
});
test('HS1 acquisition fulfilled only after cancellation is disposed exactly once',async()=>{
 const ready=deferred(),gate=deferred(),controller=new AbortController();
 const f=fixture({acquire(client,n){if(n!==1)return client;ready.resolve();return gate.promise.then(()=>client);}});
 const pending=f.lookup(input(controller.signal));await ready.promise;controller.abort();await assert.rejects(pending,unavailable);
 assert.equal(f.held,true);gate.resolve();await flush();assert.deepEqual(f.leases[0].releases,[true]);assert.equal(f.queries.length,0);await recovery(f);
});
test('HS1 late lease after acquisition deadline is discarded and pool can recover',async()=>{
 const gate=deferred(),f=fixture({deadlines:{connect:5,auth:50,rollback:50},acquire:(client,n)=>n===1?gate.promise.then(()=>client):client});
 await assert.rejects(f.lookup(input()),unavailable);gate.resolve();await flush();
 assert.deepEqual(f.leases[0].releases,[true]);assert.equal(f.queries.length,0);await recovery(f);
});
test('HS1 late acquisition rejection is consumed after cancellation',async()=>{
 const ready=deferred(),gate=deferred(),controller=new AbortController(),errors=[];
 // Rejected acquisition creates no lease; this pool models rejection before checkout.
 let calls=0;const healthy=fixture();const lookup=createSessionLookup({pool:{kind:'postgres',projectRef:databaseTarget.projectRef,connect(){calls++;ready.resolve();return gate.promise;}}});
 const onUnhandled=e=>errors.push(e);process.on('unhandledRejection',onUnhandled);
 try{const pending=lookup(input(controller.signal));await ready.promise;controller.abort();await assert.rejects(pending,unavailable);gate.reject(Error('SYNTHETIC_PROVIDER_DIAGNOSTIC'));await flush();assert.equal(calls,1);assert.deepEqual(errors,[]);await recovery(healthy);}finally{process.removeListener('unhandledRejection',onUnhandled);}
});
test('HS1 native Auth nested cancellation never leaks the one-slot lookup pool',async()=>{
 const controller=new AbortController(),f=fixture({acquire(client,n){if(n===1)controller.abort();return client;}});
 await assert.rejects(f.native.checkSession(nativeInput(controller.signal)),unavailable);await flush();
 assert.deepEqual(f.leases[0].releases,[true]);assert.equal(f.queries.length,0);assert.equal((await f.native.checkSession(nativeInput())).active,true);await recovery(f);
});
test('HS1 native Auth outer deadline disposes eventual inner acquisition',async()=>{
 const ready=deferred(),gate=deferred(),f=fixture({deadlines:{connect:500,auth:50,rollback:50},acquire(client,n){if(n!==1)return client;ready.resolve();return gate.promise.then(()=>client);}});
 const pending=f.native.checkSession(nativeInput());await ready.promise;await assert.rejects(pending,unavailable);
 gate.resolve();await flush();assert.deepEqual(f.leases[0].releases,[true]);assert.equal(f.queries.length,0);await recovery(f);
});
test('HS1 probe pre-cancellation returns unready without acquisition',async()=>{
 const f=fixture(),controller=new AbortController();controller.abort();assert.deepEqual(await f.lookup.probe({signal:controller.signal}),{ready:false});await flush();assert.equal(f.requests,0);await recovery(f);
});
test('HS1 probe cancellation during checkout disposes late lease',async()=>{
 const ready=deferred(),gate=deferred(),controller=new AbortController(),f=fixture({acquire(client,n){if(n!==1)return client;ready.resolve();return gate.promise.then(()=>client);}});
 const pending=f.lookup.probe({signal:controller.signal});await ready.promise;controller.abort();assert.deepEqual(await pending,{ready:false});gate.resolve();await flush();assert.deepEqual(f.leases[0].releases,[true]);assert.equal(f.queries.length,0);await recovery(f);
});
for(const mode of ['lookup','native'])test(`HS1 ${mode} cancellation at each acquisition/await microtask handoff retains pool capacity`,async()=>{
 for(let depth=0;depth<=20;depth++){
  const controller=new AbortController(),f=fixture(),pending=mode==='native'?f.native.checkSession(nativeInput(controller.signal)):f.lookup(input(controller.signal));
  // Attach rejection handling before scheduling cancellation at successive handoffs.
  const observed=pending.then(value=>({value}),error=>({error}));let scheduled=Promise.resolve();for(let i=0;i<depth;i++)scheduled=scheduled.then(()=>{});scheduled.then(()=>controller.abort());
  const result=await observed;await flush();if(result.error)assert.equal(result.error.code,'AUTHORITATIVE_SESSION_UNAVAILABLE');
  assert.equal(f.held,false,`${mode} microtask ${depth} retained a lease`);assert.equal(f.queued,0);for(const lease of f.leases)assert.equal(lease.releases.length,1);
  await recovery(f);
 }
});
test('HS1 repeated canceled requests cannot exhaust a one-slot Auth pool',async()=>{
 const f=fixture();for(let n=0;n<30;n++){const controller=new AbortController();const pending=f.lookup(input(controller.signal));controller.abort();await assert.rejects(pending,unavailable);}
 await flush();assert.equal(f.requests,0);await recovery(f);
});
