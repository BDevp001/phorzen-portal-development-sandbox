// EXCLUDED local synthetic browser fixture. No listener or actual provider calls.
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname,extname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {fixture,input,registry,clock,token,subjects} from './portal/tests/helpers/staging-fixture.mjs';
import {createDeployment} from './portal/staging/deployment.mjs';
import {createUploadBroker} from './portal/staging-hosted/upload-broker.mjs';
import {digest} from './portal/staging/config.mjs';
import {buildHostedBootstrap} from './portal/scripts/build-hosted-bootstrap.mjs';
import {buildDemoReviewPlan} from './portal/scripts/build-demo-review-plan.mjs';
const {chromium}=await import(pathToFileURL(resolve(dirname(process.execPath),'../node_modules/playwright/index.mjs')).href);
const f=await fixture(),bytes=new Map(),sessions=new Set(),checks=[],browserErrors=[],requests=[],contexts=[];
let malformedReview=false,failNextWorkspace=false,delayNextWorkspace=false,slowBootstrap=false,shortLifetime=false,holdNextBootstrap=false,releaseBootstrap=null,bootstrapHeld=null;
f.db.probe=async()=>({ready:true});f.db.diagnosticMode='offline-fixture';
f.auth.probe=async()=>({ready:true});f.objects.probe=async()=>({ready:true,bucketVerified:true});
f.auth.signIn=async({email,password})=>{const role=email.split('@')[0];if(!['client','staff','supervisor','admin','noah'].includes(role)||email!==role+'@synthetic.invalid'||password!=='synthetic-local-only')return null;sessions.add(subjects[role]);return {accessToken:token(role)};};
f.auth.checkSession=async x=>({active:sessions.has(x.subject),subject:x.subject,sessionId:x.sessionId,issuer:x.issuer});
f.auth.signOut=async x=>({revoked:sessions.delete(x.subject)});
f.objects.read=async({objectKey})=>bytes.get(objectKey);
f.objects.put=async x=>{if(bytes.has(x.objectKey))return {stored:true,digest:digest(bytes.get(x.objectKey)),replayed:true};const body=new Uint8Array(x.bytes);bytes.set(x.objectKey,body);const record={projectRef:input.projectRef,private:true,bucket:x.bucket,objectKey:x.objectKey,bytes:body.length,digest:digest(body),contentType:'text/plain',validation:'accepted'};f.objects.objects.set(x.objectKey,record);return {stored:true,digest:record.digest,replayed:false};};
clock.now=()=> '2026-10-31T12:00:00.000Z';
const boot=buildHostedBootstrap({client:subjects.client,staff:subjects.staff,noah:subjects.noah,admin:subjects.admin}),plan=buildDemoReviewPlan({revision:0,payload:boot.payload});f.db.row={revision:1,payload:plan.payload};
for(const o of [...boot.objects,...plan.objects]){const body=Buffer.from(o.bytesBase64,'base64');bytes.set(o.objectKey,body);f.objects.objects.set(o.objectKey,{projectRef:input.projectRef,private:true,bucket:'portal-staging-private',objectKey:o.objectKey,bytes:body.length,digest:digest(body),contentType:'text/plain',validation:'accepted'});}
const app=await createDeployment({input,verifiedTargets:registry,clock,providers:{postgres:async()=>f.db,auth:async()=>f.auth,storage:async()=>f.objects,uploadBroker:options=>createUploadBroker(options)}});
const root=resolve(new URL('./portal/web',import.meta.url).pathname),evidence=resolve('reviewer-browser-evidence');mkdirSync(evidence,{recursive:true});
const sourceFiles=['index.html','integration.css','portal-model.mjs','portal.mjs','session-scope.mjs','internal-model.mjs','internal-workspace.mjs','internal-recovery.mjs','internal.css','command-contract.mjs','acknowledgements.mjs'],sourceHashes=Object.fromEntries(sourceFiles.map(name=>[name,digest(readFileSync(resolve(root,name)))]));
let delayFeedback=false;
let browser;
async function check(name,run){try{await run();checks.push({name,passed:true});process.stdout.write('PASS '+name+'\n');}catch(error){checks.push({name,passed:false,error:error.message});process.stdout.write('FAIL '+name+' '+error.message+'\n');}}
async function page(role,width=1440,beforeSignIn,beforeNavigation){const context=await browser.newContext({viewport:{width,height:960},acceptDownloads:false});contexts.push(context);await context.route('**/*',async route=>{
 const request=route.request(),u=new URL(request.url());if(u.origin!==input.origin){await route.abort('blockedbyclient');return;}
 requests.push({method:request.method(),path:u.pathname});
 if(u.pathname.startsWith('/api/')){
  if(delayFeedback&&u.pathname==='/api/document-interactions')await new Promise(r=>setTimeout(r,650));
  if(slowBootstrap&&u.pathname==='/api/bootstrap')await new Promise(r=>setTimeout(r,400));
  if(u.pathname==='/api/workspace'&&failNextWorkspace){failNextWorkspace=false;await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({ok:false,code:'SYNTHETIC_TRANSIENT_READ_FAILURE'})});return;}
  if(u.pathname==='/api/workspace'&&delayNextWorkspace){delayNextWorkspace=false;await new Promise(r=>setTimeout(r,250));}
  const headers=new Headers(request.headers()),body=request.postDataBuffer();const response=await app.fetch(new Request(u,{method:request.method(),headers,...(!['GET','HEAD'].includes(request.method())?{body:body??Buffer.alloc(0)}:{})}));let output=Buffer.from(await response.arrayBuffer());if(holdNextBootstrap&&u.pathname==='/api/bootstrap'){holdNextBootstrap=false;bootstrapHeld?.();await new Promise(resolve=>{releaseBootstrap=resolve;});}
  if(malformedReview&&u.pathname==='/api/command'&&request.postDataJSON()?.type==='review'&&response.ok){malformedReview=false;output=Buffer.from('{}');}
  if(shortLifetime&&u.pathname==='/api/auth/sign-in'&&response.ok){const b=JSON.parse(output);if(b.client)b.client.validForMs=120;output=Buffer.from(JSON.stringify(b));}
  await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:output});return;
 }
 const path=resolve(root,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));if(!path.startsWith(root+'/')||!existsSync(path)){await route.fulfill({status:404,body:'Unavailable'});return;}
 const types={'.html':'text/html','.mjs':'text/javascript','.css':'text/css','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png'};await route.fulfill({status:200,contentType:types[extname(path)]??'application/octet-stream',body:readFileSync(path)});
 });const p=await context.newPage();p.setDefaultTimeout(10000);p.on('pageerror',error=>browserErrors.push(error.message));if(beforeNavigation)await p.addInitScript(beforeNavigation);await p.goto(input.origin);if(beforeSignIn)await beforeSignIn(context,p);await p.getByLabel('Email',{exact:true}).fill(role+'@synthetic.invalid');await p.getByLabel('Password',{exact:true}).fill('synthetic-local-only');await p.getByRole('button',{name:/^Sign in/}).click();await p.getByRole('button',{name:'Sign out',exact:true}).waitFor();return p;}
async function internalNav(p,name){await p.getByRole('navigation',{name:'Internal workspace navigation',exact:true}).getByRole('link',{name,exact:true}).click();await p.getByRole('heading',{name,exact:true,level:1}).waitFor();}
try{
 browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,chromiumSandbox:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--disable-default-apps','--disable-features=MediaRouter,OptimizationHints']});
 await check('SP-R1 initial old-actor bootstrap cannot paint after another tab changes account with notifications suppressed',async()=>{
  let other;const signed=await page('client',390,async ctx=>{other=await ctx.newPage();await other.goto(input.origin);await other.getByLabel('Email',{exact:true}).waitFor();});
  const cold=await signed.context().newPage();cold.on('pageerror',e=>browserErrors.push(e.message));await cold.addInitScript(()=>{const add=window.addEventListener;window.addEventListener=function(type,...args){if(!['storage','focus'].includes(type))return add.call(this,type,...args);};globalThis.BroadcastChannel=undefined;globalThis.__privatePaints=[];new MutationObserver(()=>{if(document.querySelector('.portal-hero,.portal-provider-report,.portal-detail-grid'))globalThis.__privatePaints.push(document.body.innerText);}).observe(document,{subtree:true,childList:true});});
  const held=new Promise(resolve=>{bootstrapHeld=resolve;});holdNextBootstrap=true;const nav=cold.goto(input.origin);await held;
  await other.getByLabel('Email',{exact:true}).fill('noah@synthetic.invalid');await other.getByLabel('Password',{exact:true}).fill('synthetic-local-only');await other.getByRole('button',{name:/^Sign in/}).click();await other.getByRole('navigation',{name:'Internal workspace navigation'}).waitFor();
  delayFeedback=false;releaseBootstrap();releaseBootstrap=null;await nav;await cold.waitForTimeout(100);
  const proof=await other.evaluate(async()=>({actor:(await(await fetch('/api/bootstrap')).json()).actor,status:(await fetch('/api/workspace?practiceId=p1&screen=tasks')).status}));const observed=await cold.evaluate(()=>({body:document.body.innerText,privatePaints:globalThis.__privatePaints}));writeFileSync(resolve(evidence,'cold-old-bootstrap.json'),JSON.stringify({serverProof:proof,observed},null,2));await cold.screenshot({path:resolve(evidence,'cold-old-bootstrap.png'),fullPage:false});assert.equal(proof.actor.id,'staff-noah');assert.equal(proof.status,403);assert.equal(observed.privatePaints.length,0,'Old initial client bootstrap painted after the shared marker changed');
 });
 writeFileSync(resolve(evidence,'cold-verification.json'),JSON.stringify({sourceCommit:'3f8756e820dda2a8d8c473c639f231f4b26bb9e0',checks,browserErrors,realAuth:false,cloudChanges:0,ok:checks.every(c=>c.passed)},null,2));process.exitCode=checks.every(c=>c.passed)?0:1;
}finally{await Promise.allSettled(contexts.map(c=>c.close()));await browser?.close();}
