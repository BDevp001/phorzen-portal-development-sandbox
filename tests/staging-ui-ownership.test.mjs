import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {webcrypto,randomUUID} from 'node:crypto';
import {fixture,principal,deferred} from './helpers/staging-fixture.mjs';
import {commandAcknowledged,classifyRecovery} from '../web/acknowledgements.mjs';
import {bindUploadIntent} from '../web/upload-intent.mjs';
import {portalModel} from '../web/portal-model.mjs';
import {digest} from '../staging/config.mjs';
import {validateDemoTextFile} from '../web/client-dialogs.mjs';
const source=readFileSync(new URL('../web/portal.mjs',import.meta.url),'utf8');
const pendingSource=source.slice(source.indexOf('const pendingKey='),source.indexOf('function notice('));
const postSource=source.slice(source.indexOf('async function postPending(){'),source.indexOf('async function submit(form){'));
const submitSource=source.slice(source.indexOf('async function submit(form){'),source.indexOf("document.addEventListener('submit'"));
const operation=(actor='admin-robin',key='SYNTHETIC-OWNER-A')=>({kind:'command',practiceId:'p1',acknowledgementVersion:1,command:{actorId:actor,key,type:'support.open',practiceId:'p1',subject:'SYNTHETIC owner operation',text:'SYNTHETIC text'}});
const namespace=actor=>`phorzen-synthetic-pending:${actor}`;
function harness(state,extra={}){
 const stored=new Map(),trace=[];
 const context=vm.createContext({state,URLSearchParams,URL,Uint8Array,JSON,commandAcknowledged,classifyRecovery,bindUploadIntent,validateDemoTextFile,
 sessionStorage:{getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,v),removeItem:k=>stored.delete(k)},dialog:{close(){trace.push('close');}},notice(){trace.push('notice');},load:async()=>trace.push('load'),render(){trace.push('render');},...extra});
 vm.runInContext(pendingSource+postSource+'\nglobalThis.post=postPending;globalThis.recover=checkRecovery;globalThis.save=pendingSave;',context);
 return {context,stored,trace};
}
function initial(p=operation()){return {session:{actor:{id:p.command.actorId},practiceId:p.practiceId},model:{practice:{id:p.practiceId}},pending:p,generation:4,sessionEpoch:1,error:''};}
function switchActor(state,h){const b=operation('staff-maya','SYNTHETIC-OWNER-B');state.session={actor:{id:'staff-maya'},practiceId:'p1'};state.pending=b;state.generation++;state.sessionEpoch++;assert.equal(h.context.save(),true);return b;}
for(const mode of ['post','recover'])for(const change of ['actor','operation','generation','epoch','practice','payload'])test(`SUI5 delayed ${mode} ignores stale ${change} ownership`,async()=>{
 const f=await fixture(),a=operation(),state=initial(a),gate=deferred(),entered=deferred();
 const h=harness(state,{api:async(path,options)=>{const result=path==='/api/command'?await f.store.command(principal('admin'),options.data):await f.store.read(principal('admin'),{kind:'recovery',key:a.command.key});entered.resolve();await gate.promise;return result;}});h.context.save();if(mode==='recover')await f.store.command(principal('admin'),a.command);
 const running=h.context[mode]();await entered.promise;
 if(change==='actor')switchActor(state,h);
 else if(change==='operation'){state.pending=operation('admin-robin','SYNTHETIC-REPLACEMENT');h.stored.set(namespace('admin-robin'),JSON.stringify(state.pending));}
 else if(change==='generation')state.generation++;
 else if(change==='epoch')state.sessionEpoch++;
 else if(change==='practice'){state.session.practiceId='p2';state.model.practice.id='p2';}
 else state.pending.command.text='SYNTHETIC changed operation payload';
 const before={pending:JSON.stringify(state.pending),stored:[...h.stored]};gate.resolve();await running;assert.equal(JSON.stringify(state.pending),before.pending);assert.deepEqual([...h.stored],before.stored);assert.deepEqual(h.trace,[]);assert.equal(f.db.row.payload.state.threads.length,1);
 if(change==='actor'){
  const b=state.pending;state.session={actor:{id:'admin-robin'},practiceId:'p1'};state.pending=JSON.parse(h.stored.get(namespace('admin-robin')));state.generation++;state.sessionEpoch++;await h.context.recover();assert.equal(state.pending,null);assert.equal(h.stored.has(namespace('admin-robin')),false);assert.equal(h.stored.get(namespace('staff-maya')),JSON.stringify(b));assert.equal(f.db.row.payload.state.threads.length,1);assert.deepEqual(h.trace,['close','notice','load']);
 }
});
for(const mode of ['post','recover'])test(`SUI5 late ${mode} rejection after actor switch has no current UI side effects`,async()=>{
 const state=initial(),gate=deferred(),entered=deferred(),h=harness(state,{api:async()=>{entered.resolve();await gate.promise;throw Error('SYNTHETIC old network failure');}});h.context.save();const running=h.context[mode]();await entered.promise;switchActor(state,h);const before=JSON.stringify([...h.stored]);gate.resolve();await assert.doesNotReject(running);assert.equal(JSON.stringify([...h.stored]),before);assert.equal(state.pending.command.actorId,'staff-maya');assert.deepEqual(h.trace,[]);
});
test('SUI5 owned confirmed save clears only its exact original namespace; newer stored key is preserved',async()=>{
 const f=await fixture(),state=initial(),h=harness(state,{api:async(path,options)=>f.store.command(principal('admin'),options.data)});h.context.save();h.stored.set(namespace('staff-maya'),JSON.stringify(operation('staff-maya','SYNTHETIC-OTHER-ACTOR')));await h.context.post();assert.equal(state.pending,null);assert.equal(h.stored.has(namespace('admin-robin')),false);assert.equal(h.stored.has(namespace('staff-maya')),true);assert.deepEqual(h.trace,['close','notice','load']);
 const a=operation('admin-robin','SYNTHETIC-SECOND-SAVE');state.pending=a;state.generation++;h.context.save();const newer=operation('admin-robin','SYNTHETIC-NEW-STORED-KEY');h.stored.set(namespace('admin-robin'),JSON.stringify(newer));h.trace.length=0;await assert.rejects(()=>h.context.post(),/browser storage/);assert.equal(state.pending,a);assert.equal(h.stored.get(namespace('admin-robin')),JSON.stringify(newer));assert.deepEqual(h.trace,[]);
});
for(const stage of ['file','digest','intent','put','retry-intent'])test(`SUI5 actor switch while awaiting ${stage} preserves both operation namespaces`,async()=>{
 const f=await fixture(),w=await f.store.read(principal('client'),{kind:'workspace',practiceId:'p1',screen:'documents'}),model=portalModel(w),action=model.actions.find(a=>a.kind==='document.upload'),state=initial();state.session={actor:model.actor,practiceId:'p1'};state.model=model;state.workspace=w;state.pending=null;
 const gate=deferred(),entered=deferred(),file=new File(['SYNTHETIC delayed private file'],'synthetic-delay.txt',{type:'text/plain'}),body=await file.arrayBuffer();let finalizations=0,putCalls=0;
 const wait=async()=>{entered.resolve();await gate.promise;};
 const delayedFile={name:file.name,async arrayBuffer(){if(stage==='file')await wait();return body;}};
 const h=harness(state,{crypto:{randomUUID,subtle:{async digest(...args){if(stage==='digest')await wait();return webcrypto.subtle.digest(...args);}}},FormData:class{*[Symbol.iterator](){yield ['receivedAt','2026-10-28T11:00:00Z'];}},
 api:async(path,{data})=>{assert.equal(path,'/api/storage/intents');const result=await f.storage.prepare(principal('client'),data);if(stage==='intent'||stage==='retry-intent')await wait();return result;},
 fetch:async()=>{putCalls++;if(stage==='put')await wait();return {ok:true};},location:{origin:'https://example.invalid'}});
 state.health={storageOrigin:f.storage.config.supabaseOrigin};
 const form={id:'upload-form',dataset:{actionId:action.id},isConnected:true,querySelector(s){if(s==='#form-error')return {textContent:''};if(s==='button[type=submit]')return {disabled:false};if(s==='[name=file]')return {files:[delayedFile]};throw Error(s);}};
 vm.runInContext(submitSource+'\nglobalThis.submitUpload=submit;',h.context);
 let running;
 if(stage==='retry-intent'){
  state.pending={kind:'upload',practiceId:'p1',actionId:action.id,acknowledgementVersion:1,command:{actorId:model.actor.id,type:'upload',key:'SYNTHETIC-DELAYED-INTENT',requirementId:action.requirementId},metadata:{key:'SYNTHETIC-DELAYED-INTENT',synthetic:true,requirementId:action.requirementId,fileName:file.name,bytes:body.byteLength,digest:digest(Buffer.from(body)),contentType:'text/plain',receivedAt:'2026-10-28T11:00:00Z'}};h.context.save();running=h.context.post();
 }else{h.context.postPending=async()=>{finalizations++;};running=h.context.submitUpload(form);}
 await entered.promise;const original=h.stored.get(namespace('client-avery'));switchActor(state,h);const before=JSON.stringify([...h.stored]);gate.resolve();await running;assert.equal(state.pending.command.actorId,'staff-maya');assert.equal(JSON.stringify([...h.stored]),before);assert.deepEqual(h.trace,[]);assert.equal(finalizations,0);assert.equal(h.stored.get(namespace('client-avery')),original);
 if(['file','digest'].includes(stage)){assert.equal(f.db.row.payload.uploads.length,0);assert.equal(putCalls,0);}else{assert.equal(f.db.row.payload.uploads.length,1);assert.equal(putCalls,stage==='put'?1:0);assert.ok(original);assert.equal(JSON.parse(original).intentId===undefined,stage!=='put');}
});
test('SUI5 current client upload still saves actual bytes once and clears only its confirmed namespace',async()=>{
 const f=await fixture(),w=await f.store.read(principal('client'),{kind:'workspace',practiceId:'p1',screen:'documents'}),model=portalModel(w),action=model.actions.find(a=>a.kind==='document.upload'),state=initial();state.session={actor:model.actor,practiceId:'p1'};state.model=model;state.workspace=w;state.pending=null;state.health={storageOrigin:f.storage.config.supabaseOrigin};
 const file=new File(['SYNTHETIC owned current upload'],'synthetic-owned.txt',{type:'text/plain'}),objects=new Map();f.objects.read=async({objectKey})=>objects.get(objectKey);const h=harness(state,{crypto:{subtle:webcrypto.subtle,randomUUID},FormData:class{*[Symbol.iterator](){yield ['receivedAt','2026-10-28T11:00:00Z'];}},location:{origin:'https://example.invalid'},
 api:async(path,{data})=>path==='/api/storage/intents'?f.storage.prepare(principal('client'),data):f.storage.finalize(principal('client'),data),
 fetch:async(url,options)=>{const intent=f.db.row.payload.uploads[0],bytes=new Uint8Array(options.body);objects.set(intent.objectKey,bytes);f.objects.objects.set(intent.objectKey,{private:true,projectRef:f.storage.config.projectRef,bucket:intent.bucket,objectKey:intent.objectKey,bytes:bytes.length,digest:digest(Buffer.from(bytes)),contentType:'text/plain',validation:'accepted'});return {ok:true};}});
 h.stored.set(namespace('staff-maya'),JSON.stringify(operation('staff-maya','SYNTHETIC-STILL-PENDING')));
 const form={id:'upload-form',dataset:{actionId:action.id},isConnected:true,querySelector(s){if(s==='#form-error')return {textContent:''};if(s==='button[type=submit]')return {disabled:false};if(s==='[name=file]')return {files:[file]};throw Error(s);}};
 vm.runInContext(submitSource+'\nglobalThis.submitUpload=submit;',h.context);await h.context.submitUpload(form);assert.equal(state.pending,null);assert.equal(h.stored.has(namespace('client-avery')),false);assert.equal(h.stored.has(namespace('staff-maya')),true);assert.equal(f.db.row.payload.state.events.filter(e=>e.type==='document.received').length,1);assert.equal(objects.size,1);assert.deepEqual(h.trace,['close','notice','load']);await h.context.post();assert.equal(f.db.row.payload.state.events.filter(e=>e.type==='document.received').length,1);
});
test('SUI5 explicit missing-intent retry retains metadata and namespace while requesting same-file resume',async()=>{
 const f=await fixture(),metadata={key:'SYNTHETIC-RESUME-OWNER',synthetic:true,requirementId:'req-w9',fileName:'synthetic-resume.txt',bytes:20,digest:'a'.repeat(64),contentType:'text/plain',receivedAt:'2026-10-28T11:00:00Z'},p={kind:'upload',practiceId:'p1',actionId:'document.upload:req-w9',acknowledgementVersion:1,command:{actorId:'client-avery',type:'upload',key:metadata.key,requirementId:'req-w9'},metadata},state=initial(p),h=harness(state,{api:async(path,{data})=>f.storage.prepare(principal('client'),data)});h.context.save();await assert.rejects(()=>h.context.post(),/Resume the same file/);assert.equal(state.pending.command.key,metadata.key);assert.equal(state.pending.recoveryState,'unknown');assert.ok(state.pending.intentId);assert.equal(JSON.parse(h.stored.get(namespace('client-avery'))).intentId,state.pending.intentId);assert.equal(f.db.row.payload.uploads.length,1);assert.equal(f.db.row.payload.state.events.filter(e=>e.type==='document.received').length,0);assert.deepEqual(h.trace,[]);
});
