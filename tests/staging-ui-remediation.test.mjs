import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {webcrypto,randomUUID} from 'node:crypto';
import {execute} from '../build/domain/service.js';
import {fixture,principal} from './helpers/staging-fixture.mjs';
import {portalModel,requestedDocumentAction,milestoneApplications,route,routeHash,authorizedRoute} from '../web/portal-model.mjs';
import {bindUploadIntent} from '../web/upload-intent.mjs';
import {validateDemoTextFile} from '../web/client-dialogs.mjs';
const source=readFileSync(new URL('../web/portal.mjs',import.meta.url),'utf8');
const submitSource=source.slice(source.indexOf('async function submit(form){'),source.indexOf("document.addEventListener('submit'"));
async function uploadHarness({save=()=>true,response}={}){
 const f=await fixture(),workspace=await f.store.read(principal('client'),{kind:'workspace',practiceId:'p1',screen:'documents'}),model=portalModel(workspace),action=model.actions.find(x=>x.kind==='document.upload');
 const state={session:{actor:model.actor},workspace,model,pending:null,error:''},requests=[],snapshots=[];let file=new File(['SYNTHETIC preserved file'],'synthetic-test.txt',{type:'text/plain'});
 const form={id:'upload-form',dataset:{actionId:action.id},isConnected:true,querySelector(s){if(s==='#form-error')return {textContent:''};if(s==='button[type=submit]')return {disabled:false};if(s==='[name=file]')return {files:[file]};throw Error(s);}};
 const context=vm.createContext({state,bindUploadIntent,validateDemoTextFile,crypto:{subtle:webcrypto.subtle,randomUUID},URL,Uint8Array,FormData:class{*[Symbol.iterator](){yield ['receivedAt','2026-10-28T11:00:00Z'];}},api:async(path,{data})=>{assert.equal(path,'/api/storage/intents');requests.push(structuredClone(data));const intent=await f.storage.prepare(principal('client'),data);return response?response(intent):{};},pendingSave(){snapshots.push(structuredClone(state.pending));return save();},render(){},postPending(){throw Error('Finalization was not reached in intent fault test');}});
 vm.runInContext(submitSource+'\nglobalThis.invokeSubmit=submit;',context);
 return {f,state,requests,snapshots,invoke:()=>context.invokeSubmit(form),changeFile:()=>{file=new File(['SYNTHETIC altered file'],'synthetic-test.txt',{type:'text/plain'});}};
}
test('SUI1 malformed initial intent keeps key/metadata before request and reloaded retry creates no second intent',async()=>{
 const h=await uploadHarness();await h.invoke();assert.equal(h.snapshots[0].intentId,undefined);assert.equal(h.snapshots[0].command.actorId,'client-avery');assert.equal(h.snapshots[0].practiceId,'p1');const retained=JSON.parse(JSON.stringify(h.state.pending));h.state.pending=null;h.state.pending=retained;await h.invoke();assert.equal(h.f.db.row.payload.uploads.length,1);assert.deepEqual(h.requests[0],h.requests[1]);assert.equal(h.state.pending.command.key,retained.command.key);assert.equal(h.state.pending.intentId,undefined);assert.equal(JSON.stringify(retained).includes('SYNTHETIC preserved file'),false);
});
test('SUI1 storage failure prevents initial mutation and leaves in-memory operation available',async()=>{
 const h=await uploadHarness({save:()=>false});await h.invoke();assert.equal(h.requests.length,0);assert.equal(h.f.db.row.payload.uploads.length,0);assert.ok(h.state.pending.metadata.digest);assert.match(h.state.error,/could not be retained/);
});
test('SUI1 same-file resume rejects different bytes or actor/practice without discarding original pending',async()=>{
 const h=await uploadHarness();await h.invoke();const retained=JSON.stringify(h.state.pending);h.changeFile();await h.invoke();assert.equal(h.requests.length,1);assert.equal(JSON.stringify(h.state.pending),retained);
 const other=await uploadHarness();await other.invoke();const key=other.state.pending.command.key;other.state.model.practice.id='different-practice';await other.invoke();assert.equal(other.requests.length,1);assert.equal(other.state.pending.command.key,key);assert.match(other.state.error,/another context/);
});
test('SUI1 binding rejects mismatched IDs, malformed terminal state, and missing capability without mutating pending',()=>{
 const p={kind:'upload',intentId:'original-intent',metadata:{key:'same-key'}};for(const r of [{ok:true,intentId:'different',state:'object-verified',documentReceived:false},{ok:true,intentId:'original-intent',state:'domain-finalized',documentReceived:false},{ok:true,intentId:'original-intent',state:'pending',documentReceived:false},{}])assert.throws(()=>bindUploadIntent(p,r));assert.equal(p.intentId,'original-intent');
 const bound=bindUploadIntent(p,{ok:true,intentId:'original-intent',state:'pending',documentReceived:false,upload:{url:'opaque-capability',expiresIn:120,overwrite:false}});assert.equal(bound.intentId,p.intentId);assert.equal(bound.upload,undefined);
});
test('SUI2 hero prioritizes requested work across upload/approval and does not request unsolicited approved replacements',async()=>{
 const f=await fixture();const read=async()=>portalModel(await f.store.read(principal('client'),{kind:'workspace',practiceId:'p1',screen:'documents'}));let m=await read();assert.equal(requestedDocumentAction(m).requirementId,'req-w9');
 const received=await f.store.transaction(principal('client'),true,({envelope,binding,clock})=>{const result=execute(envelope.state,{actorId:binding.actor.id,type:'upload',key:'sui2-document-upload',requirementId:'req-w9',fileName:'synthetic-w9.txt',receivedAt:'2026-10-28T11:00:00Z',source:'portal',syntheticContent:'SYNTHETIC requested w9'},clock);envelope.state=result.state;return {changed:true,value:result};});m=await read();assert.equal(requestedDocumentAction(m).requirementId,'req-jordan');
 await f.store.command(principal('staff'),{type:'review',key:'sui2-document-review',requirementId:'req-w9',versionId:received.result.versionId,decision:'approved'});m=await read();assert.equal(requestedDocumentAction(m).requirementId,'req-jordan');assert.ok(m.actions.some(a=>a.kind==='document.upload'&&a.requirementId==='req-w9'));
 for(const r of m.requirements)r.status='approved';for(const task of m.tasks)task.status='complete';assert.equal(requestedDocumentAction(m),null);
});
test('SUI2 pending review never becomes upload task, including inconsistent stale requested flag',()=>{
 const m={requirements:[{id:'r',status:'requested',currentVersionId:'v',versions:[{id:'v',status:'pending'}]}],actions:[{kind:'document.upload',requirementId:'r'}]};assert.equal(requestedDocumentAction(m),null);m.requirements[0].versions[0].status='returned';m.requirements[0].status='needs-update';assert.equal(requestedDocumentAction(m),m.actions[0]);
});
test('SUI3 drilldowns use same explicit achieved predicates as counts and retain URL context',async()=>{
 const f=await fixture(),w=await f.store.read(principal('client'),{kind:'workspace',practiceId:'p1',screen:'documents'});w.data.applications=[{id:'unknown',status:'Approved'},{id:'sent',lifecycle:{submission:{id:'proof'}}},{id:'future',lifecycle:{effective:{state:'verified-future'}}},{id:'active',lifecycle:{effective:{state:'active'}}},{id:'hold',lifecycle:{effective:{state:'unverified'}}}];const m=portalModel(w);
 for(const filter of ['sent','confirmed','effective']){assert.equal(milestoneApplications(m.applications,filter).length,m.milestones[filter]);const hash=routeHash({page:'applications',filter});assert.equal(route(hash).filter,filter);const detail=routeHash({page:'application',id:'active',filter});assert.equal(route(detail).filter,filter);}
 assert.deepEqual(milestoneApplications(m.applications,'effective').map(a=>a.id),['active']);assert.deepEqual(milestoneApplications([], 'effective'),[]);assert.throws(()=>route('#/client/applications?milestone=unknown'));assert.throws(()=>route('#/client/home?milestone=sent'));assert.throws(()=>route('#/client/applications?milestone=sent&milestone=effective'));assert.throws(()=>milestoneApplications(m.applications,'unknown'));
});
test('SUI4 retained admin route normalizes for staff/client/supervisor while actual server authority stays strict',async()=>{
 for(const role of ['staff','client','supervisor'])assert.equal(authorizedRoute('#/client/configuration',role).page,'home');assert.equal(authorizedRoute('#/client/configuration','admin').page,'configuration');assert.equal(authorizedRoute('#/client/tasks','client').page,'home');assert.equal(authorizedRoute('#/client/application/app-1?milestone=sent','staff').filter,'sent');
 const f=await fixture();await assert.rejects(()=>f.store.read(principal('staff'),{kind:'workspace',practiceId:'p1',screen:'configuration'}));const w=await f.store.read(principal('staff'),{kind:'workspace',practiceId:'p1',screen:'tasks'});assert.equal(w.data.actor.id,'staff-maya');
});
test('SUI1 capability-provider failure after intent commit retains exact key across repaired retry',async()=>{
 const h=await uploadHarness();const original=h.f.objects.createUpload;h.f.objects.createUpload=async()=>{throw Error('SYNTHETIC capability service unavailable');};await h.invoke();const key=h.state.pending.command.key;assert.equal(h.f.db.row.payload.uploads.length,1);h.f.objects.createUpload=original;await h.invoke();assert.equal(h.f.db.row.payload.uploads.length,1);assert.equal(h.requests[1].key,key);assert.equal(h.state.pending.command.key,key);assert.equal(h.f.db.row.payload.state.events.filter(e=>e.type==='document.received').length,0);
});
