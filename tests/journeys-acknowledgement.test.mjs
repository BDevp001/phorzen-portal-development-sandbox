import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

function sourceParts(){const s=readFileSync('public-journeys/app.js','utf8');return {protocol:s.slice(s.indexOf('async function api('),s.indexOf('function controlsBusy(')),post:s.slice(s.indexOf('async function postPending('),s.indexOf('function renderRecovery(')),render:s.slice(s.indexOf('function renderRecovery('),s.indexOf("byId('identity').addEventListener"))};}
const clone=value=>structuredClone(value);
function pending(type='upload',extra={}){return {acknowledgementVersion:1,practiceId:'p1',command:{actorId:'client-avery',key:'SYN-J1-BOUND-OPERATION',type,...extra}};}
function operation(p){return {version:1,actorId:p.command.actorId,key:p.command.key};}
function ack(p,result,replayed=false){return {ok:true,operation:operation(p),result,replayed};}
const saved={practiceId:'p1',taskId:'task-w9',versionId:'version-saved',state:'confirmed'};
function protocol(){const context=vm.createContext({});vm.runInContext(sourceParts().protocol,context);assert.equal(typeof context.commandAcknowledged,'function','Protocol helper is present in reviewer extraction');assert.equal(typeof context.classifyRecovery,'function');return context;}
function postHarness(p,{response={ok:true},status=200,recovered={state:'unknown'},jsonThrows=false}={}){
 const trace=[],sent=[],state={actorId:p.command.actorId,pending:{[p.command.actorId]:p},drafts:new Map([['draft',{text:'SYNTHETIC preserved'}]])};
 const context=vm.createContext({state,fetch:async(path,options)=>{sent.push({path,options});return {ok:status>=200&&status<300,status,json:async()=>{if(jsonThrows)throw Error('malformed JSON');return response;}};},clearPending:id=>{delete state.pending[id];trace.push('cleared');},refresh:async()=>trace.push('refresh'),main:{replaceChildren(){}},node(){},recovery:async()=>{trace.push('recovery');return recovered;}});
 const parts=sourceParts();vm.runInContext(parts.protocol+'\n'+parts.post,context);
 return {state,trace,sent,run:()=>context.postPending(p)};
}
const cases=[
 ['portal upload',pending('upload',{requirementId:'req-w9'}),saved],
 ['external upload',pending('upload',{requirementId:'req-w9',source:'email'}),saved],
 ['document request',pending('request',{requirementId:'req-w9'}),{practiceId:'p1',taskId:'task-w9',state:'requested'}],
 ['exact version approval',pending('review',{requirementId:'req-w9',versionId:'version-review',decision:'approved'}),{practiceId:'p1',taskId:'task-review',versionId:'version-review',state:'approved'}],
 ['exact version return',pending('review',{requirementId:'req-w9',versionId:'version-review',decision:'returned'}),{practiceId:'p1',taskId:'task-review',versionId:'version-review',state:'returned'}],
 ['actual submission',pending('payer.submit',{applicationId:'app-one'}),{practiceId:'p1',submissionId:'submission-one',state:'Application Submitted'}],
 ['actual follow-up',pending('payer.followup.record',{applicationId:'app-one'}),{practiceId:'p1',followupId:'followup-one',state:'completed'}],
 ['support open',pending('support.open',{practiceId:'p1'}),{practiceId:'p1',threadId:'thread-one',taskId:'task-support'}],
 ['support reply',pending('support.reply',{threadId:'thread-one'}),{practiceId:'p1',threadId:'thread-one',taskId:'task-support'}],
 ['support resolve',pending('support.resolve',{threadId:'thread-one'}),{practiceId:'p1',threadId:'thread-one',taskId:'task-support'}],
 ['support reopen',pending('support.reopen',{threadId:'thread-one'}),{practiceId:'p1',threadId:'thread-one',taskId:'task-support-new'}],
 ['simulated effect failure',pending('effect.run',{jobId:'job-one',simulateFailure:true}),{practiceId:'p1',jobId:'job-one',state:'pending'}],
 ['simulated effect retry',pending('effect.run',{jobId:'job-one',simulateFailure:false}),{practiceId:'p1',jobId:'job-one',state:'complete'}],
 ['local audit retry',pending('local.retry-activation',{practiceId:'p1'}),{practiceId:'p1',state:'retry-recorded'}],
];
for(const [label,p,result]of cases)test(`J1 complete ${label} receipt validates first-save/replay and recovery`,()=>{
 const h=protocol();for(const replayed of [false,true])assert.equal(h.commandAcknowledged(p,ack(p,result,replayed)),true);
 assert.equal(h.classifyRecovery(p,{state:'confirmed',operation:operation(p),result}), 'confirmed');
 assert.equal(h.commandAcknowledged(p,ack(p,{practiceId:'p1'})),false,'Partial command result is not confirmation');
 assert.equal(h.commandAcknowledged(p,ack(p,{...result,practiceId:'p2'})),false,'Other practice result is not confirmation');
 assert.equal(h.commandAcknowledged(p,ack(p,{...result,practiceId:''})),false);
});

test('J1 all new receipts require exact versioned operation selector and a real boolean replay flag',()=>{
 const h=protocol(),p=pending('upload',{requirementId:'req-w9'}),good=ack(p,saved);
 for(const change of [null,{},true,[],{ok:true},{ok:true,result:saved},{...good,operation:undefined},{...good,operation:null},{...good,operation:{version:2,actorId:p.command.actorId,key:p.command.key}},{...good,operation:{...operation(p),actorId:'staff-other'}},{...good,operation:{...operation(p),key:'SYN-OTHER-OPERATION'}},{...good,replayed:undefined},{...good,replayed:0},{...good,replayed:'false'},{...good,ok:false},{...good,result:null},{...good,result:[]},{...good,result:true}])assert.equal(h.commandAcknowledged(p,change),false,JSON.stringify(change));
});

test('J1 exact result identifiers bind review version, thread, job and covered task',()=>{
 const h=protocol();
 for(const [type,command,result,bad]of [
  ['review',{versionId:'version-one',requirementId:'req-w9',decision:'approved'},{practiceId:'p1',versionId:'version-one',taskId:'task-one',state:'approved'},{versionId:'version-other'}],
  ['support.reply',{threadId:'thread-one'},{practiceId:'p1',threadId:'thread-one',taskId:'task-one'},{threadId:'thread-other'}],
  ['effect.run',{jobId:'job-one',simulateFailure:false},{practiceId:'p1',jobId:'job-one',state:'complete'},{jobId:'job-other'}],
  ['payer.followup.record',{applicationId:'app-one',taskId:'task-covered'},{practiceId:'p1',taskId:'task-covered',state:'completed'},{taskId:'task-other'}],
 ]){const p=pending(type,command);assert.equal(h.commandAcknowledged(p,ack(p,result)),true);assert.equal(h.commandAcknowledged(p,ack(p,{...result,...bad})),false);}
 const review=pending('review',{versionId:'version-one',decision:'approved'});assert.equal(h.commandAcknowledged(review,ack(review,{practiceId:'p1',versionId:'version-one',taskId:'task-one',state:'returned'})),false);
});

test('J1 accepted exact-task minimal results do not require wider identifiers absent from scoped receipts',()=>{
 const h=protocol(),p=pending('payer.followup.record',{applicationId:'app-one',taskId:'task-covered'}),result={practiceId:'p1',taskId:'task-covered',state:'completed'};
 assert.equal(h.commandAcknowledged(p,ack(p,result)),true);assert.equal(h.classifyRecovery(p,{state:'confirmed',operation:operation(p),result}), 'confirmed');
 const whole=pending('payer.followup.record',{applicationId:'app-one'});assert.equal(h.commandAcknowledged(whole,ack(whole,result)),false,'Unbound missing followup ID must not look like covered success');
});

test('J1 malformed confirmed/unknown recovery remains uncertain and cannot authorize retry',()=>{
 const h=protocol(),p=pending('upload',{requirementId:'req-w9'});
 for(const value of [null,[],true,{}, {state:'confirmed'}, {state:'confirmed',result:saved},{state:'confirmed',operation:operation(p),result:{}},{state:'confirmed',operation:{...operation(p),key:'WRONG-KEY'},result:saved},{state:'unknown'},{state:'unknown',operation:{...operation(p),actorId:'wrong-actor'}},{state:'pending-finalization'},{state:'not-a-state',operation:operation(p)}])assert.equal(h.classifyRecovery(p,value),'uncertain',JSON.stringify(value));
 assert.equal(h.classifyRecovery(p,{state:'unknown',operation:operation(p)}),'unknown');
 assert.equal(h.classifyRecovery(p,{state:'pending-finalization',operation:operation(p)}),'pending-finalization');
});

test('J1 marker-absent legacy control still requires complete old result and boolean replay indicator',()=>{
 const h=protocol(),p={command:{actorId:'client-avery',key:'SYN-LEGACY-ACK',type:'upload',requirementId:'req-w9'}};
 assert.equal(h.commandAcknowledged(p,{ok:true,result:saved,replayed:false}),true);
 for(const value of [{ok:true},{ok:true,result:{}},{ok:true,result:saved},{ok:true,result:saved,replayed:'false'}])assert.equal(h.commandAcknowledged(p,value),false);
});

for(const [label,response]of [['missing result',{ok:true}],['wrong operation actor',{ok:true,replayed:false,operation:{version:1,actorId:'wrong-actor',key:'SYN-J1-BOUND-OPERATION'},result:saved}],['wrong practice',{ok:true,replayed:false,operation:{version:1,actorId:'client-avery',key:'SYN-J1-BOUND-OPERATION'},result:{...saved,practiceId:'p2'}}]])test(`J1 ambiguous ${label} resolves unconfirmed without throwing or clearing drafts/pending`,async()=>{
 const p=pending('upload',{requirementId:'req-w9'}),h=postHarness(p,{response,recovered:{state:'unknown'}}),result=await h.run();assert.equal(result.confirmed,false);assert.equal(result.state,'uncertain');assert.equal(h.state.pending[p.command.actorId],p);assert.equal(h.state.drafts.get('draft').text,'SYNTHETIC preserved');assert.deepEqual(h.trace,['recovery']);assert.equal(h.sent.length,1);
});

test('J1 valid server recovery may confirm an ambiguous command response once',async()=>{
 const p=pending('upload',{requirementId:'req-w9'}),h=postHarness(p,{response:{ok:true},recovered:{state:'confirmed',operation:operation(p),result:saved}}),result=await h.run();assert.equal(result.confirmed,true);assert.equal(h.state.pending[p.command.actorId],undefined);assert.deepEqual(h.trace,['recovery','cleared','refresh']);assert.equal(h.sent.length,1);
});

test('J1 well-formed current receipt confirms without recovery and preserves exact posted key/payload',async()=>{
 const p=pending('upload',{requirementId:'req-w9'}),h=postHarness(p,{response:ack(p,saved,true)}),result=await h.run();assert.equal(result.confirmed,true);assert.deepEqual(h.trace,['cleared','refresh']);assert.equal(h.sent[0].options.body,JSON.stringify(p.command));
});

test('J1 definite structured domain rejection may clear pending but retains the editable draft',async()=>{
 const p=pending('upload',{requirementId:'req-w9'}),h=postHarness(p,{status:400,response:{ok:false,code:'INVALID_INPUT',error:'Synthetic document input rejected.'}});await assert.rejects(h.run());assert.equal(h.state.pending[p.command.actorId],undefined);assert.equal(h.state.drafts.get('draft').text,'SYNTHETIC preserved');assert.deepEqual(h.trace,['cleared']);
});

for(const [label,options]of [['unstructured 400',{status:400,response:{error:'incomplete'}}],['malformed 403 JSON',{status:403,jsonThrows:true}],['null 400',{status:400,response:null}],['server 500',{status:500,response:{ok:false,code:'LOCAL_PERSISTENCE_ERROR',error:'Synthetic failure.'}}]])test(`J1 ${label} is not a definite no-save rejection`,async()=>{
 const p=pending('upload',{requirementId:'req-w9'}),h=postHarness(p,options),result=await h.run();assert.equal(result.confirmed,false);assert.equal(h.state.pending[p.command.actorId],p);assert(!h.trace.includes('cleared'));assert.equal(h.state.drafts.get('draft').text,'SYNTHETIC preserved');
});

function recoveryControls(p,recovered){const buttons=[],trace=[],state={actorId:p.command.actorId,pending:{[p.command.actorId]:p}},box={replaceChildren(){},append(){}};const context=vm.createContext({state,byId:()=>box,node(){return {};},btn:(label,fn)=>{buttons.push({label,fn});return {};},controlsBusy(){},message:(text)=>trace.push(text),clearPending:id=>{delete state.pending[id];},refresh:async()=>{},recovery:async()=>recovered,postPending:async value=>{trace.push({post:clone(value.command)});return {confirmed:true};}});const parts=sourceParts();vm.runInContext(parts.protocol+'\n'+parts.render,context);context.renderRecovery();return {buttons,trace,state};}
for(const [label,recovered]of [['malformedunknown',{state:'unknown'}],['malformedconfirmed',{state:'confirmed',result:saved}],['pending',{state:'pending-finalization',operation:{version:1,actorId:'client-avery',key:'SYN-J1-BOUND-OPERATION'}}]])test(`J1 recovery retry button cannot POST for ${label}`,async()=>{
 const p=pending('upload',{requirementId:'req-w9'}),h=recoveryControls(p,recovered);const retry=h.buttons.find(b=>b.label.startsWith('Recover then retry'));assert(retry);await retry.fn();assert(!h.trace.some(value=>value?.post));assert.equal(h.state.pending[p.command.actorId],p);
});

test('J1 recovery retry button sends only the original payload after selector-validated unknown',async()=>{
 const p=pending('upload',{requirementId:'req-w9',syntheticContent:'SYNTHETIC retained bytes'}),h=recoveryControls(p,{state:'unknown',operation:operation(p)});await h.buttons.find(b=>b.label.startsWith('Recover then retry')).fn();const sent=h.trace.filter(value=>value?.post);assert.equal(sent.length,1);assert.deepEqual(sent[0].post,p.command);
});

test('J1 unsupported acknowledgement marker cannot fall back to legacy acceptance',()=>{
 const h=protocol(),p={...pending('upload',{requirementId:'req-w9'}),acknowledgementVersion:2};assert.equal(h.commandAcknowledged(p,{ok:true,result:saved,replayed:false}),false);assert.equal(h.commandAcknowledged(p,ack(p,saved)),false);
});

test('J1 upload confirmation requires concrete version/task identifiers and a recognized result state',()=>{
 const h=protocol(),p=pending('upload',{requirementId:'req-w9'});
 for(const change of [{taskId:undefined},{versionId:undefined},{taskId:''},{versionId:''},{taskId:5},{versionId:[]},{state:undefined},{state:null},{state:''},{state:'made-up-success'}])assert.equal(h.commandAcknowledged(p,ack(p,{...saved,...change})),false,JSON.stringify(change));
});

test('J1 the form caller keeps its draft/dialog and never announces success for an unconfirmed outcome',async()=>{
 const src=readFileSync('public-journeys/app.js','utf8'),open=src.slice(src.indexOf('function openAction('),src.indexOf('async function recovery('));let submit,closed=0;const messages=[],state={actorId:'client-avery',practiceId:'p1',workspace:{data:{}},pending:{},drafts:new Map()};
 const element=()=>({append(){},setAttribute(){},textContent:''});const form={...element(),reportValidity:()=>true,addEventListener:(kind,fn)=>{if(kind==='submit')submit=fn;}};
 const context=vm.createContext({state,node:tag=>tag==='form'?form:element(),dialog:{replaceChildren(){},append(){},showModal(){},close(){closed++;}},btn:()=>element(),fieldsFor:()=>[],crypto:{randomUUID:()=> 'SYN-FORM-PRESERVED-OP'},FormData:class{*[Symbol.iterator](){}},buildCommand:(_action,_values,ctx)=>({...ctx,type:'upload',requirementId:'req-w9'}),persistPending(){},controlsBusy(){},postPending:async()=>({confirmed:false,state:'uncertain'}),message:text=>messages.push(text),renderRecovery(){}});
 vm.runInContext(open,context);context.openAction({id:'document.upload:req-w9',kind:'document.upload',targetId:'req-w9',label:'Synthetic upload'});assert.equal(typeof submit,'function');await submit({preventDefault(){}});
 assert.equal(closed,0);assert.equal(state.drafts.size,1);assert.equal(state.pending['client-avery'].command.key,'SYN-FORM-PRESERVED-OP');assert.equal(state.pending['client-avery'].acknowledgementVersion,1);assert(!messages.some(text=>/action is confirmed/i.test(text)));
});
