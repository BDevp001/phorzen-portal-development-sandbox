import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execute,view,recover} from '../build/domain/service.js';
import {syntheticSeed} from '../build/domain/seed.js';
const NOW='2026-10-28T12:40:00.000Z';
function covered(){
  let state=syntheticSeed(),serial=0;
  const rt={now:()=>NOW,digest:s=>createHash('sha256').update(s).digest('hex')};
  const h={get state(){return state;},run(c){const out=execute(state,{key:`scope-regression-${++serial}`,...c},rt);state=out.state;return out;}};
  h.run({actorId:'staff-maya',type:'prerequisite.invalidate',requirementId:'req-license',versionId:'version-license-1',reason:'Other requirement outside coverage'});
  const upload=h.run({actorId:'client-avery',type:'upload',requirementId:'req-w9',source:'portal',fileName:'synthetic-scope.txt',receivedAt:NOW,syntheticContent:'SYNTHETIC OWN OPERATION'}).result;
  h.run({actorId:'supervisor-jules',type:'practice.set-leave',practiceId:'p1',onLeave:true,reason:'Leave'});
  h.run({actorId:'supervisor-jules',type:'coverage.assign',practiceId:'p1',taskId:'task-w9',coverageActorId:'staff-noah',urgent:true,reason:'Urgent single task'});
  return {h,command:{actorId:'staff-noah',key:'own-covered-review-receipt',type:'review',requirementId:'req-w9',versionId:upload.versionId,decision:'approved'}};
}
function assertMinimal(result){assert.deepEqual(Object.keys(result).sort(),['practiceId','state','taskId','versionId']);assert(!JSON.stringify(result).includes('Texas license'));assert(!('readiness'in result));}

test('covered command, durable receipt, recovery and replay all use the same minimal own-operation projection',()=>{
  const {h,command}=covered();const done=h.run(command),before=structuredClone(h.state);
  assertMinimal(done.result);assertMinimal(h.state.receipts[`${command.actorId}:${command.key}`].result);
  const confirmation=recover(h.state,command.actorId,command.key);assert.equal(confirmation.state,'confirmed');assertMinimal(confirmation.result);
  const replay=h.run(command);assert.equal(replay.replayed,true);assertMinimal(replay.result);assert.deepEqual(h.state,before);
  assert.throws(()=>view(h.state,command.actorId,'p1'),e=>e.code==='FORBIDDEN','Own operation confirmation must not restore practice browsing.');
});

test('ending leave revokes even own completed coverage receipt confirmation',()=>{
  const {h,command}=covered();h.run(command);h.run({actorId:'supervisor-jules',type:'practice.set-leave',practiceId:'p1',onLeave:false,reason:'Owner returned'});
  assert.throws(()=>recover(h.state,command.actorId,command.key),e=>e.code==='FORBIDDEN');assert.throws(()=>h.run(command),e=>e.code==='FORBIDDEN');
});

test('whole-practice reassignment revokes old coverage receipts without deleting their history',()=>{
  const {h,command}=covered();h.run(command);const receipt=structuredClone(h.state.receipts[`${command.actorId}:${command.key}`]);
  h.run({actorId:'admin-robin',key:'reassignment-revokes-old-grant',type:'practice.reassign',practiceId:'p1',newOwnerId:'staff-maya',reason:'Explicit whole-practice transfer boundary'});
  assert.throws(()=>recover(h.state,command.actorId,command.key),e=>e.code==='FORBIDDEN');assert.throws(()=>h.run(command),e=>e.code==='FORBIDDEN');
  assert.deepEqual(h.state.receipts[`${command.actorId}:${command.key}`],receipt);assert(h.state.events.some(e=>e.type==='document.reviewed'&&e.actorId===command.actorId));
});

test('revoked/replaced coverage grant and role revocation cannot recover a completed covered operation',()=>{
  for(const mutate of [s=>{s.coverage=[];},s=>{s.coverage[0].grantId='different-supervisor-grant';},s=>{s.identities.find(i=>i.id==='staff-noah').role='client';}]){
    const {h,command}=covered();h.run(command);mutate(h.state);
    assert.throws(()=>recover(h.state,command.actorId,command.key),e=>e.code==='FORBIDDEN');assert.throws(()=>h.run(command),e=>e.code==='FORBIDDEN');
  }
});

test('the operation receipt is actor-bound and does not expose another actor’s saved result',()=>{
  const {h,command}=covered();h.run(command);
  assert.equal(recover(h.state,'client-avery',command.key).state,'unknown');assert.equal(recover(h.state,'staff-maya',command.key).state,'unknown');
});
