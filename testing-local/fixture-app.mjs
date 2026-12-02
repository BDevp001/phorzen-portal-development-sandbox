import {sep as pathSeparator} from 'node:path';
import {fileURLToPath} from 'node:url';
// EXCLUDED from deployment. Numeric-loopback HTTP fixture/TLS-termination facade.
// It never installs a synthetic header identity in deployment code: all API
// requests pass through the same signature/session/binding checks as staging.
import {createServer} from 'node:http';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,extname} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createDeployment} from '../staging/deployment.mjs';
import {AdapterError,digest} from '../staging/config.mjs';
import {createLocalClientData} from '../server/local-database.mjs';
import {createLocalStaffData} from '../server/local-staff-data.mjs';
import {ProtocolDatabase,input,registry,authProvider,objectProvider,token,subjects} from '../tests/helpers/staging-fixture.mjs';

export async function createFixtureApp({port=0,database=null,uploadStore=null}={}){
 const db=new ProtocolDatabase(),auth=authProvider(),objects=objectProvider(),sessions=new Map(),bytes=new Map(),caps=new Map();
 objects.remove=async({objectKey})=>{bytes.delete(objectKey);objects.objects.delete(objectKey);return {removed:true};};
 const clock={now:()=>new Date().toISOString(),digest};
 db.row.payload.bindings.find(b=>b.subject===subjects.noah).practiceIds=['p1','p2'];
 db.probe=async()=>({ready:!!db.sentinel&&db.row.payload.version===1});db.diagnosticMode='offline-fixture';
 auth.probe=async()=>({ready:true});objects.probe=async()=>({ready:objects.private});
 auth.signIn=async({email,password})=>{const role={ 'client@synthetic.invalid':'client','staff@synthetic.invalid':'staff','admin@synthetic.invalid':'admin','noah@synthetic.invalid':'noah','supervisor@synthetic.invalid':'supervisor'}[email];if(!role||password!=='synthetic-local-only')return null;const id=randomUUID(),now=Math.floor(Date.now()/1000);sessions.set(id,subjects[role]);return {accessToken:token(role,{session_id:id,iat:now-1,exp:now+300})};};
 auth.checkSession=async({subject,sessionId,issuer})=>({active:sessions.get(sessionId)===subject,subject,sessionId,issuer});
 auth.signOut=async({sessionId})=>({revoked:sessions.delete(sessionId)});
 objects.read=async({objectKey})=>bytes.get(objectKey);
 objects.createUpload=async options=>{const cap=randomUUID();caps.set(cap,{...options,expires:Date.now()+120000});return {...options,projectRef:input.projectRef,private:true,url:`${input.supabaseOrigin}/storage/v1/object/upload/sign/${options.bucket}/${options.objectKey}?token=${cap}`};};
 const clientData=database?createLocalClientData({database,uploadStore,clientSubject:subjects.client}):null;
 const staffData=database?createLocalStaffData({database,uploadStore,staffSubject:subjects.staff,supervisorSubject:subjects.supervisor,adminSubject:subjects.admin}):null;
 const deployed=await createDeployment({input,verifiedTargets:registry,clock,providers:{postgres:async()=>db,auth:async()=>auth,storage:async()=>objects,...(clientData?{clientData:async()=>clientData}:{}),...(staffData?{staffData:async()=>staffData}:{})}});
 const root=resolve(fileURLToPath(new URL('../web',import.meta.url)));let dropUploadResponse=false,malformedAck=false,dropIntentResponse=false,malformedIntent=false,malformedCommand=false;
 const server=createServer(async(req,res)=>{
  const origin=`http://127.0.0.1:${server.address().port}`;
  if(req.headers.host!==new URL(origin).host){res.writeHead(403);res.end();return;}
  const url=new URL(req.url,origin);
  try{
   if(url.pathname.startsWith('/__fixture/upload/')){
    if(req.method!=='PUT'||req.headers.origin!==origin){res.writeHead(403);res.end();return;}
    const cap=caps.get(url.searchParams.get('cap')),key=decodeURIComponent(url.pathname.slice('/__fixture/upload/'.length));
    if(!cap||cap.objectKey!==key||Date.now()>cap.expires||bytes.has(key)){res.writeHead(409);res.end();return;}
    const chunks=[];let size=0;for await(const c of req){size+=c.length;if(size>20000)throw Error('oversize');chunks.push(c);}const b=Buffer.concat(chunks);
    bytes.set(key,new Uint8Array(b));objects.objects.set(key,{projectRef:input.projectRef,private:true,bucket:cap.bucket,objectKey:key,bytes:b.length,digest:digest(b),contentType:'text/plain',validation:'accepted'});
    if(dropUploadResponse){dropUploadResponse=false;req.socket.destroy();return;}res.writeHead(200);res.end('{}');return;
   }
   if(url.pathname.startsWith('/api/')){
    if(req.method==='POST'&&req.headers.origin!==origin){res.writeHead(403);res.end();return;}
    const headers=new Headers();for(const [k,v] of Object.entries(req.headers))if(v!==undefined&&!['host','connection','content-length'].includes(k))headers.set(k,String(v));
    // Only this numeric-loopback fixture emulates TLS termination and rewrites
    // the test cookie name so HTTP Chrome never needs certificate bypass.
    headers.set('origin',input.origin);headers.set('cookie',(headers.get('cookie')??'').replaceAll('fixture_portal_session','__Host-portal_session'));
    const chunks=[];for await(const c of req)chunks.push(c);
    const request=new Request(new URL(url.pathname+url.search,input.origin),{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})});
    if(req.method==='POST'&&url.pathname==='/api/staff-data/practices'){
     const responseHeaders={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"};
     if(request.headers.get('content-type')!=='application/json'){res.writeHead(415,responseHeaders);res.end('{"ok":false,"code":"JSON_REQUIRED","confirmed":false}');return;}
     if(!staffData){res.writeHead(503,responseHeaders);res.end('{"ok":false,"code":"STAFF_DATA_UNAVAILABLE","confirmed":false}');return;}
     const adminRequest=()=>new Request(new URL('/api/staff-directory',input.origin),{headers:new Headers(request.headers)});
     const authorized=await deployed.fetch(adminRequest());
     if(!authorized.ok){const failure=await authorized.arrayBuffer();res.writeHead(authorized.status,Object.fromEntries(authorized.headers));res.end(Buffer.from(failure));return;}
     let inputData;try{const payload=await request.clone().arrayBuffer();if(payload.byteLength>40000)throw new AdapterError('COMMAND_TOO_LARGE',413);inputData=JSON.parse(Buffer.from(payload).toString('utf8'));}catch(error){const status=error.status??400;res.writeHead(status,responseHeaders);res.end(JSON.stringify({ok:false,code:error.code??'INVALID_JSON',confirmed:false}));return;}
     const principal={subject:subjects.admin,async revalidateSession(){const check=await deployed.fetch(adminRequest());if(!check.ok){await check.arrayBuffer();throw new AdapterError('ADMIN_SCOPE_REQUIRED',check.status);}await check.arrayBuffer();}};
     try{const saved=await staffData.createPractice(principal,inputData,{signal:request.signal});res.writeHead(201,responseHeaders);res.end(JSON.stringify({ok:true,...saved}));}
     catch(error){res.writeHead(error.status??503,responseHeaders);res.end(JSON.stringify({ok:false,code:error.code??'STAFF_DATA_UNAVAILABLE',confirmed:false}));}
     return;
    }
    const reply=await deployed.fetch(request);if(dropIntentResponse&&url.pathname==='/api/storage/intents'&&reply.ok){dropIntentResponse=false;await reply.arrayBuffer();req.socket.destroy();return;}const outHeaders=Object.fromEntries(reply.headers);if(outHeaders['set-cookie'])outHeaders['set-cookie']=outHeaders['set-cookie'].replaceAll('__Host-portal_session','fixture_portal_session').replace('; Secure','');
    let body=Buffer.from(await reply.arrayBuffer());
    if(reply.headers.get('content-type')?.startsWith('application/json')){
     const payload=JSON.parse(body.toString());if(url.pathname==='/api/health'){payload.localDatabase=!!database;if(database){payload.clientData=true;payload.clientDataMode='local-postgres';payload.features={...payload.features,clientData:true};}}if(payload.upload?.url){const u=new URL(payload.upload.url);const cap=u.searchParams.get('token');const key=u.pathname.split('/portal-staging-private/')[1];payload.upload.url=`${origin}/__fixture/upload/${encodeURIComponent(key)}?cap=${cap}`;}
     if(malformedAck&&url.pathname==='/api/storage/finalize'&&reply.ok){malformedAck=false;body=Buffer.from('{}');}else if(malformedIntent&&url.pathname==='/api/storage/intents'&&reply.ok){malformedIntent=false;body=Buffer.from('{}');}else if(malformedCommand&&url.pathname==='/api/command'&&reply.ok){malformedCommand=false;body=Buffer.from('{}');}else body=Buffer.from(JSON.stringify(payload));
    }
    res.writeHead(reply.status,outHeaders);res.end(body);return;
   }
   if(req.method!=='GET'){res.writeHead(405);res.end();return;}
   const pathname=url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname);const file=resolve(root,'.'+pathname);
   if(!file.startsWith(root+pathSeparator)||!existsSync(file)){res.writeHead(404);res.end();return;}
   const types={'.html':'text/html','.mjs':'text/javascript','.css':'text/css','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png'};
   res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-store'});res.end(readFileSync(file));
  }catch{res.writeHead(503,{'Content-Type':'application/json'});res.end('{"ok":false,"code":"LOCAL_FIXTURE_FAILURE"}');}
 });
 if(!Number.isInteger(port)||port<0||port>65535)throw new Error('INVALID_LOCAL_FIXTURE_PORT');
 await new Promise((yes,no)=>{server.once('error',no);server.listen(port,'127.0.0.1',yes);});
 return {server,origin:`http://127.0.0.1:${server.address().port}`,db,auth,objects,bytes,...deployed,dropNextIntentResponse(){dropIntentResponse=true;},malformNextIntentAck(){malformedIntent=true;},malformNextCommandAck(){malformedCommand=true;},dropNextUploadResponse(){dropUploadResponse=true;},malformNextFinalizeAck(){malformedAck=true;},async close(){await new Promise(yes=>server.close(yes));}};
}
