import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createHostedRuntime} from '../staging-hosted/runtime.mjs';
import {createHostedComposition} from '../staging-hosted/composition.mjs';
import {createPgProvider,databaseTarget,probeSql} from '../staging-hosted/pg-provider.mjs';
import {sessionSql} from '../staging-hosted/session-lookup.mjs';
import {verifiedRuntimeTarget} from '../staging-hosted/verified-target.mjs';
import {createHealth,unconfiguredHealth} from '../staging/health.mjs';

const origin='https://example.invalid';
function fixture({connectionError,missingSetting}={}){
 const trace={sql:[],http:[],pools:[],releases:[],reads:[],closed:0};
 // Only a public fixture key is retained. No JWT, subject, user, session,
 // binding, practice, initial snapshot or private object is created.
 const {publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk={...publicKey.export({format:'jwk'}),kid:'SYNTHETIC_HEALTH_PUBLIC_ONLY',alg:'ES256',use:'sig'};
 class ReadOnlyPool{
  constructor(options){trace.pools.push({max:options.max,tls:options.ssl.rejectUnauthorized,channelBinding:options.enableChannelBinding});}
  on(){} async end(){trace.closed++;}
  async connect(){if(connectionError){const e=Error('SYNTHETIC_PRIVATE_DIAGNOSTIC');e.code=connectionError;throw e;}
   let released=false;return {connection:{stream:{encrypted:true,authorized:true}},release(discard){assert.equal(released,false);released=true;trace.releases.push(!!discard);},async query(text){trace.sql.push(text);
    if(text===probeSql.sentinel||text===sessionSql.sentinel)return {rows:[{project_ref:databaseTarget.projectRef,environment_id:databaseTarget.environmentId,vercel_project_id:databaseTarget.vercelProjectId}],rowCount:1};
    if(text===probeSql.privileges)return {rows:[{correct_role:true,restricted_role:true,no_memberships:true,schema_access:true,can_read:true,scoped_update:true,no_destructive_access:true,rls_enabled:true}],rowCount:1};
    if(text===probeSql.snapshot)return {rows:[],rowCount:0};
    if(text===sessionSql.metadata)return {rows:[{ready:true}],rowCount:1};
    assert.ok([probeSql.begin,probeSql.timeout,probeSql.commit,probeSql.rollback,sessionSql.begin,sessionSql.timeout,sessionSql.commit,sessionSql.rollback].includes(text),'Only the existing read-only provider probes may run');return {rows:[],rowCount:0};
   }};
  }
 }
 const settings={PORTAL_DATABASE_URL:`postgresql:${'//'}${databaseTarget.role}.${databaseTarget.projectRef}:SYNTHETIC_PASSWORD@${databaseTarget.host}:6543/postgres`,PORTAL_SUPABASE_PUBLISHABLE_KEY:'sb_'+'publishable_SYNTHETIC_HEALTH_ONLY',PORTAL_SUPABASE_SERVER_SECRET:'sb_'+'secret_SYNTHETIC_HEALTH_ONLY'};
 const fetchImpl=async(url,options)=>{const u=new URL(url);assert.equal(u.origin,`https:${'//'}${databaseTarget.projectRef}.supabase.co`);assert.equal(options.method??'GET','GET');trace.http.push(u.pathname);
  if(u.pathname==='/auth/v1/.well-known/jwks.json')return Response.json({keys:[jwk]});
  if(u.pathname==='/storage/v1/bucket/portal-staging-private')return Response.json({id:'portal-staging-private',public:false,file_size_limit:20000,allowed_mime_types:['text/plain']});
  throw Error('No sign-in, user creation, object write or other outbound fixture route is installed');
 };
 const target={...verifiedRuntimeTarget,enabled:true,origin,verificationReference:'SYNTHETIC protected metadata',cloudApprovalReference:'SYNTHETIC existing approval',reviewReference:'SYNTHETIC accepted workflow',vercelAuthenticationVerified:true};
 const app=createHostedRuntime({target,readSetting(name){trace.reads.push(name);return name===missingSetting?undefined:settings[name];},compose:options=>createHostedComposition({...options,makePool:options=>createPgProvider({...options,PoolImpl:ReadOnlyPool}),fetchImpl})});
 const request=(path,{method='GET',headers={},data}={})=>app.fetch(new Request(new URL(path,origin),{method,headers:{origin,...headers,...(data?{'content-type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})}));
 return {app,trace,request};
}
test('deferred Auth: native composed provider probes verify foundation without users or an initial snapshot',async()=>{
 const f=fixture();try{const response=await f.request('/api/health'),h=await response.json();assert.equal(response.status,503);assert.equal(h.ready,false);assert.equal(h.productionReady,false);assert.deepEqual(h.databaseValidation,{connected:true,foundationVerified:true,code:'SYNTHETIC_SNAPSHOT_UNCONFIGURED'});assert.deepEqual(h.dependencies,{database:'unconfigured',authentication:'ready',storage:'ready'});assert.equal(h.verificationScope,'provider-readiness-only');assert.equal(h.loginVerification,'not-performed-by-health');assert.equal(h.features.syntheticTextUpload,false);assert.equal(h.features.realDocuments,false);assert.deepEqual(f.trace.pools.map(x=>x.max),[3,1]);assert.ok(f.trace.pools.every(x=>x.tls&&x.channelBinding));assert.ok(f.trace.sql.every(q=>!/^INSERT|^UPDATE|^DELETE|^CREATE|^GRANT|^ALTER/.test(q)));assert.ok(f.trace.http.every(p=>p==='/auth/v1/.well-known/jwks.json'||p==='/storage/v1/bucket/portal-staging-private'));}finally{await f.app.close();assert.equal(f.trace.closed,2);}
});
test('deferred Auth: missing cookie or synthetic identity headers cannot access or mutate any protected route',async()=>{
 const f=fixture();try{for(const [path,method]of [['/api/session','GET'],['/api/workspace','GET'],['/api/storage/download?versionId=SYNTHETIC','GET'],['/api/command','POST'],['/api/storage/intents','POST'],['/api/storage/finalize','POST'],['/api/storage/abandon','POST'],['/api/storage/upload/00000000-0000-4000-8000-000000000000','PUT']]){for(const [headers,code]of [[{},'SESSION_REQUIRED'],[{'x-actor-id':'admin-robin','x-user-id':'SYNTHETIC_NO_SUBJECT','x-practice-id':'p1','x-synthetic-identity':'admin'},'SYNTHETIC_IDENTITY_DISABLED']]){const r=await f.request(path,{method,headers,...(method==='POST'?{data:{actorId:'admin-robin',type:'support.open',practiceId:'p1'}}:{})});assert.equal(r.status,401,path);const body=await r.json();assert.equal(body.code,code);assert.equal(body.confirmed,false);assert.equal(r.headers.get('set-cookie'),null);}}assert.deepEqual(f.trace.sql,[]);assert.deepEqual(f.trace.http,[]);}finally{await f.app.close();}
});
test('deferred Auth: wrong origin is denied before settings or provider construction',async()=>{
 const f=fixture();try{const r=await f.app.fetch(new Request('https://example.invalid.attacker/api/health'));assert.equal(r.status,403);assert.deepEqual(f.trace.reads,[]);assert.deepEqual(f.trace.pools,[]);assert.deepEqual(f.trace.sql,[]);assert.deepEqual(f.trace.http,[]);}finally{await f.app.close();}
});
test('deferred Auth: repeated readiness checks keep the database empty and release each read-only probe',async()=>{
 const f=fixture();try{for(let n=0;n<4;n++){const r=await f.request('/api/health');assert.equal(r.status,503);assert.equal((await r.json()).databaseValidation.foundationVerified,true);}assert.equal(f.trace.releases.length,8);assert.ok(f.trace.releases.every(x=>x===false));assert.equal(f.trace.sql.filter(x=>x===probeSql.snapshot).length,4);assert.equal(f.trace.sql.some(x=>/^INSERT|^UPDATE/.test(x)),false);}finally{await f.app.close();}
});
test('deferred Auth: actual login form stays disabled on nonready provider status without changing authentication',async()=>{
 const f=fixture();try{const h=await(await f.request('/api/health')).json(),code=readFileSync(new URL('../web/portal.mjs',import.meta.url),'utf8'),start=code.indexOf('function loginHealth('),end=code.indexOf('function gauge(');assert.ok(start>0&&end>start);const app={innerHTML:''},context=vm.createContext({state:{health:h},clearClient(){},app,document:{querySelector:()=>null},esc:x=>x,icon:()=>''});vm.runInContext(code.slice(start,end)+"\nlogin();",context);assert.match(app.innerHTML,/type="submit" disabled/);assert.match(app.innerHTML,/Staging setup is incomplete/);assert.doesNotMatch(app.innerHTML,/Staging services configured/);assert.equal(f.trace.http.some(x=>x.includes('/token')),false);}finally{await f.app.close();}
});
test('deferred Auth: DB authentication failure remains unready and exposes only the fixed diagnostic enum',async()=>{
 const f=fixture({connectionError:'28P01'});try{const r=await f.request('/api/health'),h=await r.json();assert.equal(r.status,503);assert.deepEqual(h.databaseValidation,{connected:false,foundationVerified:false,code:'DATABASE_AUTHENTICATION_REJECTED'});assert.equal(h.productionReady,false);assert.equal(h.loginVerification,'not-performed-by-health');assert.doesNotMatch(JSON.stringify(h),/SYNTHETIC_PRIVATE_DIAGNOSTIC|SYNTHETIC_PASSWORD|sb_secret_|sb_publishable_/);}finally{await f.app.close();}
});
test('deferred Auth: missing configuration fails closed without falling back to mock identities or providers',async()=>{
 const f=fixture({missingSetting:'PORTAL_SUPABASE_SERVER_SECRET'});try{const r=await f.request('/api/health'),h=await r.json();assert.equal(r.status,503);assert.equal(h.ready,false);assert.deepEqual(h.databaseValidation,{connected:null,foundationVerified:null,code:null});assert.deepEqual(f.trace.pools,[]);assert.deepEqual(f.trace.sql,[]);assert.deepEqual(f.trace.http,[]);}finally{await f.app.close();}
});
test('health diagnostics reject nonboolean fields, arbitrary codes and extra provider details',async()=>{
 const health=createHealth({config:{},pool:{probe:async()=>({ready:false,connected:'true',foundationVerified:1,code:'SYNTHETIC_PRIVATE_DIAGNOSTIC',password:'SYNTHETIC must not return'})},auth:{},objects:{}}),h=await health();assert.deepEqual(h.databaseValidation,{connected:null,foundationVerified:null,code:null});assert.doesNotMatch(JSON.stringify(h),/SYNTHETIC|password/);assert.equal(h.ready,false);assert.equal(h.productionReady,false);
});
test('health probe errors and timeouts preserve unknown connection outcome without raw diagnostics',async()=>{
 for(const probe of [async()=>{throw Error('SYNTHETIC_PRIVATE_DIAGNOSTIC');},()=>new Promise(()=>{})]){const h=await createHealth({config:{},deadlines:{auth:5},pool:{probe},auth:{},objects:{}})();assert.deepEqual(h.databaseValidation,{connected:null,foundationVerified:null,code:'DATABASE_PROBE_UNAVAILABLE'});assert.doesNotMatch(JSON.stringify(h),/SYNTHETIC_PRIVATE_DIAGNOSTIC/);}
 assert.equal(unconfiguredHealth().loginVerification,'not-performed-by-health');
});

test('native composed health distinguishes transport/server categories without revealing settings or changing readiness',async()=>{
 for(const [driver,expected]of [['ENOTFOUND','DATABASE_DNS_UNAVAILABLE'],['ECONNREFUSED','DATABASE_CONNECTION_REFUSED'],['ECONNRESET','DATABASE_CONNECTION_RESET'],['SELF_SIGNED_CERT_IN_CHAIN','DATABASE_TLS_REJECTED'],['XX000','DATABASE_SERVER_INTERNAL_REJECTION'],['53300','DATABASE_CONNECTION_CAPACITY']]){const f=fixture({connectionError:driver});try{const response=await f.request('/api/health'),h=await response.json();assert.equal(response.status,503);assert.deepEqual(h.databaseValidation,{connected:false,foundationVerified:false,code:expected});assert.equal(h.ready,false);assert.equal(h.productionReady,false);assert.equal(h.loginVerification,'not-performed-by-health');assert.equal(f.trace.sql.length,0);assert.doesNotMatch(JSON.stringify(h),/SYNTHETIC_PRIVATE_DIAGNOSTIC|SYNTHETIC_PASSWORD|sb_secret_|sb_publishable_/);}finally{await f.app.close();}}
});
