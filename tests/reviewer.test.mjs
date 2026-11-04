import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execute,view,recover,readiness} from '../build/domain/service.js';
import {syntheticSeed} from '../build/domain/seed.js';
import {instant} from '../build/domain/time.js';
const NOW='2026-10-28T12:40:00.000Z';
function harness(){let state=syntheticSeed(),i=0;const rt={now:()=>NOW,digest:v=>createHash('sha256').update(v).digest('hex')};return {get state(){return state;},run(c){const r=execute(state,{key:`reviewer-operation-${++i}`,...c},rt);state=r.state;return r;}};}
function upload(h,extra={}){return h.run({actorId:'client-avery',type:'upload',requirementId:'req-w9',source:'portal',fileName:'synthetic-w9.txt',receivedAt:NOW,syntheticContent:'SYNTHETIC independent W9',...extra}).result;}
function temporaryReview({invalidateOther=false}={}){
 const h=harness();
 if(invalidateOther)h.run({actorId:'staff-maya',type:'prerequisite.invalidate',requirementId:'req-license',versionId:'version-license-1',reason:'SYNTHETIC unrelated scope blocker'});
 const v=upload(h);
 h.run({actorId:'supervisor-jules',type:'practice.set-leave',practiceId:'p1',onLeave:true,reason:'SYNTHETIC leave'});
 h.run({actorId:'supervisor-jules',type:'coverage.assign',practiceId:'p1',taskId:'task-w9',coverageActorId:'staff-noah',urgent:true,reason:'SYNTHETIC urgent W9 only'});
 return {h,cmd:{actorId:'staff-noah',key:'reviewer-covered-approval',type:'review',requirementId:'req-w9',versionId:v.versionId,decision:'approved'}};
}
test('V2-R1 covered review response must not expose blockers outside the covered requirement',()=>{
 const {h,cmd}=temporaryReview({invalidateOther:true});
 const scoped=view(h.state,'staff-noah','p1');assert.deepEqual(scoped.requirements.map(r=>r.id),['req-w9']);assert(!JSON.stringify(scoped).includes('Texas license'));
 const response=h.run(cmd);
 assert(!JSON.stringify(response.result).includes('Texas license'),'Covered review command disclosed unrelated Texas license blocker');
});
test('V2-R2 covered staff can confirm their own committed review after a lost response',()=>{
 const {h,cmd}=temporaryReview();const saved=h.run(cmd);assert.equal(saved.result.state,'approved');assert.equal(h.state.tasks.find(t=>t.id==='task-w9').status,'complete');
 const recovered=recover(h.state,cmd.actorId,cmd.key);assert.equal(recovered.state,'confirmed');
 assert.equal(h.run(cmd).replayed,true);
});
test('V2-R3 pausing future work does not erase the recorded document-review milestone',()=>{
 const h=harness(),v=upload(h);h.run({actorId:'staff-maya',type:'review',requirementId:'req-w9',versionId:v.versionId,decision:'approved'});
 const mid='app-avery-united:reviewed';assert.equal(view(h.state,'client-avery').milestones.find(m=>m.id===mid).complete,true);
 h.run({actorId:'staff-maya',type:'application.pause',applicationId:'app-avery-united',reason:'SYNTHETIC client-requested pause'});
 assert.equal(readiness(h.state,'app-avery-united').ready,false);assert.equal(h.state.versions.find(v=>v.id==='version-license-1').status,'approved');
 assert.equal(view(h.state,'client-avery').milestones.find(m=>m.id===mid).complete,true,'Completed exact-version reviews disappeared from the milestone on pause');
});
test('V2-R4 impossible calendar instants reject rather than normalize source provenance',()=>{
 for(const at of ['2026-02-30T12:00:00Z','2026-04-31T12:00:00Z'])assert.throws(()=>instant(at),e=>e.code==='INVALID_TIME');
});
test('Control: client and staff external receipt preserve distinct uploader/source and shared normal review gate',()=>{
 for(const actorId of ['client-avery','staff-maya']){const h=harness(),r=upload(h,{actorId,source:actorId==='client-avery'?'portal':'email'}),v=h.state.versions.find(v=>v.id===r.versionId);assert.equal(v.uploaderId,actorId);assert.equal(v.onBehalfOfId,'client-avery');assert.equal(v.status,'pending');assert.equal(readiness(h.state,'app-avery-united').ready,false);}
});
test('Control: unsupported live/final/deletion/export commands fail without state mutation',()=>{
 for(const type of ['application.activate','application.reverse','practice.delete','bulk.export','import.run','email.send']){const h=harness(),before=structuredClone(h.state);assert.throws(()=>h.run({actorId:'admin-robin',type}),e=>e.code==='COMMAND_DISABLED');assert.deepEqual(h.state,before);}
});
test('Control: same-version repeated approval cannot add credit, and conflicting decision is rejected',()=>{
 const h=harness(),r=upload(h),c={actorId:'staff-maya',type:'review',requirementId:'req-w9',versionId:r.versionId,decision:'approved'};h.run(c);const n=h.state.events.filter(e=>e.credit==='review').length;h.run(c);assert.equal(h.state.events.filter(e=>e.credit==='review').length,n);assert.throws(()=>h.run({...c,decision:'returned',reason:'SYNTHETIC conflict'}),e=>e.code==='VERSION_PROTECTED');
});
