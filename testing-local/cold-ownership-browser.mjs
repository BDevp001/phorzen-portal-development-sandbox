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
const root=resolve(new URL('../web',import.meta.url).pathname),evidence=resolve('evidence/auth-settlement/retained-cold');mkdirSync(evidence,{recursive:true});
const sourceFiles=['index.html','integration.css','portal-model.mjs','portal.mjs','session-scope.mjs','internal-model.mjs','internal-workspace.mjs','internal-recovery.mjs','internal.css','command-contract.mjs','acknowledgements.mjs'],sourceHashes=Object.fromEntries(sourceFiles.map(name=>[name,digest(readFileSync(resolve(root,name)))]));
let delayFeedback=false,heldFlavor='success',holdNextHealth=false,releaseHealth=null,healthHeld=null,holdNextAuth=false,releaseAuth=null,authHeld=null,authFlavor='success';
let browser;
async function check(name,run){try{await run();checks.push({name,passed:true});process.stdout.write('PASS '+name+'\n');}catch(error){checks.push({name,passed:false,error:error.message});process.stdout.write('FAIL '+name+' '+error.message+'\n');}}
async function page(role,width=1440,beforeSignIn,beforeNavigation,entryOnly=false){const context=await browser.newContext({viewport:{width,height:960},acceptDownloads:false});contexts.push(context);await context.route('**/*',async route=>{
 const request=route.request(),u=new URL(request.url());if(u.origin!==input.origin){await route.abort('blockedbyclient');return;}
 requests.push({method:request.method(),path:u.pathname});
 if(u.pathname.startsWith('/api/')){
  if(holdNextHealth&&u.pathname==='/api/health'){holdNextHealth=false;healthHeld?.();await new Promise(resolve=>{releaseHealth=resolve;});}
  if(delayFeedback&&u.pathname==='/api/document-interactions')await new Promise(r=>setTimeout(r,650));
  if(slowBootstrap&&u.pathname==='/api/bootstrap')await new Promise(r=>setTimeout(r,400));
  if(u.pathname==='/api/workspace'&&failNextWorkspace){failNextWorkspace=false;await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({ok:false,code:'SYNTHETIC_TRANSIENT_READ_FAILURE'})});return;}
  if(u.pathname==='/api/workspace'&&delayNextWorkspace){delayNextWorkspace=false;await new Promise(r=>setTimeout(r,250));}
  const headers=new Headers(request.headers()),body=request.postDataBuffer();const response=await app.fetch(new Request(u,{method:request.method(),headers,...(!['GET','HEAD'].includes(request.method())?{body:body??Buffer.alloc(0)}:{})}));let output=Buffer.from(await response.arrayBuffer());if(holdNextBootstrap&&u.pathname==='/api/bootstrap'){holdNextBootstrap=false;bootstrapHeld?.();await new Promise(resolve=>{releaseBootstrap=resolve;});if(heldFlavor==='network'){await route.abort('failed');return;}if(heldFlavor==='http503'){await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({ok:false,code:'SYNTHETIC_TRANSIENT_FAILURE'})});return;}if(heldFlavor==='malformed')output=Buffer.from('{');}
  if(holdNextAuth&&u.pathname==='/api/auth/sign-in'){holdNextAuth=false;authHeld?.();await new Promise(resolve=>{releaseAuth=resolve;});if(authFlavor==='malformed')output=Buffer.from('{');}
  if(malformedReview&&u.pathname==='/api/command'&&request.postDataJSON()?.type==='review'&&response.ok){malformedReview=false;output=Buffer.from('{}');}
  if(shortLifetime&&u.pathname==='/api/auth/sign-in'&&response.ok){const b=JSON.parse(output);if(b.client)b.client.validForMs=120;output=Buffer.from(JSON.stringify(b));}
  await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:output});return;
 }
 const path=resolve(root,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));if(!path.startsWith(root+'/')||!existsSync(path)){await route.fulfill({status:404,body:'Unavailable'});return;}
 const types={'.html':'text/html','.mjs':'text/javascript','.css':'text/css','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png'};await route.fulfill({status:200,contentType:types[extname(path)]??'application/octet-stream',body:readFileSync(path)});
 });const p=await context.newPage();p.setDefaultTimeout(10000);p.on('pageerror',error=>browserErrors.push(error.message));if(beforeNavigation)await p.addInitScript(beforeNavigation);await p.goto(input.origin);if(beforeSignIn)await beforeSignIn(context,p);if(entryOnly)return p;await p.getByLabel('Email',{exact:true}).fill(role+'@synthetic.invalid');await p.getByLabel('Password',{exact:true}).fill('synthetic-local-only');await p.getByRole('button',{name:/^Sign in/}).click();await p.getByRole('button',{name:'Sign out',exact:true}).waitFor();return p;}
async function internalNav(p,name){await p.getByRole('navigation',{name:'Internal workspace navigation',exact:true}).getByRole('link',{name,exact:true}).click();await p.getByRole('heading',{name,exact:true,level:1}).waitFor();}

const launchOptions={executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,chromiumSandbox:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--disable-default-apps','--disable-features=MediaRouter,OptimizationHints']};
function suppressAndObserve(suppress,oldRole){
 const add=window.addEventListener;if(suppress){window.addEventListener=function(type,...args){if(!['storage','focus'].includes(type))return add.call(this,type,...args);};globalThis.BroadcastChannel=undefined;}
 globalThis.__privatePaints=[];const selector=oldRole==='client'?'.portal-hero,.portal-provider-report,.portal-detail-grid':'.internal-shell';new MutationObserver(()=>{if(document.querySelector(selector))globalThis.__privatePaints.push(document.body.innerText);}).observe(document,{subtree:true,childList:true});
}
async function sign(p,role){await p.getByLabel('Email',{exact:true}).fill(role+'@synthetic.invalid');await p.getByLabel('Password',{exact:true}).fill('synthetic-local-only');await p.getByRole('button',{name:/^Sign in/}).click();await p.getByRole('button',{name:'Sign out',exact:true}).waitFor();}
async function coldCase({name,initial='client',replacement='noah',flavor='success',delayedHealth=false,newLocal=false}){
 let other;const signed=await page(initial,390,async ctx=>{other=await ctx.newPage();await other.goto(input.origin);await other.getByLabel('Email',{exact:true}).waitFor();}),cold=await signed.context().newPage();cold.setDefaultTimeout(10000);cold.on('pageerror',e=>browserErrors.push(e.message));await cold.addInitScript(({suppress,role,source})=>{(0,eval)('('+source+')')(suppress,role);},{suppress:!newLocal,role:initial,source:suppressAndObserve.toString()});
 const held=new Promise(resolve=>{bootstrapHeld=resolve;});holdNextBootstrap=true;heldFlavor=flavor;let healthPromise;if(delayedHealth){holdNextHealth=true;healthPromise=new Promise(resolve=>{healthHeld=resolve;});}
 const nav=cold.goto(input.origin);await held;if(healthPromise)await healthPromise;await sign(other,replacement);if(newLocal){await cold.getByRole('heading',{name:'Sign in to your portal',exact:true}).waitFor();await sign(cold,'admin');}
 releaseBootstrap();releaseBootstrap=null;await nav;await cold.waitForTimeout(80);const proof=await other.evaluate(async practice=>({actor:(await(await fetch('/api/bootstrap')).json()).actor,status:(await fetch('/api/workspace?practiceId='+practice+'&screen=tasks')).status}),initial==='client'?'p1':'p2');
 if(!newLocal){await cold.getByRole('heading',{name:'Sign in to your portal',exact:true}).waitFor();if(delayedHealth){assert.equal(await cold.getByRole('button',{name:/^Sign in/}).isDisabled(),true);await cold.getByLabel('Email',{exact:true}).fill('client@synthetic.invalid');releaseHealth();releaseHealth=null;await cold.waitForFunction(()=>!document.querySelector('#sign-in button').disabled);assert.equal(await cold.getByLabel('Email',{exact:true}).inputValue(),'client@synthetic.invalid');}else assert.equal(await cold.getByRole('button',{name:/^Sign in/}).isEnabled(),true);}else{await cold.getByRole('navigation',{name:'Internal workspace navigation'}).waitFor();assert.match(await cold.locator('body').innerText(),/Robin/);}
 const observed=await cold.evaluate(()=>({body:document.body.innerText,privatePaints:globalThis.__privatePaints}));assert.equal(observed.privatePaints.length,0);if(!newLocal)assert.equal(await cold.locator('.portal-hero,.portal-provider-report,.portal-detail-grid,.internal-shell').count(),0);assert.equal(proof.actor.id,newLocal?'admin-robin':replacement==='noah'?'staff-noah':'client-avery');if(!newLocal)assert.equal(proof.status,403);writeFileSync(resolve(evidence,name+'.json'),JSON.stringify({proof,observed,usable:true},null,2));await cold.screenshot({path:resolve(evidence,name+'.png'),fullPage:false});
}
async function authCase(flavor){
 let other;const q=await page('client',390,async ctx=>{other=await ctx.newPage();await other.goto(input.origin);await other.getByLabel('Email',{exact:true}).waitFor();},()=>{globalThis.__privatePaints=[];new MutationObserver(()=>{if(document.querySelector('.portal-hero,.portal-provider-report,.portal-detail-grid'))globalThis.__privatePaints.push(document.body.innerText);}).observe(document,{subtree:true,childList:true});},true);
 const held=new Promise(resolve=>{authHeld=resolve;});holdNextAuth=true;authFlavor=flavor;await q.getByLabel('Email',{exact:true}).fill('client@synthetic.invalid');await q.getByLabel('Password',{exact:true}).fill('synthetic-local-only');await q.getByRole('button',{name:/^Sign in/}).click();await held;await sign(other,'noah');releaseAuth();releaseAuth=null;await q.getByRole('heading',{name:'Sign in to your portal',exact:true}).waitFor();await other.getByRole('heading',{name:'Sign in to your portal',exact:true}).waitFor();await q.waitForTimeout(80);assert.equal(await q.getByRole('button',{name:/^Sign in/}).isEnabled(),true);assert.equal(await other.getByRole('button',{name:/^Sign in/}).isEnabled(),true);const observed=await q.evaluate(()=>({body:document.body.innerText,privatePaints:globalThis.__privatePaints}));assert.equal(observed.privatePaints.length,0);const proof=await other.evaluate(async()=>({actor:(await(await fetch('/api/bootstrap')).json()).actor}));assert.equal(proof.actor.id,'client-avery','Held Set-Cookie really replaced the shared account; no stale UI may ignore its completion');writeFileSync(resolve(evidence,'late-sign-in-'+flavor+'.json'),JSON.stringify({proof,observed,usable:true},null,2));
}
try{browser=await chromium.launch(launchOptions);
 for(const flavor of ['success','http503','malformed','network'])await check('cold changed-scope '+flavor+' rejects before any private paint and leaves usable sign-in',()=>coldCase({name:'cold-'+flavor,flavor}));
 await check('cold internal actor cannot paint after replacement by client',()=>coldCase({name:'cold-internal-to-client',initial:'noah',replacement:'client'}));
 await check('cold invalidation with held health recovers readiness without replacing private-entry fields',()=>coldCase({name:'cold-delayed-health',delayedHealth:true}));
 await check('old cold result cannot clear a newer local admin presentation',()=>coldCase({name:'cold-new-local-admin',newLocal:true}));
 for(const flavor of ['success','malformed'])await check('late '+flavor+' sign-in result announces cookie replacement without private paint or disabled form',()=>authCase(flavor));
 assert.deepEqual(browserErrors,[]);writeFileSync(resolve(evidence,'verification.json'),JSON.stringify({sourceBaselineCommit:'3f8756e820dda2a8d8c473c639f231f4b26bb9e0',sourceHashes,checks,browserErrors,realAuth:false,cloudChanges:0,ok:checks.every(c=>c.passed)},null,2));process.exitCode=checks.every(c=>c.passed)?0:1;
}finally{releaseBootstrap?.();releaseHealth?.();releaseAuth?.();await Promise.allSettled(contexts.map(c=>c.close()));await browser?.close();}
