import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {FileStore} from '../server/store.mjs';
import {syntheticOperationsSeed} from '../build/domain/operations-seed.js';
const NOW='2026-10-28T12:40:00.000Z',clock={now:()=>NOW,digest:v=>createHash('sha256').update(v).digest('hex')};
test('existing persisted document receipt and staff approval are distinct stable per-version events across atomic failure, retry and restart',t=>{
 const dir=mkdtempSync(join(tmpdir(),'document-interaction-contract-')),path=join(dir,'state.json');let store=new FileStore(path,clock,{seed:syntheticOperationsSeed});t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 const upload={actorId:'client-avery',key:'SYN-INTERACTION-UPLOAD',type:'upload',requirementId:'req-w9',source:'portal',fileName:'synthetic-interaction.txt',receivedAt:'2026-10-28T11:40:00Z',syntheticContent:'SYNTHETIC document interaction fixture'};
 const before=readFileSync(path,'utf8');store.beforeCommit=()=>{throw new Error('SYNTHETIC atomic persistence failure');};assert.throws(()=>store.command(upload));assert.equal(readFileSync(path,'utf8'),before);assert.equal(store.state.events.filter(e=>e.type==='document.received').length,0);
 store.beforeCommit=undefined;const receipt=store.command(upload).result,versionId=receipt.versionId;let received=store.state.events.filter(e=>e.type==='document.received'&&e.details.versionId===versionId);assert.equal(received.length,1);assert.equal(received[0].credit,null);assert.equal(store.state.events.filter(e=>e.type==='document.reviewed'&&e.details.versionId===versionId).length,0);assert.equal(store.view('client-avery').requirements.find(r=>r.id==='req-w9').status,'pending-review');
 const receivedSnapshot=structuredClone(received[0]);store.close();store=new FileStore(path,clock,{seed:syntheticOperationsSeed});assert.equal(store.command(upload).replayed,true);store.command({...upload,key:'SYN-INTERACTION-UPLOAD-CROSS-KEY'});assert.equal(store.state.events.filter(e=>e.type==='document.received'&&e.details.versionId===versionId).length,1);
 const review={actorId:'staff-maya',key:'SYN-INTERACTION-APPROVE',type:'review',requirementId:'req-w9',versionId,decision:'approved'};store.command(review);const approved=store.state.events.filter(e=>e.type==='document.reviewed'&&e.details.versionId===versionId&&e.details.decision==='approved');assert.equal(approved.length,1);assert.equal(approved[0].actorId,'staff-maya');assert.equal(approved[0].credit,'review');assert.notEqual(approved[0].id,receivedSnapshot.id);
 const approvalSnapshot=structuredClone(approved[0]);store.close();store=new FileStore(path,clock,{seed:syntheticOperationsSeed});assert.equal(store.command(review).replayed,true);store.command({...review,key:'SYN-INTERACTION-APPROVE-CROSS-KEY'});assert.deepEqual(store.state.events.find(e=>e.id===receivedSnapshot.id),receivedSnapshot);assert.deepEqual(store.state.events.filter(e=>e.type==='document.reviewed'&&e.details.versionId===versionId),[approvalSnapshot]);assert.equal(store.view('client-avery').requirements.find(r=>r.id==='req-w9').status,'approved');
});
