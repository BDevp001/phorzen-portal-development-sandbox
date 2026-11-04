import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync,writeFileSync} from 'node:fs';
import {fixture,principal,deferred} from './tests/helpers/staging-fixture.mjs';import {commandAcknowledged,classifyRecovery} from './web/acknowledgements.mjs';
const code=readFileSync(new URL('./web/portal.mjs',import.meta.url),'utf8');
const extracted=code.slice(code.indexOf('async function postPending(){'),code.indexOf('async function submit(form){'));
for(const mode of ['post','recovery'])test(`an old ${mode} completion cannot discard the newly signed-in actor's pending operation`,async()=>{
 const f=await fixture(),a={kind:'command',practiceId:'p1',acknowledgementVersion:1,command:{actorId:'admin-robin',key:'SYNTHETIC-ADMIN-UNCERTAIN-001',type:'support.open',practiceId:'p1',subject:'SYNTHETIC old admin operation',text:'SYNTHETIC admin support text'}};
 const b={kind:'command',practiceId:'p1',acknowledgementVersion:1,command:{actorId:'staff-maya',key:'SYNTHETIC-STAFF-UNCERTAIN-002',type:'support.open',practiceId:'p1',subject:'SYNTHETIC current staff operation',text:'SYNTHETIC separate staff support text'}};
 const state={session:{actor:{id:'admin-robin'}},model:{practice:{id:'p1'}},pending:a},storage=new Map(),gate=deferred(),entered=deferred();let reloads=0,notices=0;
 const storageKey=()=>`phorzen-synthetic-pending:${state.session.actor.id}`;
 const save=()=>{if(state.pending)storage.set(storageKey(),JSON.stringify(state.pending));else storage.delete(storageKey());return true;};save();
 if(mode==='recovery')await f.store.command(principal('admin'),a.command);
 const context=vm.createContext({state,URLSearchParams,commandAcknowledged,classifyRecovery,pendingSave:save,dialog:{close(){}},notice(){notices++;},load:async()=>{reloads++;},render(){},bindUploadIntent(){throw Error('No upload in this bounded fixture');},
  api:async(path,options)=>{let result;if(mode==='post'){assert.equal(path,'/api/command');result=await f.store.command(principal('admin'),options.data);}else{assert.match(path,/^\/api\/recovery/);result=await f.store.read(principal('admin'),{kind:'recovery',key:a.command.key});}entered.resolve();await gate.promise;return result;}});
 vm.runInContext(extracted+'\nglobalThis.invoke= '+(mode==='post'?'postPending':'checkRecovery')+';',context);
 const running=context.invoke();await entered.promise;
 // Normal actor switch loads that actor's own independently retained operation.
 state.session={actor:{id:'staff-maya'}};state.pending=b;save();const beforeB=storage.get(storageKey());gate.resolve();await running;
 const bRecovery=await f.store.read(principal('staff'),{kind:'recovery',key:b.command.key});
 const proof={mode,current_actor:state.session.actor.id,current_pending_retained:state.pending?.command?.key===b.command.key,current_actor_storage_retained:storage.get(storageKey())===beforeB,old_actor_storage_retained:storage.has('phorzen-synthetic-pending:admin-robin'),old_operation_thread_count:f.db.row.payload.state.threads.length,current_actor_command_executed:bRecovery.state==='confirmed',late_notice_count:notices,late_reload_count:reloads};
 writeFileSync(`actor-race-${mode}.json`,JSON.stringify(proof,null,2));
 assert.equal(proof.current_pending_retained,true,'An old actor completion must not erase the current actor pending command');assert.equal(proof.current_actor_storage_retained,true);
});
