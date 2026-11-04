import {rememberSupportDraft,supportSubmission,reconcileConfirmedSupportDraft} from './support-draft.mjs';
import {progressSheet,updateSheet,requestsPage,historyPage,updatesSheet,supportPage,documentStatusSheet,documentStatus} from './client-surfaces.mjs';
import {createClientPillMenu} from './client-menu.mjs';
import {createSessionScope} from './session-scope.mjs';
import {createClientCache} from './client-cache.mjs';
import {clientUploadDialog,clientCommandPresentation,includedDocument,prepareClientUpload,clientActionProblem} from './client-dialogs.mjs';
import {internalRoute,internalHash,internalScreen} from './internal-model.mjs';
import {renderInternalWorkspace,internalReviewContext,internalUnavailable,internalReceiptRecovery} from './internal-workspace.mjs';
import {createInternalRecovery} from './internal-recovery.mjs';
import {escapeHtml as esc,portalModel,route,screenFor,requestedDocumentAction,documentRequestState,milestoneApplications,milestoneLabels,authorizedRoute,routeHash} from './portal-model.mjs';
import {bindUploadIntent} from './upload-intent.mjs';
import {buildCommand,fieldsFor} from './command-contract.mjs';
import {commandAcknowledged,classifyRecovery} from './acknowledgements.mjs';
import {createDocumentFeedbackObserver} from './feedback.mjs';
const app=document.querySelector('#app'),dialog=document.querySelector('#action-dialog'),toast=document.querySelector('#toast');
const state={session:null,workspace:null,model:null,health:null,pending:null,busy:false,generation:0,sessionEpoch:0,feedback:null,menu:false,error:'',refreshError:'',loading:false,presentationOwner:null,pendingRead:null,signingIn:null,supportDraft:null};
const clientCache=createClientCache();
const sessionChannel=typeof BroadcastChannel==='function'?new BroadcastChannel('phorzen-session-invalidation'):null;
const sessionScope=createSessionScope({storage:{getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value)},channel:sessionChannel,nonce:()=>crypto.randomUUID(),onInvalidate:invalidateSharedSession});
if(sessionChannel)sessionChannel.onmessage=sessionScope.receive;
window.addEventListener('storage',sessionScope.storageChanged);
let bootstrapRead=null,expiryTimer=null,readEpoch=0;
const paths={home:'M3 10 12 3l9 7v10h-6v-7H9v7H3Z',users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',docs:'M14 2H5v20h14V7ZM14 2v6h5M8 12h8M8 16h6',menu:'M4 6h16M4 12h16M4 18h16',check:'m5 12 4 4L19 6',arrow:'M5 12h14m-6-6 6 6-6 6',close:'m6 6 12 12M6 18 18 6',help:'M12 17h.01M9 8a3 3 0 0 1 6 1c0 2-3 2-3 4',history:'M3 4v6h6M3 10a9 9 0 1 1 1 8M12 7v5l3 2'};
const icon=(name)=>`<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]??paths.docs}"/></svg>`;
const button=(label,action,id='',cls='c6-primary')=>`<button type="button" class="${cls}" data-action="${action}" data-id="${esc(id)}">${label}</button>`;
const link=(label,page,id='',cls='c6-text-link',filter)=>`<a class="${cls}" href="${routeHash({page,id,filter})}">${label}</a>`;
const clientUi={button,link,icon,date,stats};
const clientMenu=createClientPillMenu({icon,esc,isCurrent:presentationCurrent,practiceName:()=>state.model?.practice.name??'Your practice',page:()=>route(location.hash).page,navigate:page=>navigateClient(routeHash({page})),syncDock:syncClientDock});
function syncClientDock(nav){if(!nav?.isConnected)return;const page=route(location.hash).page,routeIndex=['home','providers','documents'].indexOf(page==='provider'||page==='application'||page==='applications'?'providers':page),index=nav.dataset.menuOpen==='true'?3:Math.max(0,routeIndex<0?3:routeIndex);nav.querySelectorAll('.nav-link').forEach((link,i)=>link.classList.toggle('selected',i===index));const indicator=nav.querySelector('.dock-selection'),width=(nav.clientWidth-23)/4;if(indicator){indicator.style.width=width+'px';indicator.style.transform=`translateX(${index*(width+3)}px)`;}nav.classList.add('dock-mounted');}
function navigateClient(hash){if(!presentationCurrent()){invalidateSharedSession();return;}history.pushState({portal:1},'',hash);dialog.close();window.scrollTo({top:0,behavior:'instant'});load({navigation:true});}

const pendingKey=(actorId=state.session?.actor.id)=>`phorzen-synthetic-pending:${actorId??''}`;
function pendingSave(actorId=state.session?.actor.id,pending=state.pending,expectedKey=pending?.command.key){try{
 if(!actorId||pending&&pending.command.actorId!==actorId)return false;
 const storageKey=pendingKey(actorId),prior=JSON.parse(sessionStorage.getItem(storageKey)??'null');
 if(prior&&prior.command?.key!==expectedKey)return false;
 if(pending)sessionStorage.setItem(storageKey,JSON.stringify(pending));else sessionStorage.removeItem(storageKey);return true;
 }catch{return false;}}
function notice(text){toast.textContent=text;toast.classList.add('show');setTimeout(()=>toast.classList.remove('show'),4800);}
const dateFormats=new Map();
function date(value){if(!value)return 'Not recorded';const zone=state.session?.actor.role==='client'?state.model?.practice.timeZone:'Asia/Karachi';try{const key=zone??'UTC';if(!dateFormats.has(key))dateFormats.set(key,new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:key}));return dateFormats.get(key).format(new Date(value));}catch{return 'Date unavailable';}}
async function api(path,{method='GET',data}={}){
 method=method.toUpperCase();
 const authPath=path.split(/[?#]/,1)[0],authMutation=method==='POST'&&['/api/auth/sign-in','/api/auth/sign-out'].includes(authPath);
 if(authMutation)state.supportDraft=null;
 const requestOwner={session:state.session,epoch:state.sessionEpoch,generation:state.generation,scope:authMutation?sessionScope.replace():sessionScope.capture()};
 const assertScope=()=>{
  // Auth responses can already have changed the shared HttpOnly cookie. They must
  // settle below even when their original private UI owner is no longer current.
  if(authMutation)return;
  if(state.sessionEpoch!==requestOwner.epoch||!sessionScope.isCurrent(requestOwner.scope)){
   if(state.session===requestOwner.session&&state.sessionEpoch===requestOwner.epoch)invalidateSharedSession();
   throw Object.assign(Error('Your session changed in another tab. Please sign in again.'),{status:401,code:'SESSION_CONTEXT_CHANGED'});
  }
 };
 let settlement;
 const settleAuth=()=>{
  if(!authMutation||settlement)return;
  const eligible=state.sessionEpoch===requestOwner.epoch&&state.generation===requestOwner.generation&&sessionScope.isCurrent(requestOwner.scope);
  const scope=sessionScope.replace();settlement={eligible,scope};
  if(authPath==='/api/auth/sign-out'||!eligible){if(authPath==='/api/auth/sign-out')state.pending=null;invalidateSharedSession();}
 };
 const perform=async()=>{
  let response,body;
  try{response=await fetch(path,{method,credentials:'same-origin',cache:'no-store',...(data!==undefined?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});}catch(error){settleAuth();assertScope();throw error;}
  // The browser applies Set-Cookie at headers, before JSON can finish or fail.
  settleAuth();assertScope();
  try{body=await response.json();}catch{assertScope();throw Object.assign(Error('The response could not be confirmed.'),{code:'UNCONFIRMED_RESPONSE'});}
  assertScope();
  if(!response.ok||!body||typeof body!=='object'||body.ok===false){const error=Object.assign(Error(body?.code==='TENANT_SCOPE_DENIED'?'This practice is no longer available to this account.':response.status===401?'Please sign in again.':requestOwner.session?.actor.role==='client'&&(path.startsWith('/api/storage/')||path==='/api/command')?clientActionProblem(body?.code):body?.code??'The action could not be confirmed.'),{code:body?.code,status:response.status});if(!authMutation&&response.status===401&&requestOwner.session?.actor.role==='client'&&state.session===requestOwner.session&&state.sessionEpoch===requestOwner.epoch){sessionScope.replace();expireClient(error.message);}throw error;}
  return body;
 };
 if(!authMutation)return perform();
 let body,error;try{body=await perform();}catch(failure){error=failure;}finally{settleAuth();}
 // Body completion is ordinary UI data ownership, not another cookie mutation.
 // Never re-announce an old body after a later legitimate sign-in has completed.
 const current=settlement.eligible&&state.sessionEpoch===requestOwner.epoch&&state.generation===requestOwner.generation&&sessionScope.isCurrent(settlement.scope);
 return {authMutation:true,body,error,current,scope:settlement.scope};
}
async function health(){try{const r=await fetch('/api/health',{credentials:'same-origin',cache:'no-store'});state.health=await r.json();}catch{state.health={ready:false,dependencies:{portal:'unavailable'}};}finally{const form=document.querySelector('#sign-in');if(form){form.querySelector('button[type=submit]').disabled=!state.health?.ready||state.signingIn;const panel=document.querySelector('.integration-health');if(panel)panel.innerHTML=loginHealth();}}}
function invalidateSharedSession(){
 state.supportDraft=null;state.sessionEpoch++;state.generation++;state.pendingRead=null;state.signingIn=null;
 // Preserve an existing private-entry form. A cold connection screen must instead
 // become a usable sign-in screen, never remain on a cancelled initialization.
 const form=document.querySelector('#sign-in');if(!state.session&&form){clearClient();form.querySelector('button[type=submit]').disabled=!state.health?.ready;return;}
 expireClient('Your session changed in another tab. Please sign in again.');
}
function expireClient(message='Please sign in again.'){state.generation++;dialog.close();login(message);}
function clearClient(){clientMenu.dispose();readEpoch++;state.presentationOwner=null;state.refreshError='';clientCache.clear();clearTimeout(expiryTimer);expiryTimer=null;bootstrapRead=null;}
function loginHealth(){return `${state.health?.providerMode==='offline-fixture'?'Synthetic local integration · No live services':state.health?.ready?'Staging services configured · Synthetic data only':'Staging setup is incomplete'}<ul>${Object.entries(state.health?.dependencies??{}).map(([k,v])=>`<li>${esc(k)}: ${esc(v)}</li>`).join('')}</ul>${state.health?.ready?'':'Sign-in stays unavailable until the required providers are configured.'}`;}
function login(message=''){
 state.supportDraft=null;clearClient();state.pendingRead=null;state.session=null;
 if(document.body?.dataset){document.body.dataset.interface='client';document.body.dataset.role='client';}
 state.workspace=null;state.model=null;state.feedback?.dispose();state.feedback=null;document.querySelector('body > .mobile-nav')?.remove();
 app.innerHTML=`<main id="main" tabindex="-1"><section class="integration-login"><p class="c6-overline">Phorzen sandbox</p><h1>Sign in to your portal</h1><p>Use an authorized staging account.</p>${message?`<p class="integration-error" role="alert">${esc(message)}</p>`:''}<form id="sign-in" class="portal-form"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" required><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required><button class="c6-primary" type="submit" ${state.health?.ready?'':'disabled'}>Sign in ${icon('arrow')}</button><p id="sign-in-error" role="alert"></p></form><div class="integration-health">${loginHealth()}</div></section></main>`;
}
function clientUnavailable(error){
 document.querySelector('body > .mobile-nav')?.remove();
 app.innerHTML=`<main id="main" tabindex="-1"><section class="integration-record portal-loading" role="alert"><p class="portal-demo-label">Synthetic sandbox</p><h1>${error.status===403?'Page unavailable':'Information temporarily unavailable'}</h1><p>${error.status===403?'This page is outside the access currently available to this account.':'We couldn’t retrieve the latest information. Please try again in a moment.'}</p>${button('Try again','reload')}${link('Return to overview','home')}</section>${recovery()}</main>`;
}
function gauge(checks){const ticks=Array.from({length:61},(_,i)=>{const a=Math.PI+Math.PI*i/60,outer=133,inner=i%5===0?111:118;const x=r=>(160+Math.cos(a)*r).toFixed(2),y=r=>(157+Math.sin(a)*r).toFixed(2);return `<line x1="${x(inner)}" y1="${y(inner)}" x2="${x(outer)}" y2="${y(outer)}"/>`;}).join('');return `<div class="r8-gauge r9-gauge" role="progressbar" aria-label="Verified document preparation" aria-valuemin="0" aria-valuemax="${checks.total}" aria-valuenow="${checks.approved}" aria-valuetext="${checks.approved} of ${checks.total} document checks verified; not payer approval"><svg viewBox="0 0 320 180" aria-hidden="true"><defs><mask id="r9-gauge-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="320" height="180"><path d="M37 157 A123 123 0 0 1 283 157" pathLength="100" stroke="white" stroke-width="40" fill="none" stroke-dasharray="${checks.percent} 100"/></mask></defs><g class="r9-gauge-ticks">${ticks}</g><g class="r9-gauge-active" mask="url(#r9-gauge-mask)">${ticks}</g></svg><div class="r8-gauge-value r9-gauge-value" aria-hidden="true"><strong>${checks.percent}<span>%</span></strong><span>document preparation</span></div></div>`;}
function stats(m,interactive=true){return `<div class="r12-milestone-rail" aria-label="Separate enrollment milestones">${[['sent','Sent'],['confirmed','Confirmed'],['effective','In network']].map(([key,label])=>{const body=`<span class="r12-milestone-icon">${icon(key==='effective'?'check':'docs')}</span><span class="r12-milestone-label">${label}</span><strong>${m.milestones[key]}</strong><progress value="${m.milestones[key]}" max="${Math.max(1,m.milestones.total)}" aria-label="${m.milestones[key]} of ${m.milestones.total} ${label}"></progress>`;return interactive?`<a class="r12-milestone" href="#/client/applications?milestone=${key}">${body}</a>`:`<div class="r12-milestone">${body}</div>`;}).join('')}</div>`;}
function providerScope(m,p){
 const ids=new Set(p.applications.map(a=>a.id)),requirements=m.requirements.filter(r=>r.applicationIds.some(id=>ids.has(id))),approved=requirements.filter(r=>r.status==='approved'&&r.approvedVersionId).length;
 const milestones={...Object.fromEntries(Object.keys(milestoneLabels).map(k=>[k,milestoneApplications(p.applications,k).length])),total:p.applications.length};
 const history=m.history.filter(e=>e.displayContext?.applicationIds?.some(id=>ids.has(id)));
 const records=history.map(e=>({at:e.at,recordedAt:e.recordedAt,summary:e.summary,reference:e.reference,payer:e.displayContext.payers.join(', ')}));
 records.push(...p.applications.filter(a=>!history.some(e=>e.displayContext.applicationIds.includes(a.id))).flatMap(a=>[...(a.lifecycle?.followups??[]).map(f=>({at:f.occurredAt,summary:f.summary,reference:f.reference,payer:a.payer})),...(a.lifecycle?.submission?[{at:a.lifecycle.submission.occurredAt,summary:'Application sent',payer:a.payer}]:[]),...(a.lifecycle?.outcomes??[]).map(o=>({at:o.occurredAt,summary:o.summary,reference:o.reference,payer:a.payer}))]));
 for(const r of requirements.filter(r=>!history.some(e=>e.displayContext.requirementId===r.id)))for(const v of r.versions)records.push({at:v.receivedAt,summary:`${r.title} · version ${v.number} received`});
 const seen=new Set();for(let i=records.length-1;i>=0;i--){const key=JSON.stringify(records[i]);if(seen.has(key))records.splice(i,1);else seen.add(key);}records.reverse();records.sort((a,b)=>(b.at??'').localeCompare(a.at??'')||(b.recordedAt??b.at??'').localeCompare(a.recordedAt??a.at??''));
 return {requirements,checks:{approved,total:requirements.length,percent:requirements.length?Math.round(100*approved/requirements.length):0},milestones,records,need:requirements.find(r=>documentRequestState(m,r).needsClient)};
}
function preparation(checks,compact=false){return `<div class="c6-checkbar r11-checkbar"><div><span>File preparation</span><strong>${checks.percent}%</strong></div><progress max="${Math.max(1,checks.total)}" value="${checks.approved}" aria-label="${checks.approved} of ${checks.total} document checks verified; not payer approval"></progress>${compact?'':`<details><summary>What this progress includes</summary><p>${checks.approved} of ${checks.total} exact document requirements verified. Receipt awaiting review is separate from approval. Payer outcomes remain separate.</p></details>`}</div>`;}
function cards(m){return `<section class="r8-provider-section r15-material-section"><div class="r15-material-backdrop r15-material-ribbon" aria-hidden="true"></div><div class="c6-section-heading"><h2>Your providers</h2><span>${m.providers.length} provider${m.providers.length===1?'':'s'}</span></div><div class="r8-carousel-track" role="region" aria-label="Provider progress" tabindex="0">${m.providers.map(p=>{const scope=providerScope(m,p),initials=p.name.split(/\s+/).map(x=>x[0]).slice(0,2).join(''),regions=[...new Set(p.applications.map(a=>a.state))].join(', ');return link(`<div class="r8-payer-top"><span class="portal-avatar" aria-hidden="true">${esc(initials)}</span><span><h3>${esc(p.name)}</h3><small>${esc(regions)} · ${p.applications.length} payer enrollments</small></span><span class="r12-card-chevron">${icon('arrow')}</span></div>${preparation(scope.checks,true)}${stats(scope,false)}<p class="r8-last-movement">${scope.need?esc(scope.need.title)+' needed':'Each payer’s outcome is tracked separately.'}</p><div class="portal-card-update"><span class="r13-section-label">Recorded update</span><p>${scope.records[0]?esc(scope.records[0].summary):'No completed payer update recorded yet.'}</p>${scope.records[0]?.at?`<time>${esc(date(scope.records[0].at))}</time>`:''}</div>`, 'provider',p.id,'r8-payer-card r12-standard-card r13-report-card r11-provider-card');}).join('')||'<p>No provider applications are available.</p>'}</div></section><section class="r8-payers r15-material-section"><div class="r15-material-backdrop r15-material-fins" aria-hidden="true"></div><div class="c6-section-heading"><h2>Payer enrollments</h2><span>${m.applications.length}</span></div>${applicationRows(m.applications)}</section>`;}
function home(m){const task=requestedDocumentAction(m),latest=m.latest;return `<div class="r11-hero-surface r12-infused portal-hero"><section class="r12-first-screen" aria-label="Practice enrollment progress"><div class="r12-main-reading"><div class="r12-dominant-gauge">${latest?button(`<span class="r15-update-check">${icon('check')}</span><span>${esc(latest.summary)}</span>`,'latest',latest.id,'r15-latest-line'):'<p class="r15-latest-line r15-no-update">No recorded update yet</p>'}<h1 class="sr-only">Your enrollment progress</h1>${gauge(m.checks)}<p class="r9-gauge-caption"><strong>${m.checks.approved} of ${m.checks.total}</strong> document checks verified</p></div><div class="r13-progress-tools">${button('About this progress '+icon('help'),'progress','','c6-text-link')}${button('Updates '+icon('history'),'updates','','c6-text-link')}</div></div><div class="r12-hero-stages"><p class="r12-scope-caption">${m.applications.length} payer enrollments · each outcome stays separate</p>${stats(m)}</div></section><section class="r12-instant-actions" aria-label="Current action"><div class="r11-current-task"><p class="c6-state-label">${task?'Your next step':'No action needed from you'}</p><h2>${task?esc(m.requirements.find(r=>r.id===task.requirementId)?.title??'Requested document'):'Your team is handling the next step'}</h2>${task?button('Review document request '+icon('arrow'),'action',task.id):link('View your applications '+icon('arrow'),'applications')}<p class="c6-footnote">${task?'Use the included demo copy for this request. Your team reviews it next.':m.requirements.some(r=>documentRequestState(m,r).pending)?'Your document is received and awaiting review.':'Recorded payer updates will appear here.'}</p></div></section></div>${cards(m)}`;}
function applicationRows(applications,filter){return `<div class="integration-list portal-payer-list">${applications.map(a=>link(`<div class="r8-payer-top"><span class="portal-payer-symbol" aria-hidden="true">${esc(a.payer.slice(0,1))}</span><span><h3>${esc(a.payer)}</h3><small>${esc(a.provider)} · ${esc(a.state)}</small></span><span class="r12-card-chevron">${icon('arrow')}</span></div><div class="portal-card-stage"><span class="r13-section-label">Current stage</span><strong>${esc(a.status)}</strong></div><div class="portal-checkpoints">${[['Sent',!!a.lifecycle?.submission],['Confirmed',['verified-future','active'].includes(a.lifecycle?.effective?.state)],['In network',a.lifecycle?.effective?.state==='active']].map(([label,done])=>`<span class="${done?'is-recorded':''}">${icon(done?'check':'docs')}${label}<small>${done?'Recorded':'Not recorded'}</small></span>`).join('')}</div>`,'application',a.id,'r13-report-card integration-record',filter)).join('')||'<p>No applications in this scope.</p>'}</div>`;}
function documents(m){return requestsPage(m,clientUi);}
function historyView(m){return historyPage(m,clientUi);}
function application(m,id,filter){
 const a=m.applications.find(a=>a.id===id);if(!a)return '<h1>Application unavailable</h1><p>This enrollment is outside the current authorized scope.</p>';
 const requirements=m.requirements.filter(r=>r.applicationIds.includes(a.id)),life=a.lifecycle??{},effective=life.effective??{};
 const approved=requirements.filter(r=>r.approvedVersionId).length,stages=[['Documents reviewed',`${approved} of ${requirements.length}`],['Application sent',life.submission?date(life.submission.occurredAt):'Not yet sent'],['Participation confirmed',['verified-future','active'].includes(effective.state)?'Confirmed':'Not confirmed'],['In network',effective.state==='active'?'Active':effective.state==='verified-future'?'Future effective date':'Not active']];
 return `<div class="portal-application-report"><header class="portal-detail-head">${link('← Applications','applications','','c6-text-link',filter)}<p class="portal-demo-label">Demo workspace · Fictional practice · No live payer connection</p><h1>${esc(a.payer)}</h1><p>${esc(a.provider)} · ${esc(a.state)}</p></header><div class="portal-detail-grid"><section class="integration-record"><h2>${esc(a.status)}</h2><p>${a.paused?'Future work is paused for this application.':a.readiness.ready?'Current prerequisite evidence is reviewed. Any open correction requests still need attention below. Payer outcomes remain separate.':'The next step is to complete these document checks.'}</p>${!a.paused&&!a.readiness.ready?`<ul>${a.readiness.blockers.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}<ul class="portal-stage-list">${stages.map(([label,value])=>`<li><span>${esc(label)}</span><strong>${esc(value)}</strong></li>`).join('')}</ul>${effective.effectiveAt?`<p>Effective date: ${esc(date(effective.effectiveAt))}</p>`:''}${effective.writtenProofPending?'<p>Written confirmation is still requested. A phone confirmation does not create a received document.</p>':''}${m.actions.filter(x=>x.applicationId===id).map(x=>button(esc(x.label),'action',x.id,'c6-text-link')).join(' ')}</section><section class="integration-record"><h2>Document checklist</h2>${requirements.map(r=>`<div class="portal-document-item"><h3>${esc(r.title)}</h3><p class="portal-record-meta">${esc(documentStatus(m,r))}${r.approvedVersionId&&documentRequestState(m,r).needsClient?' · Earlier approved evidence remains on file':''}</p>${r.versions.map(v=>`<div class="portal-document-version"><p class="portal-record-meta">Version ${v.number} · ${esc(date(v.receivedAt))}</p><div class="portal-document-actions">${button('View '+esc(v.fileName),'download',v.id,'c6-text-link')}</div></div>`).join('')}<div class="portal-document-actions portal-document-next-actions">${m.actions.filter(x=>x.requirementId===r.id&&x.kind.startsWith('document.')).map(x=>button(esc(x.label.replace(/synthetic /g,'')),'action',x.id,'c6-text-link')).join('')}</div></div>`).join('')||'<p>No document requests are recorded for this enrollment.</p>'}${link('All document requests','documents')}</section><section class="integration-record"><h2>Completed payer follow-ups</h2>${(life.followups??[]).map(f=>`<article><p class="portal-record-meta">${esc(date(f.occurredAt))} · ${esc(f.channel)}</p><h3>${esc(f.summary)}</h3>${f.reference?`<p class="portal-record-meta">Demo reference: ${esc(f.reference)}</p>`:''}</article>`).join('')||'<p>No completed follow-up is recorded yet. Your team will add the next verified update here.</p>'}</section><section class="integration-record"><h2>Decisions and outstanding requests</h2>${(life.outcomes??[]).map(o=>`<article><h3>${esc(o.status)}${o.isCurrent?' · Current':''}</h3><p>${esc(o.summary)}</p><p class="portal-record-meta">${esc(date(o.occurredAt))}${o.reference?' · '+esc(o.reference):''}</p></article>`).join('')||'<p>No final payer decision is recorded.</p>'}${(life.blockers??[]).map(b=>`<p><strong>${esc(b.title)}</strong> · ${esc(b.status)}${b.blocking?' · Blocks '+esc(b.stage):''}</p>`).join('')}${link('Ask your team a question','support')}</section></div></div>`;
}
function provider(m,id){const p=m.providers.find(p=>p.id===id);if(!p)return '<h1>Provider unavailable</h1><p>This provider is outside the current authorized scope.</p>';const scope=providerScope(m,p),needs=scope.requirements.filter(r=>documentRequestState(m,r).needsClient),pending=scope.requirements.filter(r=>documentRequestState(m,r).pending);return `<div class="portal-provider-report"><header class="portal-detail-head">${link('← Your providers','providers')}<p class="portal-demo-label">Demo workspace · Fictional provider · ${esc(m.practice.name)}</p><h1>${esc(p.name)}<br><strong>Enrollment report.</strong></h1><p>${[...new Set(p.applications.map(a=>a.state))].map(esc).join(', ')} · ${p.applications.length} payer enrollments</p></header><section class="portal-provider-summary" aria-label="Selected provider progress">${preparation(scope.checks)}${stats(scope,false)}</section><section class="portal-provider-current"><h2>${needs.length?'Needs your input':pending.length?'Awaiting document review':'Current status'}</h2>${needs.map(r=>`<article class="portal-current-record"><span>${p.applications.filter(a=>r.applicationIds.includes(a.id)).map(a=>esc(a.payer)).join(' · ')}</span><h3>${esc(r.title)} is needed.</h3><p>Requested for ${esc(p.name)}. Other enrollments continue.</p>${m.actions.filter(a=>a.kind==='document.upload'&&a.requirementId===r.id).map(a=>button('Review this document request '+icon('arrow'),'action',a.id)).join('')}</article>`).join('')}${!needs.length?`<p>${pending.length?'Your document is received and awaiting review. No re-upload is needed.':'No client document is currently requested. Each payer’s outcome appears below.'}</p>`:''}</section><section class="portal-provider-work"><h2>Recorded work</h2><div class="portal-timeline">${scope.records.map(e=>`<article><time>${esc(date(e.at))}${e.payer?' · '+esc(e.payer):''}</time><p>${esc(e.summary)}</p>${e.reference?`<div class="portal-reference"><span>Demo reference</span><strong>${esc(e.reference)}</strong></div>`:''}</article>`).join('')||'<p>No completed work is recorded yet.</p>'}</div></section><section class="r8-payers"><div class="c6-section-heading"><h2>Payer enrollments</h2><span>${p.applications.length} · ${esc(p.name)}</span></div>${applicationRows(p.applications)}</section></div>`;}
function support(m){const d=state.supportDraft;return supportPage(m,clientUi,d&&d.actorId===m.actor.id&&d.practiceId===m.practice.id&&d.epoch===state.sessionEpoch?d.values:{});}
function currentSupportOwner(){return {actorId:state.session?.actor.id,practiceId:state.model?.practice.id,epoch:state.sessionEpoch};}
function rememberInlineSupport(form,edited=false){if(!form?.classList.contains('portal-inline-support')||state.session?.actor.role!=='client'||!presentationCurrent())return;state.supportDraft=rememberSupportDraft(state.supportDraft,currentSupportOwner(),Object.fromEntries(new FormData(form)),crypto.randomUUID(),{edited});}
function bindInlineSupportSubmission(pending,form){if(!form.classList.contains('portal-inline-support')||state.session?.actor.role!=='client'||!presentationCurrent())return;const binding=supportSubmission(state.supportDraft,pending,currentSupportOwner());if(binding)pending.supportSubmission=binding;}
function reconcileInlineSupport(pending){if(state.session?.actor.role==='client'&&presentationCurrent())state.supportDraft=reconcileConfirmedSupportDraft(state.supportDraft,pending,currentSupportOwner());}
function tasks(m){return `<h1>Current work</h1><p>${esc(m.practice.name)}</p>${m.tasks.filter(t=>t.status==='open').map(t=>`<article class="integration-record"><h2>${esc(t.title)}</h2>${m.actions.filter(a=>a.taskId===t.id).map(a=>button(esc(a.label.replace(/synthetic /g,'')),'action',a.id,'c6-text-link')).join(' ')}</article>`).join('')||'<p>No open work in the current scope.</p>'}${m.actions.filter(a=>a.kind==='application.submit').map(a=>button('Record actual submission','action',a.id,'c6-text-link')).join(' ')}`;}
function recovery(){return state.pending?`<section class="integration-recovery" role="status"><strong>Save confirmation is pending</strong><p>${state.session?.actor.role==='client'?'Your original change is kept. Check whether it was saved before trying again.':'Your operation key is retained. Check the saved action before retrying.'}</p>${button('Check saved action','recover','','c6-text-link')}${state.pending.recoveryState==='unknown'?button('Retry unchanged action','retry','','c6-text-link')+(state.pending.kind==='upload'?button('Resume same file upload','resume-upload','','c6-text-link'):''):''}</section>`:'';}
function nav(page){const role=state.session.actor.role,items=role==='client'?[['home','Overview','home'],['providers','Providers','users'],['documents','Requests','docs'],['menu','Menu','menu']]:[['tasks','Work','home'],['documents','Documents','docs'],['applications','Applications','users'],['menu','Menu','menu']];let selected=items.findIndex(x=>x[0]===page);if(page==='provider')selected=role==='client'?1:2;if(page==='application')selected=role==='client'?1:2;if(selected<0)selected=3;return `<nav class="mobile-nav" aria-label="Portal navigation"><span class="dock-selection" aria-hidden="true"></span>${items.map(([id,label,glyph],i)=>id==='menu'&&role==='client'?`<button type="button" class="nav-link menu-action" data-action="quick-actions" aria-label="Open workspace menu"><span class="dock-icon">${icon(glyph)}</span><span>${label}</span></button>`:`<a class="nav-link ${selected===i?'selected':''}" href="#/client/${id}" ${selected===i?'aria-current="page"':''}><span class="dock-icon">${icon(glyph)}</span><span>${label}</span></a>`).join('')}</nav>`;}
function render(){const m=state.model;if(!m)return;if(!presentationCurrent()){invalidateSharedSession();return;}
 if(m.actor.role!=='client'){
  const r=internalRoute(location.hash,m.actor.role);document.body.dataset.interface='internal';document.body.dataset.role=m.actor.role;document.body.dataset.page=r.page;document.body.dataset.authRole=m.actor.role;
  document.querySelector('body > .mobile-nav')?.remove();dialog.classList?.add('internal-dialog');
  app.innerHTML=renderInternalWorkspace({workspace:state.workspace,route:r,pending:state.pending,error:state.error,recoveryHTML:recovery(),local:state.health?.providerMode==='offline-fixture'||state.workspace.environment.local});return;
 }
 document.body.dataset.interface='client';document.body.dataset.role='client';dialog.classList?.remove('internal-dialog');
 const r=route(location.hash);document.body.dataset.page=r.page==='home'?'home':r.page;document.body.dataset.authRole=m.actor.role;
 let content=r.page==='home'?(m.actor.role==='client'?home(m):tasks(m)):r.page==='documents'?documents(m):r.page==='activity'?historyView(m):r.page==='support'?support(m):r.page==='application'?application(m,r.id,r.filter):r.page==='provider'?provider(m,r.id):r.page==='providers'?`<h1 class="sr-only">Provider workspace</h1>${cards(m)}`:r.page==='applications'?`<h1>${r.filter?esc(milestoneLabels[r.filter])+' enrollments':'Applications'}</h1>${r.filter?`<p>${milestoneApplications(m.applications,r.filter).length} matching enrollment(s) · ${esc(milestoneLabels[r.filter])}</p>`:''}${applicationRows(milestoneApplications(m.applications,r.filter),r.filter)}`:r.page==='tasks'?tasks(m):r.page==='configuration'?`<h1>Practice responsibility</h1><p>Whole-practice reassignment preserves historical credit.</p>${button('Reassign the whole practice','reassign')}`:`<h1>Your workspace</h1><div class="integration-nav-menu">${link('Recorded updates','activity')}${link('Support','support')}${m.actor.role==='admin'?link('Practice responsibility','configuration'):''}</div>`;
 if(state.loading){const title=r.page==='provider'?m.providers.find(p=>p.id===r.id)?.name:r.page==='application'?m.applications.find(a=>a.id===r.id)?.payer:null;content=`<section class="portal-loading" role="status"><h1 tabindex="-1">${esc(title??'Your workspace')}</h1><p>Loading the latest authorized information…</p></section>`;}
 document.querySelector('body > .mobile-nav')?.remove();app.innerHTML=`<p class="integration-status"><span>${state.health?.providerMode==='offline-fixture'?'Synthetic local integration':'Staging · Synthetic data only'} · ${esc(m.actor.name)} · ${esc(m.actor.role)}</span>${button('Sign out','signout','','c6-text-link')}</p><div class="c6-shell"><main id="main" tabindex="-1" aria-busy="${state.loading}">${state.error?`<p class="integration-error" role="alert">${esc(state.error)}</p>`:''}${state.refreshError?`<p class="integration-error" data-refresh-error role="alert">${esc(state.refreshError)} ${button('Try again','reload','','c6-text-link')}</p>`:''}${recovery()}${content}<p class="integration-footer">No real documents, emails, notifications, payments or payer contacts.</p></main></div>${nav(r.page)}`;
 const n=app.querySelector('.mobile-nav');app.after(n);const entries=[...n.querySelectorAll('.nav-link')],i=Math.max(0,entries.findIndex(x=>x.classList.contains('selected'))),selection=n.querySelector('.dock-selection');requestAnimationFrame(()=>{const w=(n.clientWidth-23)/4;selection.style.width=w+'px';selection.style.transform=`translateX(${i*(w+3)}px)`;n.classList.add('dock-mounted');});clientMenu.mount();
}
function clientContext(){return {epoch:state.sessionEpoch,actorId:state.session?.actor.id,practiceId:state.session?.practiceId};}
function captureRead(){return Object.freeze({epoch:state.sessionEpoch,scope:sessionScope.capture()});}
function ownsRead(owner){return !!owner&&owner.epoch===state.sessionEpoch&&sessionScope.isCurrent(owner.scope);}
function claimPresentation(owner,session){
 if(!ownsRead(owner))throw Object.assign(Error('Your session changed. Please sign in again.'),{status:401,code:'SESSION_CONTEXT_CHANGED'});
 state.presentationOwner=Object.freeze({...owner,actorId:session.actor.id,role:session.actor.role,practiceId:session.practiceId});
}
function presentationCurrent(){const owner=state.presentationOwner,session=state.session;return !!session&&ownsRead(owner)&&owner.actorId===session.actor.id&&owner.role===session.actor.role&&owner.practiceId===session.practiceId;}
function installClient(bootstrap,startedAt){
 if(!presentationCurrent()){invalidateSharedSession();return false;}
 const until=clientCache.install(bootstrap,{epoch:state.sessionEpoch,startedAt});
 clearTimeout(expiryTimer);const epoch=state.sessionEpoch,actor=bootstrap.actor.id;
 expiryTimer=setTimeout(()=>{if(state.sessionEpoch===epoch&&state.session?.actor.id===actor){state.generation++;dialog.close();login('Your private session has expired. Please sign in again.');}},Math.max(0,until.expiresAt-Date.now()));return true;
}
function displayClient({navigation=false}={}){
 if(!presentationCurrent()){invalidateSharedSession();return null;}
 const r=authorizedRoute(location.hash,'client'),hash=routeHash(r);if(location.hash!==hash)history.replaceState({portal:1},'',hash);
 const cached=clientCache.get(screenFor(r.page,'client'),clientContext());if(!cached)return null;
 state.workspace=cached.workspace;state.model=portalModel(cached.workspace);state.loading=false;render();
 if(navigation)document.querySelector('#main')?.focus({preventScroll:true});return cached;
}
function observeClient(){
 const session=state.session;if(!session||session.actor.role!=='client')return;
 if(!state.feedback||state.feedback.actor!==session.actor.id){state.feedback?.dispose();const epoch=state.sessionEpoch,observer=createDocumentFeedbackObserver({actorId:session.actor.id,practiceId:session.practiceId,storage:localStorage,readPage:({after})=>api(`/api/document-interactions?${new URLSearchParams({practiceId:session.practiceId,...(after?{after}:{})})}`),handle:e=>{notice(e.type==='DocumentReceived'?'Document received · Awaiting review':'Document approved by the team');document.querySelector('.r12-first-screen')?.classList.add('r15-earned-update');},isCurrent:()=>state.sessionEpoch===epoch&&state.session?.actor.id===session.actor.id});observer.actor=session.actor.id;state.feedback=observer;}
 // This independent feedback feed never delays screen navigation.
 state.feedback.synchronize().catch(()=>{});
}
async function refreshClient(){
 if(!presentationCurrent()){if(ownsRead(state.pendingRead))return;invalidateSharedSession();return;}
 if(bootstrapRead)return bootstrapRead;
 const session=state.session,owner=captureRead(),readVersion=readEpoch,startedAt=Date.now();
 const owns=()=>state.session===session&&ownsRead(owner)&&readEpoch===readVersion;
 const abandon=()=>{if(state.session===session&&owner.epoch===state.sessionEpoch&&readEpoch===readVersion)invalidateSharedSession();};
 const run=(async()=>{try{
  const bootstrap=await api('/api/bootstrap');if(!owns()){abandon();return;}
  if(bootstrap.actor?.id!==session.actor.id||bootstrap.actor?.role!=='client'||bootstrap.practiceId!==session.practiceId)throw Object.assign(Error('Your session changed. Please sign in again.'),{status:401});
  const previous=JSON.stringify(state.workspace);claimPresentation(owner,session);if(!installClient(bootstrap,startedAt))return;state.refreshError='';
  const r=authorizedRoute(location.hash,'client'),next=clientCache.get(screenFor(r.page,'client'),clientContext());
  if(next&&!dialog.open&&!document.activeElement?.closest?.('.portal-inline-support')&&!state.pending&&!state.busy&&JSON.stringify(next.workspace)!==previous)displayClient();
  document.querySelector('[data-refresh-error]')?.remove();
 }catch(error){if(!owns()){abandon();return;}
  if([401,403].includes(error.status)){sessionScope.replace();state.generation++;dialog.close();login(error.message);}
  else{state.refreshError='The latest update could not be checked. Showing the last authorized snapshot; try again.';const status=document.querySelector('.integration-status');if(status&&!document.querySelector('[data-refresh-error]'))status.insertAdjacentHTML('afterend',`<p class="integration-error" data-refresh-error role="alert">${esc(state.refreshError)} ${button('Try again','reload','','c6-text-link')}</p>`);}
 }})();bootstrapRead=run;try{await run;}finally{if(bootstrapRead===run)bootstrapRead=null;}
}
async function load({navigation=false,bootstrap,bootstrapScope,startedAt=Date.now()}={}){
 const routeKey=navigation?location.hash:null;if(navigation&&state.navigationHash===routeKey)return;state.navigationHash=routeKey;
 if(state.session&&!presentationCurrent()&&!ownsRead(state.pendingRead)){invalidateSharedSession();return;}
 const ticket=++state.generation,owner=captureRead();state.pendingRead={...owner,ticket};if(!navigation)state.error='';
 const owns=()=>ticket===state.generation&&ownsRead(owner);
 try{
 if(bootstrap&&(!bootstrapScope||bootstrapScope!==owner.scope)){invalidateSharedSession();return;}
 if(navigation&&state.session?.actor.role==='client'&&presentationCurrent()){
  const cached=displayClient({navigation:true});if(cached){if(!cached.fresh)void refreshClient();return;}
 }
 // A private response must retain its captured scope through actor assignment,
 // cache installation and the final render. Cold/null-session reads have no exemption.
 if(!navigation){clearClient();if(state.model){state.workspace=null;state.model=null;app.innerHTML='<main id="main" tabindex="-1"><p role="status">Checking the authorized workspace…</p></main>';}}
 const current=bootstrap??await api('/api/bootstrap');if(!owns()){if(ticket===state.generation)invalidateSharedSession();return;}
 if(state.session&&(state.session.actor.id!==current.actor?.id||state.session.actor.role!==current.actor?.role)){sessionScope.replace();invalidateSharedSession();return;}
 const session={actor:current.actor,practiceId:current.practiceId,mode:current.mode};claimPresentation(owner,session);state.session=session;
 try{state.pending=JSON.parse(sessionStorage.getItem(pendingKey())??'null');}catch{state.pending=null;}
 if(session.actor.role==='client'){
  if(!installClient(current,startedAt))return;if(!displayClient({navigation}))throw Object.assign(Error('Your private session has expired. Please sign in again.'),{status:401});
  observeClient();return;
 }
 clearClient();const r=internalRoute(location.hash,session.actor.role),hash=internalHash(r);if(location.hash!==hash)history.replaceState({portal:1},'',hash);
 const practiceId=r.practiceId??session.practiceId,screen=internalScreen(r);
 state.workspace=null;state.model=null;state.feedback?.dispose();state.feedback=null;document.querySelector('body > .mobile-nav')?.remove();app.innerHTML='<main id="main" tabindex="-1"><p role="status">Loading the authorized operations workspace…</p></main>';
 const workspace=await api(`/api/workspace?${new URLSearchParams({practiceId,screen})}`);if(!owns()){if(ticket===state.generation)invalidateSharedSession();return;}
 state.session={...session,practiceId:workspace.data.practice.id};claimPresentation(owner,state.session);const canonical=internalHash({...r,practiceId:workspace.data.practice.id});if(location.hash!==canonical)history.replaceState({portal:1},'',canonical);
 state.workspace=workspace;state.model=portalModel(workspace);state.loading=false;render();if(navigation)document.querySelector('#main')?.focus({preventScroll:true});
 }catch(error){if(!owns()){if(ticket===state.generation)invalidateSharedSession();return;}clearClient();state.loading=false;state.model=null;state.workspace=null;state.feedback?.dispose();state.feedback=null;
  if(error.status!==401&&state.session){try{claimPresentation(owner,state.session);}catch{invalidateSharedSession();return;}}
  if(state.session?.actor.role!=='client'&&state.session?.actor.role&&error.status!==401){document.body.dataset.interface='internal';document.body.dataset.role=state.session.actor.role;app.innerHTML=internalUnavailable(state.session,error.message,internalReceiptRecovery(state.pending));}else if(state.session?.actor.role==='client'&&error.status!==401)clientUnavailable(error);else{await initialHealth;if(owns())login(error.message);else if(ticket===state.generation)invalidateSharedSession();}
 }finally{if(state.pendingRead?.ticket===ticket)state.pendingRead=null;if(ticket===state.generation)state.navigationHash=null;}}
let dialogOpener=null;
function open(title,html){
 const client=state.session?.actor.role==='client';if(!dialog.open)dialogOpener=document.activeElement;
 dialog.classList.toggle('portal-client-dialog',client);
 dialog.innerHTML=client?`<header class="dialog-header"><div><h2 id="dialog-title">${esc(title)}</h2></div><button type="button" class="icon-button" data-action="close" aria-label="Close">${icon('close')}</button></header><div class="dialog-body">${html}</div>`:`<h2 id="dialog-title">${esc(title)}</h2>${html}<div class="integration-button-row">${button('Close','close','','c6-text-link')}</div>`;
 if(!dialog.open)dialog.showModal();
}
dialog.addEventListener('close',()=>{if(dialogOpener?.isConnected&&presentationCurrent())dialogOpener.focus();dialogOpener=null;});
function describeFields(fields,draft={}){return fields.map(f=>{const value=draft[f.name]??f.value??'';if(f.hidden)return `<input type="hidden" name="${esc(f.name)}" value="${esc(value)}">`;return `<label for="field-${esc(f.name)}">${esc(f.label)}</label>${f.choices?`<select id="field-${esc(f.name)}" name="${esc(f.name)}" ${f.required?'required':''}>${f.choices.map(o=>{const v=typeof o==='string'?o:o.value,label=typeof o==='string'?o:o.label;return `<option value="${esc(v)}" ${String(value)===v?'selected':''}>${esc(label)}</option>`;}).join('')}</select>`:f.multiline?`<textarea id="field-${esc(f.name)}" name="${esc(f.name)}" ${f.required?'required':''} maxlength="${f.max??2000}">${esc(value)}</textarea>`:`<input id="field-${esc(f.name)}" name="${esc(f.name)}" value="${esc(value)}" ${f.required?'required':''} maxlength="${f.max??300}">`}`;}).join('');}
function actionForm(action){if(!action){notice('This action is no longer available. Refresh the current work.');return;}if(state.pending){notice('Check the pending action before starting another save.');return;}if(action.kind==='document.upload'||action.kind==='document.external-upload'){
 if(state.session?.actor.role==='client'){const sheet=clientUploadDialog(state.model,action,date);open(sheet.title,sheet.html);return;}
 open(action.kind==='document.upload'?'Add requested document':'Add document received externally',`<p class="integration-file">Synthetic staging currently accepts canonical UTF-8 .txt files beginning with SYNTHETIC, without trailing whitespace. Real PDFs and documents stay disabled.</p><form id="upload-form" class="portal-form" data-action-id="${esc(action.id)}"><label for="document-file">Synthetic document</label><input id="document-file" name="file" type="file" accept="text/plain,.txt" required><label for="received-at">Actual receipt time (UTC)</label><input id="received-at" name="receivedAt" value="${new Date().toISOString()}" required><p id="form-error" role="alert"></p><button class="c6-primary" type="submit">Upload this version</button></form>`);return;}
 const fields=fieldsFor(action,state.workspace.data);if(state.session?.actor.role==='client'){const copy=clientCommandPresentation(action,fields),thread=state.model.threads.find(t=>t.id===(action.threadId??action.targetId));open(copy.title,`<p class="c6-sheet-context">${esc(thread?.subject??state.model.practice.name)}</p><p>${esc(copy.intro)}</p><form id="command-form" class="portal-form" data-action-id="${esc(action.id)}">${describeFields(copy.fields)}<p id="form-error" role="alert"></p><button class="c6-primary" type="submit">${esc(copy.submit)} ${icon('arrow')}</button><p class="c6-footnote">Demo conversation only. Nothing is emailed or sent outside this workspace.</p></form>`);return;}open(action.label,`${internalReviewContext(action,state.workspace)}<form id="command-form" class="portal-form" data-action-id="${esc(action.id)}">${describeFields(fields)}<p id="form-error" role="alert"></p><button class="c6-primary" type="submit">Save action</button></form>`);
}
const recoverInternal=createInternalRecovery({state,api,pendingSave,
 onConfirmed:async()=>{dialog.close();notice('Saved action confirmed.');if(!state.model)history.replaceState({portal:1},'',internalHash({page:'dashboard'}));await load();},
 onUnconfirmed:async status=>{state.error=status==='unknown'?'No saved receipt found. Keep the original operation; retry only from its authorized practice.':'Confirmation remains uncertain. The original operation is retained.';if(state.model)render();else app.innerHTML=internalUnavailable(state.session,state.error,internalReceiptRecovery(state.pending));}
});
async function postPending(){let p=state.pending;if(!p)return;
 const owner={session:state.session,actorId:p.command.actorId,practiceId:p.practiceId,generation:state.generation,epoch:state.sessionEpoch,pending:p,snapshot:JSON.stringify(p)};
 const owns=()=>state.session===owner.session&&state.session?.actor.id===owner.actorId&&(state.session?.practiceId??state.model?.practice.id)===owner.practiceId&&state.generation===owner.generation&&state.sessionEpoch===owner.epoch&&state.pending===owner.pending&&JSON.stringify(state.pending)===owner.snapshot;
 if(!owns())return;
 try{
  if(p.kind==='upload'&&!p.intentId){
   const intent=await api('/api/storage/intents',{method:'POST',data:p.metadata});if(!owns())return;
   p=bindUploadIntent(p,intent);state.pending=p;owner.pending=p;owner.snapshot=JSON.stringify(p);
   if(pendingSave(owner.actorId,p,p.command.key)===false)throw Error('The recovered upload intent could not be retained.');
   if(intent.state==='pending'){p.recoveryState='unknown';owner.snapshot=JSON.stringify(p);pendingSave(owner.actorId,p,p.command.key);throw Error('The original intent is recovered. Resume the same file to upload its bytes.');}
  }
  const result=await api(p.kind==='upload'?'/api/storage/finalize':'/api/command',{method:'POST',data:p.kind==='upload'?{intentId:p.intentId}:p.command});if(!owns())return;
  if(!commandAcknowledged(p,result))throw Error('Save confirmation is incomplete. The pending operation is retained.');
  if(pendingSave(owner.actorId,null,p.command.key)===false)throw Error('The saved operation could not be reconciled with browser storage.');
  if(p.supportSubmission)reconcileInlineSupport(p);state.pending=null;dialog.close();notice('Saved and confirmed.');await load();
 }catch(error){if(!owns())return;throw error;}
}
async function checkRecovery(){const p=state.pending;if(!p)return;
 const owner={session:state.session,actorId:p.command.actorId,practiceId:p.practiceId,generation:state.generation,epoch:state.sessionEpoch,pending:p,snapshot:JSON.stringify(p)};
 const owns=()=>state.session===owner.session&&state.session?.actor.id===owner.actorId&&(state.session?.practiceId??state.model?.practice.id)===owner.practiceId&&state.generation===owner.generation&&state.sessionEpoch===owner.epoch&&state.pending===owner.pending&&JSON.stringify(state.pending)===owner.snapshot;
 if(!owns())return;
 try{
  const result=await api(`/api/recovery?${new URLSearchParams({key:p.command.key})}`);if(!owns())return;
  const classification=classifyRecovery(p,result);
  if(classification==='confirmed'){
   if(pendingSave(owner.actorId,null,p.command.key)===false)throw Error('The recovered operation could not be reconciled with browser storage.');
   if(p.supportSubmission)reconcileInlineSupport(p);state.pending=null;dialog.close();notice('Saved action confirmed.');await load();
  }else{p.recoveryState=classification;owner.snapshot=JSON.stringify(p);pendingSave(owner.actorId,p,p.command.key);state.error=classification==='unknown'?'No saved receipt found. Retry the unchanged operation.':'Confirmation remains uncertain. Your original operation is retained.';render();}
 }catch(error){if(!owns())return;throw error;}
}
async function submit(form){
 const owner={session:state.session,actorId:state.session?.actor.id,practiceId:state.model?.practice.id,generation:state.generation,epoch:state.sessionEpoch,pending:state.pending,snapshot:JSON.stringify(state.pending)};
 const owns=()=>state.session===owner.session&&state.session?.actor.id===owner.actorId&&(state.session?.practiceId??state.model?.practice.id)===owner.practiceId&&state.generation===owner.generation&&state.sessionEpoch===owner.epoch&&state.pending===owner.pending&&JSON.stringify(state.pending)===owner.snapshot;
 if(!owns())return;
 const error=form.querySelector('#form-error');form.querySelector('button[type=submit]').disabled=true;
 try{
  const action=state.model.actions.find(a=>a.id===form.dataset.actionId)??(state.pending?.kind==='upload'&&state.pending.actionId===form.dataset.actionId?{id:state.pending.actionId,requirementId:state.pending.command.requirementId}:null),values=Object.fromEntries(new FormData(form));if(form.id!=='reassign-form'&&!action)throw Error('This action is no longer available.');
  if(form.id==='upload-form'){
   const file=form.querySelector('[name=file]').files[0];if(!file)throw Error('Choose a synthetic text file.');
   const bytes=await file.arrayBuffer();if(!owns())return;
   const digest=await crypto.subtle.digest('SHA-256',bytes);if(!owns())return;
   const hash=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join(''),key=state.pending?.kind==='upload'?state.pending.command.key:crypto.randomUUID();
   const metadata=state.pending?.kind==='upload'?state.pending.metadata:{key,requirementId:action.requirementId,synthetic:true,bytes:bytes.byteLength,digest:hash,contentType:'text/plain',fileName:file.name,receivedAt:values.receivedAt};
   if(metadata.digest!==hash||metadata.bytes!==bytes.byteLength||metadata.fileName!==file.name)throw Error('Resume requires the same unchanged file; the original operation is retained.');
   if(state.pending&&(state.pending.kind!=='upload'||state.pending.practiceId!==owner.practiceId||state.pending.command.actorId!==owner.actorId||state.pending.command.requirementId!==action.requirementId))throw Error('The pending operation belongs to another context.');
   state.pending=state.pending??{kind:'upload',actionId:action.id,metadata,practiceId:owner.practiceId,acknowledgementVersion:1,command:{actorId:owner.actorId,key,type:'upload',requirementId:action.requirementId}};
   owner.pending=state.pending;owner.snapshot=JSON.stringify(state.pending);
   if(pendingSave(owner.actorId,state.pending,key)===false)throw Error('The upload operation could not be retained. Retry when browser session storage is available.');
   const intent=await api('/api/storage/intents',{method:'POST',data:metadata});if(!owns())return;
   state.pending=bindUploadIntent(state.pending,intent);owner.pending=state.pending;owner.snapshot=JSON.stringify(state.pending);
   if(pendingSave(owner.actorId,state.pending,key)===false)throw Error('The upload intent could not be retained.');
   if(intent.upload?.url){
    const destination=new URL(intent.upload.url);if(destination.origin!==location.origin&&destination.origin!==state.health.storageOrigin)throw Error('Upload destination is outside the verified staging target.');
    const mediated=intent.upload.mode==='application-mediated';
    if(mediated&&(destination.origin!==location.origin||destination.pathname!==`/api/storage/upload/${intent.intentId}`||destination.search||destination.hash))throw Error('The mediated upload target could not be confirmed.');
    const saved=await fetch(intent.upload.url,{method:'PUT',body:bytes,headers:{'Content-Type':'text/plain',...(mediated?intent.upload.headers:{})},credentials:mediated?'same-origin':'omit',redirect:'error'});if(!owns())return;
    if(!saved.ok)throw Error('The upload did not confirm. Keep this file and check the saved action.');
   }
  }else{
   const command=form.id==='reassign-form'?{actorId:owner.actorId,key:crypto.randomUUID(),type:'practice.reassign',practiceId:owner.practiceId,newOwnerId:values.newOwnerId,reason:values.reason}:buildCommand(action,values,{actorId:owner.actorId,key:crypto.randomUUID()});state.pending={kind:'command',practiceId:owner.practiceId,acknowledgementVersion:1,command};if(form.classList?.contains('portal-inline-support'))bindInlineSupportSubmission(state.pending,form);owner.pending=state.pending;owner.snapshot=JSON.stringify(state.pending);
  }
  if(pendingSave(owner.actorId,state.pending,state.pending.command.key)===false)throw Error('The operation could not be retained.');
  await postPending();
 }catch(e){if(!owns())return;if(error)error.textContent=e.message;state.error=e.message;if(state.model)render();}
 finally{if(owns()&&form.isConnected)form.querySelector('button[type=submit]').disabled=false;}
}
document.addEventListener('submit',async event=>{const form=event.target;if(!['sign-in','upload-form','command-form','reassign-form'].includes(form.id))return;event.preventDefault();if(form.id==='sign-in'){const button=form.querySelector('button'),epoch=++state.sessionEpoch,ticket=++state.generation;button.disabled=true;state.signingIn=epoch;clearClient();const startedAt=Date.now();let completion;try{completion=await api('/api/auth/sign-in',{method:'POST',data:Object.fromEntries(new FormData(form))});if(!completion.current||state.sessionEpoch!==epoch||state.generation!==ticket)return;if(completion.error)throw completion.error;form.reset();await load({bootstrap:completion.body,bootstrapScope:completion.scope,startedAt});}catch(e){if(state.sessionEpoch===epoch&&state.generation===ticket&&sessionScope.isCurrent(completion?.scope)&&form.isConnected)form.querySelector('#sign-in-error').textContent=e.message;}finally{if(state.signingIn===epoch){state.signingIn=null;if(form.isConnected)button.disabled=!state.health?.ready;}}return;}if(state.session&&!presentationCurrent()){invalidateSharedSession();return;}if(state.pending&&form.id!=='upload-form'){notice('Check the retained action before starting another save.');return;}if(form.id==='upload-form'&&state.session?.actor.role==='client'){try{const requirementId=state.model.actions.find(a=>a.id===form.dataset.actionId)?.requirementId??state.pending?.command.requirementId;prepareClientUpload(form,requirementId,{pendingMetadata:state.pending?.kind==='upload'?state.pending.metadata:undefined});}catch(error){form.querySelector('#form-error').textContent=error.message;return;}}rememberInlineSupport(form);await submit(form);});
document.addEventListener('click',async event=>{const b=event.target.closest('[data-action]');if(!b)return;if(state.session&&!presentationCurrent()){invalidateSharedSession();return;}const session=state.session,generation=state.generation,epoch=state.sessionEpoch,practiceId=state.model?.practice.id,key=state.pending?.command.key;const owns=()=>{if(state.session===session&&state.sessionEpoch===epoch&&!presentationCurrent()){invalidateSharedSession();return false;}return state.session===session&&state.generation===generation&&state.sessionEpoch===epoch&&state.model?.practice.id===practiceId&&state.pending?.command.key===key;};try{const action=b.dataset.action,id=b.dataset.id;
 if(action==='close')dialog.close();else if(action==='reload')await load();else if(action==='action')actionForm(state.model.actions.find(x=>x.id===id));else if(action==='recover')await (state.session?.actor.role==='client'?checkRecovery():recoverInternal());else if(action==='retry')await postPending();else if(action==='quick-actions')clientMenu.toggle();else if(action==='updates'){const sheet=updatesSheet(state.model,clientUi);open(sheet.title,sheet.html);}else if(action==='document-status'){const requirement=state.model.requirements.find(r=>r.id===id);if(!requirement)throw Error('This document is no longer available.');const sheet=documentStatusSheet(state.model,requirement,clientUi);open(sheet.title,sheet.html);}else if(action==='progress'){const sheet=progressSheet(state.model,clientUi);open(sheet.title,sheet.html);}
 else if(action==='resume-upload'&&state.pending?.kind==='upload'){const p=state.pending;if(state.session?.actor.role==='client'){const sample=includedDocument(p.command.requirementId),included=p.metadata.fileName===sample.name;open('Finish adding your document.',`<p>Your original document receipt is still being checked. Resume the same copy; a second version won’t be created.</p><form id="upload-form" class="portal-form portal-client-upload" data-action-id="${esc(p.actionId)}">${included?'<label class="c6-checkbox"><input type="checkbox" name="sample"><span>Use the same included sample.</span></label>':''}${included?'<details class="c6-sheet-detail portal-demo-file"><summary>Use the original demo text file <span aria-hidden="true">›</span></summary>':''}<label for="document-file">Choose the original demo text file</label><input id="document-file" name="file" type="file" accept="text/plain,.txt">${included?'</details>':''}<p class="c6-footnote">${esc(p.metadata.fileName)} · The original receipt time and unchanged file are retained.</p><input type="hidden" name="receivedAt"><p id="form-error" role="alert"></p><button type="submit" class="c6-primary">Resume document receipt ${icon('arrow')}</button></form>`);return;}open('Resume the same synthetic file',`<form id="upload-form" class="portal-form" data-action-id="${esc(p.actionId)}"><p>Choose ${esc(p.metadata.fileName)} with the same bytes. Its original key and receipt time are retained.</p><label for="document-file">Original synthetic file</label><input id="document-file" name="file" type="file" accept="text/plain,.txt" required><input type="hidden" name="receivedAt" value="${esc(p.metadata.receivedAt)}"><p id="form-error" role="alert"></p><button type="submit" class="c6-primary">Resume this upload</button></form>`);}
 else if(action==='latest'){const e=state.model.history.find(x=>x.id===id);if(!e)throw Error('This update is no longer available.');const sheet=updateSheet(state.model,e,clientUi);open(sheet.title,sheet.html);}
 else if(action==='review-preview'){
  const frame=b.closest('[data-review-version]'),preview=frame?.querySelector('[data-review-preview]');if(!preview||frame.dataset.reviewVersion!==id)return;
  preview.hidden=false;preview.textContent='Loading the authorized saved version…';
  const r=await fetch(`/api/storage/download?${new URLSearchParams({versionId:id})}`,{credentials:'same-origin',cache:'no-store'});if(!owns()||!b.isConnected)return;
  if(!r.ok){preview.textContent='Preview unavailable. Your review draft is retained.';throw Error('The saved version could not be loaded.');}
  const text=await r.text();if(!owns()||!b.isConnected||frame.dataset.reviewVersion!==id)return;preview.textContent=text;
 }
 else if(action==='download'){const r=await fetch(`/api/storage/download?${new URLSearchParams({versionId:id})}`,{credentials:'same-origin',cache:'no-store'});if(!owns())return;if(!r.ok){if(r.status===401)expireClient();throw Error(state.session?.actor.role==='client'?'Your saved copy could not be opened. Try again later; the recorded version is unchanged.':'This version has no verified private object in this staging adapter.');}const text=await r.text();if(!owns())return;if(state.session?.actor.role==='client'){const requirement=state.model.requirements.find(r=>r.versions.some(v=>v.id===id)),version=requirement?.versions.find(v=>v.id===id);open('Your saved copy.',`<p class="c6-sheet-context">${esc(requirement?.title??'Document')} · Version ${esc(version?.number??'')}</p><div class="c6-sheet-file"><div class="c6-paper" aria-hidden="true"><strong>DOC</strong><span></span><span></span><i>Demo sample</i></div><div><strong>${esc(version?.fileName??'Saved demo document')}</strong><p>Received ${esc(date(version?.receivedAt))}</p><small>Fictional text preview · Private saved version</small></div></div><p>This copy has a saved receipt. Its review status stays separate.</p><details class="c6-sheet-detail"><summary>View demo text <span aria-hidden="true">›</span></summary><pre class="portal-demo-preview">${esc(text)}</pre></details>`);}else open('Saved synthetic document',`<pre class="integration-file">${esc(text)}</pre>`);}
 else if(action==='signout'){state.sessionEpoch++;state.generation++;clearClient();state.workspace=null;state.model=null;app.innerHTML='';await api('/api/auth/sign-out',{method:'POST',data:{}});}
 else if(action==='reassign'){if(state.pending){notice('Check the retained action before reassigning responsibility.');return;}const d=await api(`/api/staff-directory?${new URLSearchParams({practiceId:state.model.practice.id})}`);if(!owns())return;open('Reassign whole practice',`<form id="reassign-form" class="portal-form"><label for="new-owner">New accountable staff</label><select id="new-owner" name="newOwnerId">${d.staff.map(s=>`<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select><label for="reason">Reason</label><textarea id="reason" name="reason" required></textarea><p id="form-error" role="alert"></p><button type="submit" class="c6-primary">Transfer unfinished responsibility</button></form>`);}
 }catch(e){if(!owns())return;notice(e.message);if(state.pending&&state.model){state.error=e.message;render();}}});
document.addEventListener('keydown',event=>{const track=event.target;if(!track.matches?.('.r8-carousel-track')||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const step=track.clientWidth*.85,left=event.key==='Home'?0:event.key==='End'?track.scrollWidth:event.key==='ArrowLeft'?track.scrollLeft-step:track.scrollLeft+step;track.scrollTo({left,behavior:'instant'});});
document.addEventListener('click',event=>{const a=event.target.closest('a[href^="#/client/"],a[href^="#/internal/"]');if(!a)return;event.preventDefault();if(state.session?.actor.role==='client'&&clientMenu.settle(()=>navigateClient(a.hash)))return;if(location.hash===a.hash)return;history.pushState({portal:1},'',a.hash);dialog.close();window.scrollTo({top:0,behavior:'instant'});load({navigation:true});});
window.addEventListener('popstate',event=>{if(clientMenu.handlesPopstate(event))return;dialog.close();window.scrollTo({top:0,behavior:'instant'});load({navigation:true});});window.addEventListener('hashchange',()=>load({navigation:true}));
const initialHealth=health();
window.addEventListener('focus',()=>{if(state.session?.actor.role==='client')void refreshClient();});
if(!location.hash)history.replaceState({portal:1},'','#/client/home');await load();

// A file choice and the included sample are alternative inputs to the same guarded upload.
document.addEventListener('change',event=>{const form=event.target.closest?.('#upload-form');if(!form||state.session?.actor.role!=='client')return;const sample=form.querySelector('[name=sample]'),file=form.querySelector('[name=file]');if(event.target===file&&file.files.length&&sample)sample.checked=false;if(event.target===sample&&file)file.value='';});

document.addEventListener('input',event=>rememberInlineSupport(event.target.closest?.('.portal-inline-support'),true));
