import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {FileStore} from '../server/store.mjs';
import {syntheticOperationsSeed} from '../build/domain/operations-seed.js';
import {internalModel,internalRows} from '../web/internal-model.mjs';
const C='client-avery',S='staff-maya',SUP='supervisor-jules',R='req-license',OLD='version-license-1';
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'internal-iw1-'));let serial=0;
 const now='2026-10-30T04:00:00.000Z',store=new FileStore(join(dir,'state.json'),{now:()=>now,digest:x=>createHash('sha256').update(x).digest('hex')},{seed:syntheticOperationsSeed});
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 return {store,run(actor,type,body={}){return store.command({actorId:actor,key:'SYN-IW1-'+(++serial),type,...body});},upload(){return this.run(C,'upload',{requirementId:R,source:'portal',receivedAt:now,fileName:'synthetic-iw1-license.txt',syntheticContent:'SYNTHETIC IW1 replacement '+serial}).result.versionId;},read(){const w=store.workspace(S,{practiceId:'p1',screen:'tasks'});return {w,m:internalModel(w)};}};
}
function waiting(f){return internalRows(f.read().m,{page:'documents',status:'waiting',requirementId:R});}
function assertRetained(f,version){
 const {w,m}=f.read(),r=w.data.requirements.find(r=>r.id===R);
 assert.equal(r.approvedVersionId,OLD);assert.equal(r.status,'approved');
 assert.equal(r.currentVersionId,version);assert.equal(f.store.state.versions.find(v=>v.id===OLD).valid,true);
 assert.equal(m.applications.find(a=>a.id==='app-avery-united').readiness.approved,1);
 assert.equal(m.ledger.filter(e=>e.versionId===OLD).length,1);
 return {w,m,r};
}
test('IW1 returned replacement remains Waiting with its actual version and authorized upload beside valid prior evidence',t=>{
 const f=fixture(t),v=f.upload();f.run(S,'review',{requirementId:R,versionId:v,decision:'returned',reason:'SYNTHETIC correction required'});
 const {m,r}=assertRetained(f,v),rows=waiting(f);assert.equal(rows.length,1);assert.equal(rows[0].version.id,v);assert.equal(rows[0].status,'Updated document requested');
 assert.equal(f.store.state.tasks.find(t=>t.id===r.taskId).status,'open');assert(rows[0].actions.some(a=>a.kind==='document.external-upload'));
 assert(!rows[0].actions.some(a=>a.kind==='document.approve'||a.kind==='document.return'));assert.equal(m.ledger.filter(e=>e.versionId===v).length,1);
 assert(m.rows.some(x=>x.group==='completed'&&x.version?.id===v&&x.status==='Review returned for correction'));
 assert(m.rows.some(x=>x.group==='completed'&&x.version?.id===OLD&&/prior version/.test(x.status)));
});
test('IW1 pending replacement remains Needs Staff Action without completing the new request from prior approval',t=>{
 const f=fixture(t),v=f.upload();assertRetained(f,v);assert.equal(waiting(f).length,0);
 const rows=internalRows(f.read().m,{page:'documents',status:'needs_action',requirementId:R});assert.equal(rows.length,1);assert.equal(rows[0].version.id,v);assert.match(rows[0].status,/review this version/);
 assert.deepEqual(rows[0].actions.map(a=>a.kind),['document.approve','document.return']);
});
test('IW1 reopened request after approved review remains Waiting without rewriting exact approval or credit',t=>{
 const f=fixture(t);assert.equal(waiting(f).length,0);f.run(S,'request',{requirementId:R});
 assertRetained(f,OLD);const rows=waiting(f);assert.equal(rows.length,1);assert.equal(rows[0].status,'Replacement document requested');
 assert(rows[0].actions.some(a=>a.kind==='document.external-upload'));assert.equal(f.read().m.ledger.filter(e=>e.versionId===OLD).length,1);
});
test('IW1 voiding pending replacement keeps the replacement request open and voided bytes unreviewable',t=>{
 const f=fixture(t),v=f.upload();f.run(SUP,'document.replace-pending',{requirementId:R,versionId:v,reason:'SYNTHETIC pending wrong file'});
 assertRetained(f,OLD);assert.equal(f.store.state.versions.find(x=>x.id===v).status,'void');const rows=waiting(f);assert.equal(rows.length,1);
 assert.equal(rows[0].status,'Replacement document requested');assert(rows[0].actions.some(a=>a.kind==='document.external-upload'));assert(!f.read().m.rows.some(x=>x.actions.some(a=>a.targetId===v)));
 const next=f.upload();assertRetained(f,next);assert.equal(waiting(f).length,0);assert(f.read().m.rows.some(x=>x.group==='needs_action'&&x.version?.id===next));
});
test('IW1 multiple return and replacement cycles preserve each review and replace only the current queue context',t=>{
 const f=fixture(t),first=f.upload();f.run(S,'review',{requirementId:R,versionId:first,decision:'returned',reason:'SYNTHETIC first correction'});
 const next=f.upload();assert.equal(waiting(f).length,0);f.run(S,'review',{requirementId:R,versionId:next,decision:'returned',reason:'SYNTHETIC second correction'});
 assertRetained(f,next);assert.equal(waiting(f).length,1);assert.equal(waiting(f)[0].version.id,next);
 const {m}=f.read();assert.equal(m.ledger.filter(e=>[first,next].includes(e.versionId)).length,2);assert(m.rows.some(x=>x.group==='completed'&&x.version?.id===first&&/prior version/.test(x.status)));
 const last=f.upload();f.run(S,'review',{requirementId:R,versionId:last,decision:'approved'});assert.equal(waiting(f).length,0);
 assert.equal(f.read().w.data.requirements.find(r=>r.id===R).approvedVersionId,last);assert.equal(f.read().m.ledger.filter(e=>[first,next,last].includes(e.versionId)).length,3);
});
test('IW1 invalidated prior approval cannot make a returned correction complete or erase earned review',t=>{
 const f=fixture(t),v=f.upload();f.run(S,'review',{requirementId:R,versionId:v,decision:'returned',reason:'SYNTHETIC correction'});
 f.run(S,'prerequisite.invalidate',{requirementId:R,versionId:OLD,reason:'SYNTHETIC obsolete original'});
 const {w,m}=f.read();assert.equal(w.data.requirements.find(r=>r.id===R).approvedVersionId,undefined);assert.equal(waiting(f).length,1);assert.equal(waiting(f)[0].version.id,v);
 assert.equal(m.applications.find(a=>a.id==='app-avery-united').readiness.approved,0);assert.match(m.rows.find(x=>x.eventId&&x.version?.id===OLD).status,/evidence invalidated/);assert.equal(m.ledger.filter(e=>e.requirementId===R).length,2);
});
test('IW1 scoped pause keeps correction Waiting with no write actions while approved evidence remains historical',t=>{
 const f=fixture(t),v=f.upload();f.run(S,'review',{requirementId:R,versionId:v,decision:'returned',reason:'SYNTHETIC correction'});
 f.run(S,'application.pause',{applicationId:'app-avery-united',reason:'SYNTHETIC scoped hold'});
 const rows=waiting(f);assert.equal(rows.length,1);assert.equal(rows[0].status,'Paused for this scope');assert.equal(rows[0].paused,true);assert.deepEqual(rows[0].actions,[]);assertRetained(f,v);
});
