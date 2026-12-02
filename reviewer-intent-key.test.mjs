import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync,writeFileSync} from 'node:fs';import {webcrypto,randomUUID} from 'node:crypto';
import {fixture,principal} from './tests/helpers/staging-fixture.mjs';import {portalModel} from './web/portal-model.mjs';
import {validateDemoTextFile} from './web/client-dialogs.mjs';
const source=readFileSync(new URL('./web/portal.mjs',import.meta.url),'utf8');
const submitSource=source.slice(source.indexOf('async function submit(form){'),source.indexOf("document.addEventListener('submit'"));
test('UI pending upload metadata survives a committed intent response loss and retry keeps the same key',async()=>{
 const f=await fixture(),workspace=await f.store.read(principal('client'),{kind:'workspace',practiceId:'p1',screen:'documents'}),model=portalModel(workspace),action=model.actions.find(x=>x.kind==='document.upload');
 const state={session:{actor:model.actor},workspace,model,pending:null,error:''};let saved=0;const requestedKeys=[];
 const error={textContent:''},button={disabled:false},file=new File(['SYNTHETIC independent lost intent'], 'synthetic-intent.txt',{type:'text/plain'});
 const form={id:'upload-form',dataset:{actionId:action.id},isConnected:true,querySelector(selector){if(selector==='#form-error')return error;if(selector==='button[type=submit]')return button;if(selector==='[name=file]')return {files:[file]};throw Error('Unexpected fixture selector');}};
 const context=vm.createContext({state,crypto:{subtle:webcrypto.subtle,randomUUID},URL,Uint8Array,validateDemoTextFile,FormData:class{*[Symbol.iterator](){yield ['receivedAt','2026-10-28T11:00:00Z'];}},
  api:async(path,{data})=>{assert.equal(path,'/api/storage/intents');requestedKeys.push(data.key);await f.storage.prepare(principal('client'),data);throw Error('SYNTHETIC initial intent response lost after commit');},
  pendingSave(){saved++;},render(){},postPending(){throw Error('No response was available for finalization');}});
 vm.runInContext(submitSource+'\nglobalThis.invokeSubmit=submit;',context);
 await context.invokeSubmit(form);await context.invokeSubmit(form);
 const proof={intent_requests:requestedKeys.length,keys_identical:requestedKeys[0]===requestedKeys[1],durable_intent_count:f.db.row.payload.uploads.length,pending_metadata_retained:state.pending!==null,persistence_calls:saved,domain_receipts:f.db.row.payload.state.events.filter(x=>x.type==='document.received').length};
 writeFileSync('intent-response-loss-reproduction.json',JSON.stringify(proof,null,2));
 assert.equal(proof.pending_metadata_retained,true,'Initial intent response loss must retain the original operation metadata before a retry');
 assert.equal(proof.keys_identical,true);assert.equal(proof.durable_intent_count,1);
});
