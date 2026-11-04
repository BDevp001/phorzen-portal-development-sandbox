import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {webcrypto,randomUUID} from 'node:crypto';
import {hostedFixture} from './helpers/hosted-services-fixture.mjs';
import {portalModel} from '../web/portal-model.mjs';
import {bindUploadIntent} from '../web/upload-intent.mjs';
import {commandAcknowledged,classifyRecovery} from '../web/acknowledgements.mjs';
const source=readFileSync(new URL('../web/portal.mjs',import.meta.url),'utf8');
const pendingSource=source.slice(source.indexOf('const pendingKey='),source.indexOf('function notice('));
const functions=source.slice(source.indexOf('async function postPending(){'),source.indexOf("document.addEventListener('submit'"));
test('actual UI submit uses same-origin credentials/capability header and stores no capability, file bytes or tokens',async()=>{
 const f=await hostedFixture(),workspace=await(await f.call('/api/workspace?practiceId=p1&screen=documents')).json(),model=portalModel(workspace),action=model.actions.find(a=>a.kind==='document.upload'),session=await(await f.call('/api/session')).json();
 const state={model,workspace,session,pending:null,generation:1,sessionEpoch:1,health:{storageOrigin:f.input.supabaseOrigin},error:''},stored=new Map(),snapshots=[],trace=[];let cap,uploaded;
 const api=async(path,options={})=>{const r=await f.call(path,options),body=await r.json();if(!r.ok)throw Error(body.code);if(path==='/api/storage/intents')cap=body.upload.headers['X-Portal-Upload-Capability'];return body;};
 const context=vm.createContext({state,crypto:{subtle:webcrypto.subtle,randomUUID},Uint8Array,URL,URLSearchParams,JSON,bindUploadIntent,commandAcknowledged,classifyRecovery,api,location:{origin:f.input.origin},FormData:class{*[Symbol.iterator](){yield ['receivedAt',f.clock.now()];}},sessionStorage:{getItem:k=>stored.get(k)??null,setItem:(k,v)=>{snapshots.push(v);stored.set(k,v);},removeItem:k=>stored.delete(k)},dialog:{close(){trace.push('close');}},notice(){trace.push('notice');},load:async()=>trace.push('load'),render(){trace.push('render');},fetch:async(url,options)=>{uploaded={url,options};assert.equal(options.credentials,'same-origin');assert.equal(options.headers['X-Portal-Upload-Capability'],cap);return f.call(new URL(url).pathname,{method:options.method,raw:options.body,headers:options.headers});}});
 const file=new File(['SYNTHETIC mediated UI actual file'],'synthetic-ui.txt',{type:'text/plain'}),form={id:'upload-form',dataset:{actionId:action.id},isConnected:true,querySelector(s){if(s==='#form-error')return {textContent:''};if(s==='button[type=submit]')return {disabled:false};if(s==='[name=file]')return {files:[file]};throw Error(s);}};
 vm.runInContext(pendingSource+functions+'\nglobalThis.submitForm=submit;',context);await context.submitForm(form);assert.equal(state.pending,null,state.error);assert.ok(uploaded);assert.equal(new URL(uploaded.url).search,'');assert.equal(snapshots.some(s=>s.includes(cap)||s.includes('SYNTHETIC mediated UI actual file')||s.includes('accessToken')),false);assert.equal(f.bytes.size,1);assert.equal(f.db.row.payload.state.events.filter(e=>e.type==='document.received').length,1);assert.deepEqual(trace,['close','notice','load']);
});
test('mediated UI intent validator rejects missing capabilities or unrecognized extra upload headers/modes',()=>{
 const pending={kind:'upload'},base={intentId:'intent-id',state:'pending',documentReceived:false,upload:{url:'https://example.invalid/api/storage/upload/intent-id',expiresIn:120,overwrite:false,mode:'application-mediated',headers:{'X-Portal-Upload-Capability':'a'.repeat(64)}}};assert.equal(bindUploadIntent(pending,base).intentId,'intent-id');for(const upload of [{...base.upload,headers:{}},{...base.upload,headers:{...base.upload.headers,Authorization:'untrusted'}},{...base.upload,mode:'unknown'},{...base.upload,mode:undefined}])assert.throws(()=>bindUploadIntent(pending,{...base,upload}));
});
