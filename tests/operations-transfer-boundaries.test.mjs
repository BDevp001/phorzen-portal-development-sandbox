import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execute,view,recover} from '../build/domain/service.js';
import {syntheticOperationsSeed} from '../build/domain/operations-seed.js';
const rt={now:()=> '2026-10-28T15:20:00.000Z',digest:v=>createHash('sha256').update(v).digest('hex')};
function fixture(){let state=syntheticOperationsSeed(),n=0;return {get state(){return state;},run(c){const result=execute(state,{key:`transfer-boundary-${++n}`,...c},rt);state=result.state;return result;}};}
test('new owner does not inherit the former owners recorded leave or temporary coverage authority',()=>{
  const h=fixture();h.run({actorId:'supervisor-jules',type:'practice.set-leave',practiceId:'p1',onLeave:true,reason:'SYNTHETIC former owner leave'});
  h.run({actorId:'supervisor-jules',type:'coverage.assign',practiceId:'p1',taskId:'task-w9',coverageActorId:'staff-noah',urgent:true,reason:'SYNTHETIC prior urgent cover'});
  const tasks=structuredClone(h.state.tasks),history=structuredClone(h.state.events);
  h.run({actorId:'supervisor-jules',type:'practice.reassign',practiceId:'p1',newOwnerId:'staff-noah',reason:'SYNTHETIC whole-practice handoff'});
  assert.equal(h.state.practices.find(p=>p.id==='p1').ownerOnLeave,false);assert.equal(h.state.coverage.length,0);assert.deepEqual(h.state.events.slice(0,history.length),history);
  for(const t of tasks.filter(t=>t.status==='complete'))assert.deepEqual(h.state.tasks.find(x=>x.id===t.id),t);
  const before=structuredClone(h.state);assert.throws(()=>h.run({actorId:'supervisor-jules',type:'coverage.assign',practiceId:'p1',taskId:'task-w9',coverageActorId:'staff-maya',urgent:true,reason:'SYNTHETIC cannot reuse former leave'}),e=>e.code==='FORBIDDEN');assert.deepEqual(h.state,before);
  assert.deepEqual(view(h.state,'staff-noah','p1').credit,{review:0,followup:0,submission:0,reportingTimeZone:'Asia/Karachi'});
});
test('omitted or null initial reminder timing is not an admin setting and staff receipt recovery stays authorized',()=>{
  const h=fixture(),command={actorId:'staff-maya',key:'renewal-null-reminder-operation',type:'renewal.record',applicationId:'app-avery-united',episodeKey:'SYN-NULL-REMINDER',reference:'SYN-NULL-REFERENCE',remindAdminAt:null};h.run(command);
  assert.equal(recover(h.state,'staff-maya',command.key).state,'confirmed');assert.equal(h.run(command).replayed,true);assert.equal(h.state.operations.renewals[0].remindAdminAt,undefined);assert.equal(h.state.operations.adminNotices.length,0);
});
