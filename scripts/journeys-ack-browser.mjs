import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {createApp} from '../server/app.mjs';
const {chromium}=await import(resolve(dirname(process.execPath),'../node_modules/playwright/index.mjs'));
const pendingStorage='phorzen-synthetic-journey-pending-v1',results=[];
let browser;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const versions=app=>app.store.state.versions.filter(v=>v.requirementId==='req-w9');
const received=app=>app.store.state.events.filter(e=>e.type==='document.received'&&e.requirementId==='req-w9');
function fullResult(c,versionId){return {practiceId:'p1',taskId:'task-w9',versionId:versionId??'synthetic-unpersisted-version',state:c.type==='review'?'approved':'confirmed'};}
function operation(c){return {version:1,actorId:c.actorId,key:c.key};}
async function scenario(name,body,{review=false}={}){
 const dir=mkdtempSync(join(tmpdir(),'phorzen-ack-fault-')),app=createApp({slice:'journeys',statePath:join(dir,'synthetic-state.json')});
 await new Promise((ok,no)=>{app.server.once('error',no);app.server.listen(0,'127.0.0.1',ok);});
 const origin=`http://127.0.0.1:${app.server.address().port}`;let context;const posts=[],errors=[],policy={post:'empty',recovery:'valid',change:null},recoveryRequests=[];
 try{
  let reviewVersion;
  if(review){const saved=app.store.command({actorId:'client-avery',key:'seed-review-upload',type:'upload',requirementId:'req-w9',source:'portal',fileName:'synthetic-ack-review.txt',receivedAt:new Date(Date.now()-1000).toISOString(),syntheticContent:'SYNTHETIC exact review acknowledgement fixture'});reviewVersion=saved.result.versionId;}
  context=await browser.newContext({acceptDownloads:false,viewport:{width:1280,height:900}});
  await context.route('**/*',route=>{const url=new URL(route.request().url());return url.origin===origin?route.continue():route.abort('blockedbyclient');});
  const page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/command',async route=>{
   const c=route.request().postDataJSON();posts.push(structuredClone(c));
   if(policy.post==='pass')return route.continue();
   if(policy.post==='empty')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true})});
   if(policy.post==='strip-committed'||policy.post==='wrong-committed'){
    const response=await route.fetch(),payload=await response.json();
    if(policy.post==='strip-committed')delete payload.operation;
    else payload.operation={...payload.operation,key:'synthetic-wrong-operation-key'};
    return route.fulfill({response,body:JSON.stringify(payload)});
   }
   const payload={ok:true,replayed:false,operation:operation(c),result:fullResult(c,reviewVersion)};
   if(policy.change)policy.change(payload,c);
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(payload)});
  });
  await page.route('**/api/recovery?*',async route=>{
   const url=new URL(route.request().url()),selector={version:1,actorId:url.searchParams.get('actorId'),key:url.searchParams.get('key')};recoveryRequests.push({...selector});
   if(policy.recovery==='valid')return route.continue();
   let payload;
   if(policy.recovery==='malformed-confirmed')payload={state:'confirmed',operation:selector,result:{}};
   if(policy.recovery==='malformed-unknown')payload={state:'unknown'};
   if(policy.recovery==='wrong-selector')payload={state:'unknown',operation:{...selector,key:'synthetic-wrong-recovery-key'}};
   if(policy.recovery==='unknown-with-result')payload={state:'unknown',operation:selector,result:{practiceId:'p1',state:'confirmed',taskId:'task-w9',versionId:'synthetic-not-saved'}};
   if(policy.recovery==='pending-finalization')payload={state:'pending-finalization',operation:selector};
   return route.fulfill({status:200,contentType:'application/json',body:policy.recovery==='malformed-json'?'{invalid json':JSON.stringify(payload)});
  });
  const main=page.locator('#workspace'),dialog=page.locator('#action-dialog');
  async function ready(){await page.locator('#identity:not([disabled])').waitFor();await main.locator('h2').first().waitFor();}
  async function pending(actor=review?'staff-maya':'client-avery'){return page.evaluate(({key,actor})=>JSON.parse(sessionStorage.getItem(key)||'{}')[actor],{key:pendingStorage,actor});}
  async function begin(){
   await page.goto(origin);await ready();
   if(review){await Promise.all([page.waitForResponse(r=>r.url().includes('/api/workspace?')&&new URL(r.url()).searchParams.get('actorId')==='staff-maya'),page.locator('#identity').selectOption('staff-maya')]);await ready();await Promise.all([page.waitForResponse(r=>r.url().includes('/api/workspace?')),page.getByRole('navigation').getByRole('button',{name:'Documents',exact:true}).click()]);await ready();}
   const article=main.locator('article').filter({has:page.getByRole('heading',{name:'Current W-9',exact:true})});await article.getByRole('button',{name:review?'Approve this exact version':'Add synthetic document',exact:true}).click();await dialog.waitFor({state:'visible'});
   if(!review){await dialog.getByLabel('Synthetic sample text only').fill(`SYNTHETIC retained acknowledgement fixture: ${name}`);await dialog.getByLabel('Actual sample receipt time (explicit UTC ISO)').fill(new Date(Date.now()-1000).toISOString());}
   await dialog.getByRole('button',{name:'Confirm local action',exact:true}).click();
  }
  async function uncertain(){await dialog.getByRole('alert').filter({hasText:/uncertain/i}).waitFor();assert(await dialog.isVisible(),'Ambiguity must not close the form');assert.notEqual(await page.locator('#status').innerText(),'The local action is confirmed.');const retained=await pending();assert(retained,'Pending operation must remain');assert.equal(retained.acknowledgementVersion,1);assert.deepEqual(retained.command,posts[0]);if(!review)assert((await dialog.getByLabel('Synthetic sample text only').inputValue()).includes('SYNTHETIC retained acknowledgement fixture'));return retained;}
  async function cancel(){await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await dialog.waitFor({state:'hidden'});}
  async function retry(){await page.getByRole('button',{name:'Recover then retry same command',exact:true}).click();}
  async function succeeded(){await page.locator('#status').filter({hasText:/^(?:The local action is confirmed\.|Original command confirmed with the same operation key\.|Persisted action confirmed; no duplicate command was sent\.|Existing saved action confirmed\.)$/}).waitFor();assert.equal(await pending(),undefined);}
  await body({app,page,dialog,policy,posts,recoveryRequests,reviewVersion,ready,pending,begin,uncertain,cancel,retry,succeeded});
  assert.deepEqual(errors,[]);
  results.push({name,ok:true,postCount:posts.length,uniqueOperationKeys:new Set(posts.map(c=>c.key)).size,payloadHashes:posts.map(digest),versions:versions(app).length,receiptEvents:received(app).length,externalRequestsBlocked:true,ephemeralState:true,ephemeralBrowserContext:true});
 }catch(error){error.message=`${name}: ${error.message}`;throw error;}
 finally{if(context)await context.close();app.server.closeAllConnections();await new Promise(ok=>app.server.close(ok));rmSync(dir,{recursive:true,force:true});}
}
try{
 browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--disable-default-apps','--disable-features=MediaRouter,OptimizationHints']});
 await scenario('empty 200 without write retains form and reload command; explicit validated-unknown retry saves once',async c=>{
  await c.begin();const retained=await c.uncertain();assert.equal(versions(c.app).length,0);assert.equal(c.posts.length,1);await c.page.reload();await c.ready();assert.deepEqual((await c.pending()).command,retained.command);assert.equal(c.posts.length,1);
  c.policy.post='pass';await c.retry();await c.succeeded();assert.equal(c.posts.length,2);assert.deepEqual(c.posts[1],c.posts[0]);assert.equal(versions(c.app).length,1);assert.equal(received(c.app).length,1);
 });
 for(const mode of ['strip-committed','wrong-committed'])await scenario(`${mode} confirms only through matching persisted recovery without repost`,async c=>{
  c.policy.post=mode;await c.begin();await c.dialog.waitFor({state:'hidden'});await c.succeeded();assert.equal(c.posts.length,1);assert(c.recoveryRequests.length>=1);assert.equal(versions(c.app).length,1);assert.equal(received(c.app).length,1);
 });
 const corruptions=[
  ['wrong actor',p=>{p.operation.actorId='client-other';}],
  ['wrong operation key',p=>{p.operation.key='synthetic-wrong-ack-key';}],
  ['wrong acknowledgement version',p=>{p.operation.version=2;}],
  ['wrong practice in otherwise typed result',p=>{p.result.practiceId='p2';}],
 ];
 for(const [name,change]of corruptions)await scenario(`${name} never confirms an unwritten command or blindly reposts`,async c=>{
  c.policy.post='wrong';c.policy.change=change;await c.begin();await c.uncertain();assert.equal(c.posts.length,1);assert.equal(versions(c.app).length,0);await c.cancel();c.policy.post='pass';await c.retry();await c.succeeded();assert.deepEqual(c.posts[1],c.posts[0]);assert.equal(versions(c.app).length,1);
 });
 await scenario('typed review response with wrong exact version is uncertain despite matching operation selector',async c=>{
  c.policy.post='wrong';c.policy.change=p=>{p.result.versionId='version-license-1';};await c.begin();await c.uncertain();assert.equal(c.app.store.state.versions.find(v=>v.id===c.reviewVersion).status,'pending');assert.equal(c.posts.length,1);await c.cancel();c.policy.post='pass';await c.retry();await c.succeeded();assert.deepEqual(c.posts[1],c.posts[0]);assert.equal(c.app.store.state.versions.find(v=>v.id===c.reviewVersion).status,'approved');assert.equal(c.app.store.state.events.filter(e=>e.type==='document.reviewed'&&e.requirementId==='req-w9').length,1);
 },{review:true});
 for(const mode of ['malformed-confirmed','malformed-unknown','wrong-selector','unknown-with-result','malformed-json','pending-finalization'])await scenario(`${mode} recovery retains operation and blocks retry until validated unknown`,async c=>{
  c.policy.recovery=mode;await c.begin();const retained=await c.uncertain();await c.cancel();await c.page.getByRole('button',{name:'Check saved action',exact:true}).click();await c.page.locator('#identity:not([disabled])').waitFor();assert.deepEqual((await c.pending()).command,retained.command);await c.retry();await c.page.locator('#identity:not([disabled])').waitFor();assert.equal(c.posts.length,1);assert.equal(versions(c.app).length,0);assert.deepEqual((await c.pending()).command,retained.command);
  c.policy.recovery='valid';c.policy.post='pass';await c.retry();await c.succeeded();assert.equal(c.posts.length,2);assert.deepEqual(c.posts[1],c.posts[0]);assert.equal(versions(c.app).length,1);assert.equal(received(c.app).length,1);
 });
 console.log(JSON.stringify({at:new Date().toISOString(),ok:true,browser:'Google Chrome',cases:results.length,results,existingProducerStateUsed:false,held4792Used:false,ephemeralProfile:true,syntheticOnly:true,scope:'Acknowledgement fault injection only; no production or visual approval.'},null,2));
}catch(error){process.stderr.write(JSON.stringify({ok:false,completed:results,error:String(error),stack:error.stack},null,2)+'\n');throw error;}
finally{if(browser)await browser.close();}
