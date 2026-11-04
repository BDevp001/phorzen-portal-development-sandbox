import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCommand} from '../public-journeys/commands.mjs';
const context={actorId:'staff-maya',key:'journeys-bound-command-key'},at='2026-10-28T12:40:00Z';
test('transport binds actor, version and requirement from the action envelope rather than editable form fields',()=>{
 const action={kind:'document.approve',targetId:'version-verified-target',requirementId:'req-w9',taskId:'task-w9'};
 const command=buildCommand(action,{actorId:'admin-robin',key:'malicious-different-key',versionId:'version-outside-scope',requirementId:'req-cedar',decision:'returned',reason:'SYNTHETIC explicit review reason'},context);
 assert.deepEqual(command,{...context,taskId:'task-w9',type:'review',requirementId:'req-w9',versionId:'version-verified-target',decision:'approved',reason:'SYNTHETIC explicit review reason'});
});
test('a retried synthetic upload maps byte-equivalently with the original operation identity',()=>{
 const action={kind:'document.upload',targetId:'req-w9',taskId:'task-w9'},values={receivedAt:at,sampleText:'SYNTHETIC retained sample',fixtureId:'SYN-RETAINED-IDENTITY'};
 const command=buildCommand(action,values,context);assert.deepEqual(buildCommand(action,values,context),command);assert.equal(command.requirementId,'req-w9');assert.equal(command.source,'portal');assert.match(command.syntheticContent,/^SYNTHETIC/);assert.equal(command.fileName,'synthetic-journey-sample.txt');
 const external=buildCommand({...action,kind:'document.external-upload'},values,context);assert.equal(external.source,'email');assert.equal(external.syntheticContent,command.syntheticContent);
});
test('effect retry maps only the original effect job and cannot replay editable business payloads',()=>{
 const command=buildCommand({kind:'effect.retry',targetId:'job-original'},{jobId:'job-other',type:'payer.submit',applicationId:'app-cedar',simulateFailure:true},context);
 assert.deepEqual(command,{...context,type:'effect.run',jobId:'job-original',simulateFailure:false});
});
test('unmapped capabilities and locale-dependent dates cannot produce transport commands',()=>{
 for(const kind of ['credential.reveal','activity.correct','task.distribute','scope.autofix','billing.charge'])assert.throws(()=>buildCommand({kind,targetId:'p1'},{},context),/no enabled local transport mapping/);
 assert.throws(()=>buildCommand({kind:'document.upload',targetId:'req-w9'},{receivedAt:'10/28/2026 12:40'},context),/explicit UTC/);
});
