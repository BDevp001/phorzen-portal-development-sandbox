import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execute, view, recover, resolveActionLink } from '../build/domain/service.js';
import { syntheticLifecycleSeed } from '../build/domain/lifecycle-seed.js';
const NOW='2026-10-28T14:20:00.000Z',A='app-avery-united',B='app-jordan-aetna';
const C='client-avery',S='staff-maya',OTHER='staff-noah',SUP='supervisor-jules',ADMIN='admin-robin';
function harness(){let state=syntheticLifecycleSeed(),n=0;const rt={now:()=>NOW,digest:v=>createHash('sha256').update(v).digest('hex')};return {get state(){return state;},run(c){const out=execute(state,{key:`operations-test-${++n}`,...c},rt);state=out.state;return out;}};}
const denied=(fn,wanted='FORBIDDEN')=>assert.throws(fn,e=>e?.code===wanted);
function uploaded(h,req='req-w9',extra={}){return h.run({actorId:C,type:'upload',requirementId:req,source:'portal',fileName:'synthetic-operations.txt',receivedAt:NOW,syntheticContent:`SYNTHETIC operations ${req}`,...extra}).result;}
function reviewed(h,req='req-w9',extra={}){const upload=uploaded(h,req);h.run({actorId:S,type:'review',requirementId:req,versionId:upload.versionId,decision:'approved',...extra});return upload;}
function sent(h){reviewed(h);h.run({actorId:S,type:'payer.submit',applicationId:A,occurredAt:NOW,method:'portal',reference:'SYN-OPERATIONS-SEND'});return h;}
function thread(h,extra={}){return h.run({actorId:C,type:'support.open',applicationId:A,subject:'Synthetic document support',text:'Please help with this existing requirement.',...extra}).result;}
function linked(h,threadId,extra={}){return h.run({actorId:S,type:'support.link-action',threadId,targetType:'requirement',targetId:'req-w9',reason:'Existing requested action',...extra}).result;}
function resolve(h,actor,threadId,linkId){return resolveActionLink(h.state,actor,threadId,linkId);}
function leave(h,onLeave=true){return h.run({actorId:SUP,type:'practice.set-leave',practiceId:'p1',onLeave,reason:'Synthetic recorded owner leave'});}
function cover(h,taskId,extra={}){return h.run({actorId:SUP,type:'coverage.assign',practiceId:'p1',taskId,coverageActorId:OTHER,urgent:true,reason:'Synthetic urgent exact-task coverage',...extra});}
function contactCommand(taskId,extra={}){return {actorId:OTHER,type:'payer.followup.record',applicationId:A,taskId,key:'covered-payer-followup-operation',occurredAt:NOW,channel:'phone',reference:'SYN-OPERATIONS-COVERED-CALL',externalEventId:'SYN-OPERATIONS-COVERED-EVENT',summary:'Payer confirmed current review.',sourceSummary:'PRIVATE COVERED SOURCE',nextAction:'PRIVATE NEXT STAFF WORK',nextFollowupAt:'2026-11-05T14:20:00Z',...extra};}
function assertMinimal(result,taskId){assert.equal(result.taskId,taskId);assert(!('readiness' in result));assert(!('nextFollowupAt' in result));assert(!JSON.stringify(result).includes('PRIVATE'));assert(!JSON.stringify(result).includes('Texas license'));assert(Object.keys(result).every(k=>['practiceId','taskId','versionId','state'].includes(k)));}

test('support requirement link opens the exact authorized action without changing review or readiness',()=>{
  const h=harness(),t=thread(h),versions=structuredClone(h.state.versions),tasks=structuredClone(h.state.tasks),lifecycle=structuredClone(h.state.applications);
  const link=linked(h,t.threadId);const resolved=resolve(h,C,t.threadId,link.linkId);
  assert.equal(resolved.practiceId,'p1');assert.equal(resolved.state,'open');assert.equal(resolved.route.screen,'documents');assert.equal(resolved.route.requirementId,'req-w9');assert.equal(resolved.route.action,'upload');
  assert.deepEqual(h.state.versions,versions);assert.deepEqual(h.state.tasks,tasks);assert.deepEqual(h.state.applications,lifecycle);
  assert.equal(h.state.threads[0].status,'waiting-on-team');
});

test('action resolution is read-only and returns only typed stable internal route values',()=>{
  const h=harness(),t=thread(h),link=linked(h,t.threadId),before=structuredClone(h.state);const result=resolve(h,C,t.threadId,link.linkId);
  assert.deepEqual(h.state,before);assert.equal(typeof result.route,'object');assert(!('url' in result));assert(!('href' in result.route));assert(!JSON.stringify(result).includes('://'));assert(!JSON.stringify(result).includes('?'));assert(!JSON.stringify(result).includes('token'));
});

test('identical support action link deduplicates while changed reason is not an implicit correction',()=>{
  const h=harness(),t=thread(h),first=linked(h,t.threadId),events=h.state.events.length;
  const again=linked(h,t.threadId);assert.equal(again.linkId,first.linkId);assert.equal(h.state.events.length,events);
  const before=structuredClone(h.state);denied(()=>linked(h,t.threadId,{reason:'Changed historical explanation'}),'SOURCE_EVENT_CONFLICT');assert.deepEqual(h.state,before);
});

test('client can link an own-context requirement but cannot create an internal staff-task link',()=>{
  const h=harness(),t=thread(h);const link=linked(h,t.threadId,{actorId:C});assert.equal(resolve(h,C,t.threadId,link.linkId).route.requirementId,'req-w9');
  denied(()=>linked(h,t.threadId,{actorId:C,targetType:'task',targetId:'task-w9'}));
});

test('action links cannot cross practice or application even for a broadly privileged actor',()=>{
  const h=harness(),t=thread(h),before=structuredClone(h.state);
  denied(()=>linked(h,t.threadId,{targetId:'req-cedar'}));
  denied(()=>linked(h,t.threadId,{actorId:ADMIN,targetId:'req-cedar'}));
  denied(()=>linked(h,t.threadId,{targetId:'req-jordan'}),'CONTEXT_MISMATCH');
  assert.deepEqual(h.state,before);
});

test('unassigned staff cannot link or resolve a thread; old owner link resolution revokes after transfer',()=>{
  const h=harness(),t=thread(h),link=linked(h,t.threadId);
  denied(()=>linked(h,t.threadId,{actorId:OTHER}));denied(()=>resolve(h,OTHER,t.threadId,link.linkId));
  h.run({actorId:SUP,type:'practice.reassign',practiceId:'p1',newOwnerId:OTHER,reason:'Explicit whole-practice transfer'});
  denied(()=>resolve(h,S,t.threadId,link.linkId));assert.equal(resolve(h,OTHER,t.threadId,link.linkId).practiceId,'p1');
});

test('completed requirement link remains a safe view and cannot repeat upload/review or support completion',()=>{
  const h=harness(),t=thread(h),link=linked(h,t.threadId);reviewed(h);const before=structuredClone(h.state);const result=resolve(h,C,t.threadId,link.linkId);
  assert.equal(result.state,'complete');assert.equal(result.route.action,'view');assert.deepEqual(h.state,before);assert.equal(h.state.threads[0].status,'waiting-on-team');
});

test('internal payer-task links stay invisible and unusable to clients',()=>{
  const h=sent(harness()),t=thread(h),task=h.state.tasks.find(t=>t.applicationId===A&&t.kind==='followup'&&t.status==='open');task.title='PRIVATE INTERNAL FOLLOWUP TASK';task.dueAt='2026-11-09T14:20:00Z';
  const link=linked(h,t.threadId,{targetType:'task',targetId:task.id});denied(()=>resolve(h,C,t.threadId,link.linkId));
  const client=JSON.stringify(view(h.state,C));assert(!client.includes('PRIVATE INTERNAL FOLLOWUP TASK'));assert(!client.includes('2026-11-09'));assert(!client.includes(link.linkId));
  assert.equal(resolve(h,S,t.threadId,link.linkId).route.screen,'staff-task');
});

test('urgent payer coverage still requires supervisor, recorded leave and exact urgent task',()=>{
  const h=sent(harness()),task=h.state.tasks.find(t=>t.applicationId===A&&t.kind==='followup'&&t.status==='open');
  denied(()=>cover(h,task.id));leave(h);denied(()=>cover(h,task.id,{actorId:ADMIN}));denied(()=>cover(h,task.id,{urgent:false}));
  cover(h,task.id);denied(()=>h.run(contactCommand(task.id,{applicationId:B})));
  denied(()=>h.run({actorId:OTHER,type:'payer.status',applicationId:A,taskId:task.id,status:'In Review',reference:'SYN-NO-BROAD-GRANT',sourceSummary:'Cannot expand coverage',occurredAt:NOW}));
});

test('covered payer followup completes exact occurrence, credits actual actor and keeps next work with owner',()=>{
  const h=sent(harness()),task=h.state.tasks.find(t=>t.applicationId===A&&t.kind==='followup'&&t.status==='open');task.dueAt='2026-11-02T14:20:00Z';leave(h);cover(h,task.id);
  const command=contactCommand(task.id),saved=h.run(command);assertMinimal(saved.result,task.id);
  const done=h.state.tasks.find(t=>t.id===task.id);assert.equal(done.status,'complete');assert.equal(done.completedBy,OTHER);assert.equal(done.dueAt,'2026-11-02T14:20:00Z');
  const next=h.state.tasks.find(t=>t.applicationId===A&&t.kind==='followup'&&t.status==='open');assert(next);assert.equal(next.ownerId,S);assert.equal(next.dueAt,'2026-11-05T14:20:00.000Z');
  assert.equal(h.state.payer.followups[0].actorId,OTHER);assert.equal(h.state.events.filter(e=>e.credit==='followup').length,1);assert.equal(h.state.practices.find(p=>p.id==='p1').ownerId,S);
  const recovered=recover(h.state,OTHER,command.key);assert.equal(recovered.state,'confirmed');assertMinimal(recovered.result,task.id);assert.equal(h.run(command).replayed,true);
  denied(()=>h.run(contactCommand(next.id,{key:'covered-future-work-not-granted',reference:'SYN-FUTURE-CALL',externalEventId:'SYN-FUTURE-EVENT'})));
});

test('leave ending or practice transfer revokes covered payer completion recovery without losing record',()=>{
  for(const change of ['leave-end','practice-transfer']){
    const h=sent(harness()),task=h.state.tasks.find(t=>t.applicationId===A&&t.kind==='followup'&&t.status==='open');leave(h);cover(h,task.id);const command=contactCommand(task.id);h.run(command);
    if(change==='leave-end')leave(h,false);else h.run({actorId:ADMIN,type:'practice.reassign',practiceId:'p1',newOwnerId:S,reason:'Explicit assignment refresh revokes coverage'});
    denied(()=>recover(h.state,OTHER,command.key));denied(()=>h.run(command));assert.equal(h.state.payer.followups[0].actorId,OTHER);assert.equal(h.state.tasks.find(t=>t.id===task.id).completedBy,OTHER);
  }
});

test('covering support alone does not grant its linked payer followup task',()=>{
  const h=sent(harness()),t=thread(h),payerTask=h.state.tasks.find(t=>t.applicationId===A&&t.kind==='followup'&&t.status==='open');const link=linked(h,t.threadId,{targetType:'task',targetId:payerTask.id});leave(h);cover(h,t.taskId);
  denied(()=>resolve(h,OTHER,t.threadId,link.linkId));denied(()=>h.run(contactCommand(payerTask.id)));
});

test('covered reviewed supplemental response uses its distinct send task and earns no extra submission credit',()=>{
  const h=sent(harness());const request=h.run({actorId:S,type:'payer.document-request',applicationId:A,requestId:'SYN-OPS-SUPPLEMENT',title:'Requested supplemental page',reason:'Actual payer response needed',stage:'supplemental-response',dueAt:'2026-11-04T14:20:00Z'}).result;
  const receipt=uploaded(h,request.requirementId);h.run({actorId:S,type:'review',requirementId:request.requirementId,versionId:receipt.versionId,decision:'approved'});
  const blocker=h.state.payer.blockers.find(b=>b.id===request.blockerId),sendTask=h.state.tasks.find(t=>t.id===blocker.sendTaskId);assert(sendTask,'Supplemental response needs distinct actual-send work');assert.equal(sendTask.kind,'supplemental');assert.equal(sendTask.status,'open');assert.notEqual(sendTask.id,h.state.requirements.find(r=>r.id===request.requirementId).taskId);
  leave(h);cover(h,sendTask.id);const command={actorId:OTHER,type:'payer.supplemental-send',applicationId:A,taskId:sendTask.id,blockerId:blocker.id,key:'covered-supplemental-operation',occurredAt:NOW,method:'portal',reference:'SYN-OPS-COVERED-SUPPLEMENT'};
  const saved=h.run(command);assertMinimal(saved.result,sendTask.id);assert.equal(h.state.tasks.find(t=>t.id===sendTask.id).completedBy,OTHER);assert.equal(h.state.payer.supplementalSends.length,1);assert.equal(h.state.payer.supplementalSends[0].actorId,OTHER);
  assert.equal(h.state.events.filter(e=>e.credit==='submission').length,1);assert.equal(h.state.payer.submissions.length,1);assert.equal(h.state.applications.find(a=>a.id===A).submittedAt,NOW);assert.equal(h.state.payer.blockers.find(b=>b.id===blocker.id).dueAt,'2026-11-04T14:20:00.000Z');
  assert.equal(recover(h.state,OTHER,command.key).state,'confirmed');assert.equal(h.run(command).replayed,true);assert.equal(h.state.payer.supplementalSends.length,1);
});

function renewal(h,extra={}){return h.run({actorId:S,type:'renewal.record',applicationId:A,episodeKey:'SYN-OPERATIONS-RENEWAL',reference:'SYN-RENEWAL-SOURCE',sourceAt:'2026-10-01T14:20:00Z',cycleMonths:12,dueAt:'2027-10-01T14:20:00Z',...extra}).result;}
function maintenance(h,enabled=true,extra={}){return h.run({actorId:ADMIN,type:'maintenance.set',practiceId:'p1',enabled,reason:'Explicit synthetic per-practice maintenance choice',...extra});}

test('whole-practice reassignment transfers open followup/review/support/supplement/renewal with no historic actor or deadline rewrite',()=>{
  const h=sent(harness());
  h.run(contactCommand(undefined,{actorId:S,key:'owner-followup-before-transfer'}));
  const pending=uploaded(h,'req-jordan'),t=thread(h);
  const request=h.run({actorId:S,type:'payer.document-request',applicationId:A,requestId:'SYN-TRANSFER-SUPPLEMENT',title:'Transfer response page',reason:'Actual response pending',stage:'supplemental-response',dueAt:'2026-11-04T14:20:00Z'}).result;reviewed(h,request.requirementId);
  const episode=renewal(h);maintenance(h);h.run({actorId:S,type:'renewal.start',episodeId:episode.episodeId});
  for(const task of h.state.tasks.filter(t=>t.practiceId==='p1'&&t.status==='open'))task.dueAt??='2026-11-07T14:20:00.000Z';
  const open=structuredClone(h.state.tasks.filter(t=>t.practiceId==='p1'&&t.status==='open')),completed=structuredClone(h.state.tasks.filter(t=>t.practiceId==='p1'&&t.status==='complete')),history=structuredClone(h.state.events),submission=structuredClone(h.state.payer.submissions);
  for(const kind of ['followup','review','support','supplemental','renewal'])assert(open.some(t=>t.kind===kind),`Fixture must exercise open ${kind}`);
  h.run({actorId:SUP,type:'practice.reassign',practiceId:'p1',newOwnerId:OTHER,reason:'Whole practice moves with all unfinished responsibilities'});
  for(const old of open){const transferred=h.state.tasks.find(t=>t.id===old.id);assert.equal(transferred.ownerId,OTHER);assert.equal(transferred.dueAt,old.dueAt);assert.equal(transferred.status,'open');}
  assert.deepEqual(h.state.tasks.filter(t=>t.practiceId==='p1'&&t.status==='complete'),completed);assert.deepEqual(h.state.events.slice(0,history.length),history);assert.deepEqual(h.state.payer.submissions,submission);
  denied(()=>view(h.state,S,'p1'));assert.equal(view(h.state,OTHER,'p1').practice.ownerId,OTHER);
  h.run({actorId:OTHER,type:'review',requirementId:'req-jordan',versionId:pending.versionId,decision:'approved'});assert.equal(h.state.versions.find(v=>v.id===pending.versionId).reviewerId,OTHER);assert.equal(h.state.threads.find(thread=>thread.id===t.threadId).status,'waiting-on-team');
});

test('renewal evidence tracking stays separate from original enrollment and staff work requires explicit admin opt-in',()=>{
  const h=sent(harness()),original=structuredClone(h.state.payer.submissions),originalApp=structuredClone(h.state.applications.find(a=>a.id===A)),episode=renewal(h);
  denied(()=>h.run({actorId:S,type:'renewal.start',episodeId:episode.episodeId}),'MAINTENANCE_DISABLED');
  denied(()=>maintenance(h,true,{actorId:SUP}));maintenance(h);const started=h.run({actorId:S,type:'renewal.start',episodeId:episode.episodeId}).result;
  const repeat=h.run({actorId:S,type:'renewal.start',episodeId:episode.episodeId}).result;assert.equal(repeat.taskId,started.taskId);assert.equal(h.state.tasks.filter(t=>t.episodeId===episode.episodeId&&t.status==='open').length,1);
  h.run({actorId:S,type:'renewal.record-work',episodeId:episode.episodeId,taskId:started.taskId,occurredAt:NOW,reference:'SYN-ACTUAL-RENEWAL-WORK',summary:'Actual synthetic renewal work recorded.'});
  assert.deepEqual(h.state.payer.submissions,original);assert.deepEqual(h.state.applications.find(a=>a.id===A),originalApp);assert.equal(h.state.operations.renewals[0].workLog[0].actorId,S);assert.equal(h.state.events.filter(e=>e.credit==='submission').length,1);
  const client=JSON.stringify(view(h.state,C));assert(!client.includes('SYN-RENEWAL-SOURCE'));assert(!client.includes('2027-10-01'));assert(!client.includes('Actual synthetic renewal work recorded.'));
});

test('unknown renewal date remains unknown without an invented annual cycle or staff task',()=>{
  const h=harness();const recorded=renewal(h,{sourceAt:undefined,cycleMonths:undefined,dueAt:undefined,remindAdminAt:undefined});
  const episode=h.state.operations.renewals.find(e=>e.id===recorded.episodeId);assert.equal(episode.dateBasis,'unknown');assert.equal(episode.dueAt,undefined);assert.equal(episode.cycleMonths,undefined);assert.equal(episode.taskId,undefined);assert.equal(h.state.tasks.filter(t=>t.kind==='renewal').length,0);
});

test('responsibility metrics retain original actual actor credit and incoming owner earns only new completions',()=>{
  const h=sent(harness());h.run(contactCommand(undefined,{actorId:S,key:'owner-credited-call'}));const pending=uploaded(h,'req-jordan');
  const originalEvents=structuredClone(h.state.events),oldCredits=structuredClone(view(h.state,S).operations.responsibilities.actualCreditsByActor[S]);
  h.run({actorId:SUP,type:'practice.reassign',practiceId:'p1',newOwnerId:OTHER,reason:'Explicit reassignment without inherited credit'});
  const incoming=view(h.state,OTHER,'p1').operations.responsibilities;
  assert.deepEqual(incoming.actualCreditsByActor[S],oldCredits);assert.deepEqual(incoming.actualCreditsByActor[OTHER],{review:0,followup:0,submission:0,renewalActions:0});assert.deepEqual(incoming.myCompletedTaskIds,[]);
  h.run({actorId:OTHER,type:'review',requirementId:'req-jordan',versionId:pending.versionId,decision:'approved'});
  maintenance(h);const ep=renewal(h,{actorId:OTHER});const started=h.run({actorId:OTHER,type:'renewal.start',episodeId:ep.episodeId}).result;
  h.run({actorId:OTHER,type:'renewal.record-work',episodeId:ep.episodeId,taskId:started.taskId,occurredAt:NOW,reference:'SYN-NEW-OWNER-RENEWAL',summary:'Actual new-owner renewal work.'});
  const after=view(h.state,OTHER,'p1').operations.responsibilities;assert.deepEqual(after.actualCreditsByActor[S],oldCredits);assert.deepEqual(after.actualCreditsByActor[OTHER],{review:1,followup:0,submission:0,renewalActions:1});
  assert.equal(after.myCompletedTaskIds.length,2);assert.deepEqual(h.state.events.slice(0,originalEvents.length),originalEvents);assert.equal(h.state.payer.followups[0].actorId,S);
});

test('unresolved operations policies remain explicit gates and deferred distribution stays off',()=>{
  const h=harness(),ops=view(h.state,S).operations;assert.equal(ops.futureTaskDistribution,false);assert.equal(h.state.settings.taskDistribution,false);
  for(const code of ['N02','O03','Q06','R06','T07'])assert(ops.policyGates.some(g=>g.code===code&&g.state==='unimplemented'));
  const before=structuredClone(h.state);
  for(const type of ['activity.correct','credential.reveal','task.distribute','scope.autofix'])denied(()=>h.run({actorId:ADMIN,type,practiceId:'p1'}),'COMMAND_DISABLED');
  assert.deepEqual(h.state,before);
});
