import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {ProtocolDatabase,token,jwk,subjects,input as baseInput} from './staging-fixture.mjs';
import {createHostedComposition} from '../../staging-hosted/composition.mjs';
import {databaseTarget,poolOptions} from '../../staging-hosted/pg-provider.mjs';
import {sessionSql} from '../../staging-hosted/session-lookup.mjs';
import {sql} from '../../staging/postgres-store.mjs';
import {serviceOrigin} from '../../staging-hosted/http.mjs';
import {syntheticAuthEmails} from '../../staging-hosted/auth-provider.mjs';
import {digest} from '../../staging/config.mjs';
const publishableKey='sb_publishable_SYNTHETIC_PUBLIC_KEY_1234',serverKey='sb_'+'secret_'+'SYNTHETIC_SERVER_ONLY_12345';
export async function hostedFixture(options={}){
 const db=new ProtocolDatabase(),sessions=new Set(),bytes=new Map(),http=[],authQueries=[],poolOptionsSeen=[],closed=[];
 let now=Date.parse('2026-10-28T12:00:00Z');const flags={privateBucket:true,functionReady:true,revokeAfterLock:null,failNextPut:false,failAfterObjectSave:false,advanceDuringPut:0,onPut:null};
 db.projectRef=databaseTarget.projectRef;db.sentinel={project_ref:databaseTarget.projectRef,environment_id:databaseTarget.environmentId,vercel_project_id:databaseTarget.vercelProjectId};db.row.payload.bindings.find(b=>b.subject===subjects.noah).practiceIds=['p1','p2'];
 const ids=Object.fromEntries(['client','staff','noah','admin'].map(role=>[role,randomUUID()]));
 const clock={now:()=>new Date(now).toISOString(),digest};
 const jwt=role=>{sessions.add(`${subjects[role]}:${ids[role]}`);return token(role,{iss:serviceOrigin+'/auth/v1',session_id:ids[role],iat:Math.floor(now/1000)-1,exp:Math.floor(now/1000)+3600});};
 function makePool(options){poolOptions(options.connectionString);poolOptionsSeen.push(options.poolSize);const authPool=options.poolSize===1;
  if(!authPool)return {kind:'postgres',projectRef:databaseTarget.projectRef,probe:async()=>({ready:true}),close:async()=>closed.push('data'),async connect(){const c=await db.connect();return {...c,async query(text,params){const r=await c.query(text,params);if(text===sql.lock&&flags.revokeAfterLock){sessions.delete(`${subjects[flags.revokeAfterLock]}:${ids[flags.revokeAfterLock]}`);flags.revokeAfterLock=null;}return r;}};}};
  let tail=Promise.resolve();return {kind:'postgres',projectRef:databaseTarget.projectRef,close:async()=>closed.push('auth'),async connect(){let release;const prior=tail;tail=new Promise(resolve=>{release=resolve;});await prior;let claimed;
   return {release(){release();},async query(text,params=[]){authQueries.push({text,params});if(text===sessionSql.sentinel)return {rows:[db.sentinel]};if(text===sessionSql.claims){claimed=params[0];assert.equal(JSON.parse(params[1]).sub,claimed);return {rows:[]};}if(text===sessionSql.active)return {rows:[{active:claimed===params[0]&&sessions.has(`${params[0]}:${params[1]}`)}]};if(text===sessionSql.metadata)return {rows:[{ready:flags.functionReady}]};assert.ok([sessionSql.begin,sessionSql.commit,sessionSql.rollback,sessionSql.timeout].includes(text));return {rows:[]};}};
  }};
 }
 const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
 const fetchImpl=async(url,options)=>{
  const u=new URL(url);assert.equal(u.origin,serviceOrigin);assert.equal(options.redirect,'error');http.push({path:u.pathname,method:options.method});
  if(u.pathname==='/auth/v1/.well-known/jwks.json'){assert.equal(options.headers.apikey,publishableKey);return json({keys:[jwk]});}
  if(u.pathname==='/auth/v1/token'){assert.equal(options.headers.apikey,publishableKey);const body=JSON.parse(options.body),index=syntheticAuthEmails.indexOf(body.email);if(index<0||body.password!=='SYNTHETIC-auth-only')return json({},400);return json({access_token:jwt(['client','staff','noah','admin'][index]),token_type:'bearer',refresh_token:'SYNTHETIC-unused'});}
  if(u.pathname==='/auth/v1/logout'){const t=options.headers.Authorization.slice(7),claims=JSON.parse(Buffer.from(t.split('.')[1],'base64url'));sessions.delete(`${claims.sub}:${claims.session_id}`);return new Response(null,{status:204});}
  assert.equal(options.headers.apikey,serverKey);assert.equal(options.headers.Authorization,undefined);
  if(u.pathname==='/storage/v1/bucket/portal-staging-private')return json({id:'portal-staging-private',public:!flags.privateBucket,file_size_limit:20000,allowed_mime_types:['text/plain']});
  if(u.pathname.startsWith('/storage/v1/object/authenticated/portal-staging-private/')){const key=u.pathname.split('/portal-staging-private/')[1];return bytes.has(key)?new Response(bytes.get(key),{headers:{'Content-Type':'text/plain'}}):json({},404);}
  if(u.pathname.startsWith('/storage/v1/object/portal-staging-private/')&&options.method==='POST'){
   assert.equal(options.headers['x-upsert'],'false');if(flags.advanceDuringPut){now+=flags.advanceDuringPut*1000;flags.advanceDuringPut=0;}const key=u.pathname.split('/portal-staging-private/')[1];if(flags.failNextPut){flags.failNextPut=false;throw Error('SYNTHETIC upload failure');}if(bytes.has(key))return json({},409);bytes.set(key,new Uint8Array(options.body));if(flags.onPut){const action=flags.onPut;flags.onPut=null;await action();}if(flags.failAfterObjectSave){flags.failAfterObjectSave=false;throw Error('SYNTHETIC lost object acknowledgement');}return json({},201);
  }
  throw Error('Unexpected synthetic provider endpoint');
 };
 const input={...baseInput,projectRef:databaseTarget.projectRef,environmentId:databaseTarget.environmentId,vercelProjectId:databaseTarget.vercelProjectId,supabaseOrigin:serviceOrigin,issuer:serviceOrigin+'/auth/v1'},verifiedTargets=[{verified:true,verificationReference:'SYNTHETIC hosted composition fixture',projectRef:input.projectRef,environmentId:input.environmentId,vercelProjectId:input.vercelProjectId,origin:input.origin}];
 const settings={PORTAL_DATABASE_URL:`postgresql:${'//'}${databaseTarget.role}.${databaseTarget.projectRef}:SYNTHETIC_PASSWORD@${databaseTarget.host}:6543/postgres`,PORTAL_SUPABASE_PUBLISHABLE_KEY:publishableKey,PORTAL_SUPABASE_SERVER_SECRET:serverKey};
 const app=await createHostedComposition({input,verifiedTargets,readSetting:key=>settings[key],makePool,fetchImpl,clock,deadlines:options.deadlines});
 const access=Object.fromEntries(['client','staff','admin','noah'].map(role=>[role,jwt(role)]));
 const call=async(path,{role='client',method='GET',data,raw,headers={}}={})=>app.fetch(new Request(new URL(path,input.origin),{method,headers:{Authorization:`Bearer ${access[role]}`,origin:input.origin,...(data!==undefined?{'Content-Type':'application/json'}:{}),...headers},...(data!==undefined?{body:JSON.stringify(data)}:raw!==undefined?{body:raw}:{})}));
 const metadata=(key='SYNTHETIC-broker-upload',value=Buffer.from('SYNTHETIC hosted private W9'))=>({key,requirementId:'req-w9',synthetic:true,fileName:'synthetic-w9.txt',bytes:value.length,digest:digest(value),contentType:'text/plain',receivedAt:clock.now()});
 return {app,db,bytes,http,sessions,ids,flags,authQueries,poolOptionsSeen,closed,call,access,input,settings,verifiedTargets,makePool,fetchImpl,clock,metadata,advance:seconds=>{now+=seconds*1000;},relogin:role=>{ids[role]=randomUUID();access[role]=jwt(role);}};
}
