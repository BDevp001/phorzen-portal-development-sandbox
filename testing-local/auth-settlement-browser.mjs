// EXCLUDED local synthetic browser fixture. No listener or actual provider calls.
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname,extname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {fixture,input,registry,clock,token,subjects} from '../tests/helpers/staging-fixture.mjs';
import {createDeployment} from '../staging/deployment.mjs';
import {createUploadBroker} from '../staging-hosted/upload-broker.mjs';
import {digest} from '../staging/config.mjs';
import {buildHostedBootstrap} from '../scripts/build-hosted-bootstrap.mjs';
import {buildDemoReviewPlan} from '../scripts/build-demo-review-plan.mjs';
const {chromium}=await import(pathToFileURL(resolve(dirname(process.execPath),'../node_modules/playwright/index.mjs')).href);
const f=await fixture(),bytes=new Map(),sessions=new Set(),checks=[],browserErrors=[],requests=[],contexts=[];
let forceSignoutFailure=false,flavor='success';
let malformedReview=false,failNextWorkspace=false,delayNextWorkspace=false,slowBootstrap=false,shortLifetime=false,holdNextBootstrap=false,releaseBootstrap=null,bootstrapHeld=null;
f.db.probe=async()=>({ready:true});f.db.diagnosticMode='offline-fixture';
f.auth.probe=async()=>({ready:true});f.objects.probe=async()=>({ready:true,bucketVerified:true});
f.auth.signIn=async({email,password})=>{const role=email.split('@')[0];if(!['client','staff','supervisor','admin','noah'].includes(role)||email!==role+'@synthetic.invalid'||password!=='synthetic-local-only')return null;sessions.add(subjects[role]);return {accessToken:token(role)};};
f.auth.checkSession=async x=>({active:sessions.has(x.subject),subject:x.subject,sessionId:x.sessionId,issuer:x.issuer});
f.auth.signOut=async x=>{if(forceSignoutFailure)throw Error('SYNTHETIC revocation unavailable');return {revoked:sessions.delete(x.subject)};};
f.objects.read=async({objectKey})=>bytes.get(objectKey);
f.objects.put=async x=>{if(bytes.has(x.objectKey))return {stored:true,digest:digest(bytes.get(x.objectKey)),replayed:true};const body=new Uint8Array(x.bytes);bytes.set(x.objectKey,body);const record={projectRef:input.projectRef,private:true,bucket:x.bucket,objectKey:x.objectKey,bytes:body.length,digest:digest(body),contentType:'text/plain',validation:'accepted'};f.objects.objects.set(x.objectKey,record);return {stored:true,digest:record.digest,replayed:false};};
clock.now=()=> '2026-10-31T12:00:00.000Z';
const boot=buildHostedBootstrap({client:subjects.client,staff:subjects.staff,noah:subjects.noah,admin:subjects.admin}),plan=buildDemoReviewPlan({revision:0,payload:boot.payload});f.db.row={revision:1,payload:plan.payload};
for(const o of [...boot.objects,...plan.objects]){const body=Buffer.from(o.bytesBase64,'base64');bytes.set(o.objectKey,body);f.objects.objects.set(o.objectKey,{projectRef:input.projectRef,private:true,bucket:'portal-staging-private',objectKey:o.objectKey,bytes:body.length,digest:digest(body),contentType:'text/plain',validation:'accepted'});}
const app=await createDeployment({input,verifiedTargets:registry,clock,providers:{postgres:async()=>f.db,auth:async()=>f.auth,storage:async()=>f.objects,uploadBroker:options=>createUploadBroker(options)}});
const root=resolve(new URL('../web',import.meta.url).pathname),evidence=resolve('evidence/auth-settlement/browser');mkdirSync(evidence,{recursive:true});
const sourceFiles=['index.html','integration.css','portal-model.mjs','portal.mjs','session-scope.mjs','internal-model.mjs','internal-workspace.mjs','internal-recovery.mjs','internal.css','command-contract.mjs','acknowledgements.mjs'],sourceHashes=Object.fromEntries(sourceFiles.map(name=>[name,digest(readFileSync(resolve(root,name)))]));
let delayFeedback=false,holdNextSignout=false,signoutHeld,releaseSignout;
let browser;
async function check(name,run){try{await run();checks.push({name,passed:true});process.stdout.write('PASS '+name+'\n');}catch(error){checks.push({name,passed:false,error:error.message});process.stdout.write('FAIL '+name+' '+error.message+'\n');}}
async function page(role,width=1440,beforeSignIn,beforeNavigation,entryOnly=false){const context=await browser.newContext({viewport:{width,height:960},acceptDownloads:false});contexts.push(context);await context.route('**/*',async route=>{
 const request=route.request(),u=new URL(request.url());if(u.origin!==input.origin){await route.abort('blockedbyclient');return;}
 requests.push({method:request.method(),path:u.pathname});
 if(u.pathname.startsWith('/api/')){
  if(delayFeedback&&u.pathname==='/api/document-interactions')await new Promise(r=>setTimeout(r,650));
  if(slowBootstrap&&u.pathname==='/api/bootstrap')await new Promise(r=>setTimeout(r,400));
  if(u.pathname==='/api/workspace'&&failNextWorkspace){failNextWorkspace=false;await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({ok:false,code:'SYNTHETIC_TRANSIENT_READ_FAILURE'})});return;}
  if(u.pathname==='/api/workspace'&&delayNextWorkspace){delayNextWorkspace=false;await new Promise(r=>setTimeout(r,250));}
  const headers=new Headers(request.headers()),body=request.postDataBuffer();const response=await app.fetch(new Request(u,{method:request.method(),headers,...(!['GET','HEAD'].includes(request.method())?{body:body??Buffer.alloc(0)}:{})}));let output=Buffer.from(await response.arrayBuffer());if(holdNextBootstrap&&u.pathname==='/api/bootstrap'){holdNextBootstrap=false;bootstrapHeld?.();await new Promise(resolve=>{releaseBootstrap=resolve;});}if(holdNextSignout&&u.pathname==='/api/auth/sign-out'){holdNextSignout=false;signoutHeld?.();await new Promise(resolve=>{releaseSignout=resolve;});if(flavor==='network'){await route.abort('failed');return;}if(flavor==='malformed')output=Buffer.from('{');}
  if(malformedReview&&u.pathname==='/api/command'&&request.postDataJSON()?.type==='review'&&response.ok){malformedReview=false;output=Buffer.from('{}');}
  if(shortLifetime&&u.pathname==='/api/auth/sign-in'&&response.ok){const b=JSON.parse(output);if(b.client)b.client.validForMs=120;output=Buffer.from(JSON.stringify(b));}
  await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:output});return;
 }
 const path=resolve(root,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));if(!path.startsWith(root+'/')||!existsSync(path)){await route.fulfill({status:404,body:'Unavailable'});return;}
 const types={'.html':'text/html','.mjs':'text/javascript','.css':'text/css','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png'};await route.fulfill({status:200,contentType:types[extname(path)]??'application/octet-stream',body:readFileSync(path)});
 });const p=await context.newPage();p.setDefaultTimeout(10000);p.on('pageerror',error=>browserErrors.push(error.message));if(beforeNavigation)await p.addInitScript(beforeNavigation);await p.goto(input.origin);if(beforeSignIn)await beforeSignIn(context,p);if(entryOnly)return p;await p.getByLabel('Email',{exact:true}).fill(role+'@synthetic.invalid');await p.getByLabel('Password',{exact:true}).fill('synthetic-local-only');await p.getByRole('button',{name:/^Sign in/}).click();await p.getByRole('button',{name:'Sign out',exact:true}).waitFor();return p;}
async function internalNav(p,name){await p.getByRole('navigation',{name:'Internal workspace navigation',exact:true}).getByRole('link',{name,exact:true}).click();await p.getByRole('heading',{name,exact:true,level:1}).waitFor();}

const launchOptions={executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,chromiumSandbox:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--disable-default-apps','--disable-features=MediaRouter,OptimizationHints']};
async function sign(p,role){await p.getByLabel('Email',{exact:true}).fill(role+'@synthetic.invalid');await p.getByLabel('Password',{exact:true}).fill('synthetic-local-only');await p.getByRole('button',{name:/^Sign in/}).click();await p.getByRole('button',{name:'Sign out',exact:true}).waitFor();}
function holdJson(target,broken){const parse=Response.prototype.json;Response.prototype.json=function(){if(new URL(this.url).pathname===target){globalThis.__authHeaders=true;return new Promise((yes,no)=>{globalThis.__releaseAuthBody=()=>broken?no(TypeError('SYNTHETIC body interrupted')):parse.call(this).then(yes,no);});}return parse.call(this);};}
const receipt=(actorId,practiceId,key)=>JSON.stringify({kind:'command',practiceId,acknowledgementVersion:1,command:{actorId,key,type:'support.open',practiceId,subject:'SYNTHETIC retained question',text:'SYNTHETIC receipt retained without automatic submission'}});
async function saved(p,actorId,value){await p.evaluate(({key,value})=>sessionStorage.setItem(key,value),{key:'phorzen-synthetic-pending:'+actorId,value});}
async function retained(p,actorId,value){assert.equal(await p.evaluate(key=>sessionStorage.getItem(key),'phorzen-synthetic-pending:'+actorId),value);}
async function warm(p){const start=requests.length;await p.locator('.r8-carousel-track>a').first().click();await p.locator('.portal-provider-report').waitFor();assert.equal(requests.slice(start).filter(r=>['/api/bootstrap','/api/session','/api/workspace','/api/document-interactions'].includes(r.path)).length,0);assert.equal(await p.locator('.portal-loading[role=status]').count(),0);}
async function logoutCase({name,mode='success',old='noah',nextRole='client',bodyHeld=false,broken=false}){
 let next;const previous=await page(old,390,async ctx=>{next=await ctx.newPage();await next.goto(input.origin);await next.getByLabel('Email',{exact:true}).waitFor();},bodyHeld?()=>{}:undefined);
 if(bodyHeld){await previous.addInitScript(({source,target,broken})=>{(0,eval)('('+source+')')(target,broken);},{source:holdJson.toString(),target:'/api/auth/sign-out',broken});}
 const oldActor=old==='client'?'client-avery':'staff-noah',nextActor=nextRole==='client'?'client-avery':'staff-noah',oldReceipt=receipt(oldActor,old==='client'?'p1':'p2','SYNTHETIC-OLD-'+name),nextReceipt=receipt(nextActor,nextRole==='client'?'p1':'p2','SYNTHETIC-NEXT-'+name);
 await saved(previous,oldActor,oldReceipt);await previous.reload();await previous.getByRole('button',{name:'Sign out',exact:true}).waitFor();const held=new Promise(resolve=>{signoutHeld=resolve;});holdNextSignout=true;flavor=mode;forceSignoutFailure=mode==='http503';await previous.getByRole('button',{name:'Sign out',exact:true}).click();await held;await sign(next,nextRole);await saved(next,nextActor,nextReceipt);await next.reload();await next.getByRole('button',{name:'Sign out',exact:true}).waitFor();
 releaseSignout();releaseSignout=null;if(bodyHeld)await previous.waitForFunction(()=>globalThis.__authHeaders===true);await next.getByRole('heading',{name:'Sign in to your portal',exact:true}).waitFor();await previous.getByRole('heading',{name:'Sign in to your portal',exact:true}).waitFor();
 const status=await next.evaluate(async()=>(await fetch('/api/bootstrap',{cache:'no-store'})).status);assert.equal(status,mode==='network'?200:401);assert.equal(await next.locator('.portal-hero,.portal-provider-report,.portal-detail-grid,.internal-shell').count(),0);await retained(previous,oldActor,oldReceipt);await retained(next,nextActor,nextReceipt);assert.equal(await next.getByRole('button',{name:/^Sign in/}).isEnabled(),true);
 // A legitimate sign-in after headers/ambiguous settlement must remain usable.
 forceSignoutFailure=false;await sign(next,'client');await next.locator('.portal-hero').waitFor();if(bodyHeld){await previous.evaluate(()=>globalThis.__releaseAuthBody());await next.waitForTimeout(100);assert.equal(await next.locator('.portal-hero').count(),1,'Old JSON completion must not clear later legitimate sign-in');}
 const proof=await next.evaluate(async()=>{const r=await fetch('/api/bootstrap',{cache:'no-store'});return {status:r.status,actor:(await r.json()).actor};});assert.equal(proof.status,200);assert.equal(proof.actor.id,'client-avery');await warm(next);await retained(previous,oldActor,oldReceipt);await retained(next,nextActor,nextReceipt);writeFileSync(resolve(evidence,name+'.json'),JSON.stringify({statusAfterPotentialClearing:status,laterProof:proof,receiptsRetained:true,warmReads:0,bodyHeld,broken,mode},null,2));await next.screenshot({path:resolve(evidence,name+'.png'),fullPage:false});
}
async function signinBodyCase(broken){
 let next;const previous=await page('noah',390,async ctx=>{next=await ctx.newPage();await next.goto(input.origin);await next.getByLabel('Email',{exact:true}).waitFor();},undefined,true);
 await previous.addInitScript(({source,broken})=>{(0,eval)('('+source+')')('/api/auth/sign-in',broken);},{source:holdJson.toString(),broken});await previous.reload();await previous.getByLabel('Email',{exact:true}).fill('noah@synthetic.invalid');await previous.getByLabel('Password',{exact:true}).fill('synthetic-local-only');await previous.getByRole('button',{name:/^Sign in/}).click();await previous.waitForFunction(()=>globalThis.__authHeaders===true);await sign(next,'client');await previous.evaluate(()=>globalThis.__releaseAuthBody());await next.waitForTimeout(100);await next.locator('.portal-hero').waitFor();const proof=await next.evaluate(async()=>{const r=await fetch('/api/bootstrap');return {status:r.status,actor:(await r.json()).actor};});assert.equal(proof.actor.id,'client-avery');assert.equal(proof.status,200);assert.equal(await previous.locator('.internal-shell,.portal-hero').count(),0);assert.equal(await previous.getByRole('button',{name:/^Sign in/}).isEnabled(),true);await warm(next);writeFileSync(resolve(evidence,'late-sign-in-body-'+broken+'.json'),JSON.stringify({proof,warmReads:0,broken},null,2));
}
try{browser=await chromium.launch(launchOptions);
 for(const mode of ['success','http503','malformed','network'])await check('queued logout '+mode+' clears replacement cache and retains receipts; later sign-in is fast',()=>logoutCase({name:'logout-'+mode,mode}));
 for(const broken of [false,true])await check('logout headers invalidate immediately; later '+(broken?'broken':'successful')+' JSON cannot clear a subsequent valid sign-in',()=>logoutCase({name:'logout-held-body-'+broken,bodyHeld:true,broken}));
 await check('old client logout clears replacement staff view',()=>logoutCase({name:'logout-client-to-staff',old:'client',nextRole:'noah'}));
 await check('same-actor replacement is still invalidated by old cookie clearing',()=>logoutCase({name:'logout-client-to-client',old:'client'}));
 for(const broken of [false,true])await check('late sign-in '+(broken?'broken':'successful')+' body cannot invalidate a newer cookie/session',()=>signinBodyCase(broken));
 assert.deepEqual(browserErrors,[]);writeFileSync(resolve(evidence,'verification.json'),JSON.stringify({sourceBaselineCommit:'1ea7fb588b1e488cd8dd00e05f9cc0da9cfa8e50',sourceHashes,checks,browserErrors,ok:checks.every(c=>c.passed),realAuth:false,cloudChanges:0},null,2));process.exitCode=checks.every(c=>c.passed)?0:1;
}finally{releaseSignout?.();await Promise.allSettled(contexts.map(c=>c.close()));await browser?.close();}
