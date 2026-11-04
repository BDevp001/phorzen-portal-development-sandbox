// Loopback-only visual QA. All data, identity, SQL and provider HTTP are in-memory fixtures.
// No production/browser credentials, live target or cloud provider is contacted.
import http from 'node:http';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,extname} from 'node:path';
import {execute} from '../build/domain/service.js';
import {hostedFixture} from '../tests/helpers/hosted-services-fixture.mjs';
const root=resolve(new URL('..',import.meta.url).pathname),web=resolve(root,'web');
const port=process.argv.includes('--wf1-fixture')?4312:4311,origin='http://localhost:'+port,f=await hostedFixture();let interruptSupport=process.argv.includes('--wf1-fixture');
const plan=JSON.parse(readFileSync(resolve(root,'../portal-demo-review-plan-20261031.json')));
f.db.row.payload.state=structuredClone(plan.payload.state);f.db.row.payload.uploads=structuredClone(plan.payload.uploads);f.db.row.revision=1;
for(const o of plan.objects)f.bytes.set(o.objectKey,new Uint8Array(Buffer.from(o.bytesBase64,'base64')));
f.advance((Date.now()-Date.parse(f.clock.now()))/1000);
if(process.argv.includes('--correction-fixture')){let serial=0;const run=(actorId,type,values)=>{const result=execute(f.db.row.payload.state,{actorId,type,key:'SYN-preview-cd1-'+(++serial),...values},f.clock);f.db.row.payload.state=result.state;f.db.row.revision++;return result;};run('staff-maya','request',{requirementId:'req-license'});const versionId=run('client-avery','upload',{requirementId:'req-license',source:'portal',fileName:'synthetic-required-license.txt',syntheticContent:'SYNTHETIC requested updated license',receivedAt:f.clock.now()}).result.versionId;run('staff-maya','review',{requirementId:'req-license',versionId,decision:'returned',reason:'SYNTHETIC required updated copy'});console.log('CD1 fixture: actual request/upload/return; earlier approved license remains valid.');}

const server=http.createServer(async(req,res)=>{try{
 if(!['localhost:'+port,'127.0.0.1:'+port].includes(req.headers.host)){res.writeHead(403).end();return;}
 const u=new URL(req.url,origin);
 if(u.pathname.startsWith('/api/')){
  f.advance(Math.max(0,(Date.now()-Date.parse(f.clock.now()))/1000));
  const chunks=[];for await(const c of req)chunks.push(c);
  const headers=new Headers(req.headers);if(headers.has('origin'))headers.set('origin',f.input.origin);headers.delete('host');
  const response=await f.app.fetch(new Request(new URL(req.url,f.input.origin),{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})}));
  const out=Object.fromEntries(response.headers);delete out['set-cookie'];const cookies=response.headers.getSetCookie();if(cookies.length)out['set-cookie']=cookies;
  let bytes=Buffer.from(await response.arrayBuffer());
  if((out['content-type']??'').includes('application/json')){const data=JSON.parse(bytes);if(data.upload?.url){const target=new URL(data.upload.url);if(target.origin!==f.input.origin)throw Error('Unexpected fixture upload origin');data.upload.url=origin+target.pathname+target.search;}bytes=Buffer.from(JSON.stringify(data));}
  if(interruptSupport&&u.pathname==='/api/command'&&JSON.parse(Buffer.concat(chunks).toString()).type==='support.open'&&response.ok){interruptSupport=false;bytes=Buffer.from('{}');console.log('WF1 fixture committed first support command, then returned incomplete acknowledgement.');}
  out['cache-control']='no-store';res.writeHead(response.status,out);res.end(bytes);return;
 }
 const p=resolve(web,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));
 if(!p.startsWith(web+'/')||!existsSync(p)){res.writeHead(404).end();return;}
 res.writeHead(200,{'Content-Type':({'.html':'text/html','.mjs':'text/javascript','.css':'text/css','.woff2':'font/woff2','.png':'image/png','.webp':'image/webp'})[extname(p)]??'application/octet-stream','Cache-Control':'no-store'});res.end(readFileSync(p));
}catch(error){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:false,code:'LOCAL_FIXTURE_ERROR'}));console.error(error.message);}});
server.listen(port,'127.0.0.1',()=>console.log('Synthetic fixture preview: '+origin));
process.on('SIGINT',()=>{server.close();f.app.close().finally(()=>process.exit(0));});
