import { AdapterError } from './config.mjs';
import {unconfiguredHealth} from './health.mjs';

const headers={
  'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"
};
const json=(status,body,extra={})=>new Response(JSON.stringify(body),{status,headers:{...headers,...extra}});
async function body(request){
  if(request.headers.get('content-type')!=='application/json')throw new AdapterError('JSON_REQUIRED',415);
  const reader=request.body?.getReader();if(!reader)throw new AdapterError('INVALID_JSON',400);
  const chunks=[];let bytes=0;
  try{while(true){const r=await reader.read();if(r.done)break;bytes+=r.value.byteLength;if(bytes>40000){await reader.cancel();throw new AdapterError('COMMAND_TOO_LARGE',413);}chunks.push(r.value);}}finally{reader.releaseLock();}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new AdapterError('INVALID_JSON',400);}
}
export const unavailable=()=>json(503,{...unconfiguredHealth(),confirmed:false});

/** Fetch-compatible Vercel Node handler. No listener, timers, synthetic auth,
 * schema creation or external delivery is installed at import/startup.
 */
export function createHandler({config,identity,store,storage,sessions,health,uploadBroker}){
  return async request=>{
    try{
      const url=new URL(request.url);
      if(url.origin!==config.origin)throw new AdapterError('ORIGIN_MISMATCH',403);
      if(['POST','PUT'].includes(request.method)&&request.headers.get('origin')!==config.origin)throw new AdapterError('ORIGIN_MISMATCH',403);
      if(request.method==='GET'&&url.pathname==='/api/health'){const h=health?await health():unconfiguredHealth();return json(h.ready?200:503,h);}
      if(request.method==='POST'&&url.pathname==='/api/auth/sign-in'){
        if(!sessions)throw new AdapterError('AUTH_SIGN_IN_UNCONFIGURED');
        const result=await sessions.signIn(request,await body(request));return json(200,result.body,{'Set-Cookie':result.cookie});
      }
      if(request.method==='POST'&&url.pathname==='/api/auth/sign-out'){
        if(!sessions)throw new AdapterError('AUTH_SIGN_OUT_UNCONFIGURED');const result=await sessions.signOut(request);return json(result.status??200,result.body,{'Set-Cookie':result.cookie});
      }
      const principal=await identity(request);
      if(url.searchParams.has('actorId'))throw new AdapterError('CALLER_IDENTITY_DISABLED',403);
      if(request.method==='PUT'&&/^\/api\/storage\/upload\/[0-9a-f-]{36}$/i.test(url.pathname)){
        if(!uploadBroker||url.search)throw new AdapterError('UPLOAD_BROKER_UNAVAILABLE',404);
        return json(200,await uploadBroker.receive(principal,request,{intentId:url.pathname.split('/').at(-1)}));
      }
      if(request.method==='GET'&&url.pathname==='/api/storage/download'){
        const object=await storage.download(principal,{versionId:url.searchParams.get('versionId')});
        return new Response(object.bytes,{headers:{...headers,'Content-Type':object.contentType,'Content-Disposition':`attachment; filename="${object.fileName}"`}});
      }
      if(request.method==='GET'){
        const route={'/api/bootstrap':'bootstrap','/api/session':'session','/api/workspace':'workspace','/api/view':'view','/api/document-interactions':'feedback','/api/recovery':'recovery','/api/action':'action','/api/staff-directory':'directory'}[url.pathname];
        if(!route)throw new AdapterError('UNKNOWN_ROUTE',404);
        return json(200,await store.read(principal,{kind:route,practiceId:url.searchParams.get('practiceId')??undefined,screen:url.searchParams.get('screen')??undefined,key:url.searchParams.get('key')??undefined,after:url.searchParams.get('after')??undefined,limit:url.searchParams.has('limit')?Number(url.searchParams.get('limit')):undefined,threadId:url.searchParams.get('threadId')??undefined,linkId:url.searchParams.get('linkId')??undefined}));
      }
      if(request.method==='POST'){
        if(!['/api/command','/api/storage/intents','/api/storage/verify','/api/storage/finalize'].includes(url.pathname))throw new AdapterError('UNKNOWN_ROUTE',404);
        const input=await body(request);
        if(url.pathname==='/api/command')return json(200,await store.command(principal,input));
        if(!storage)throw new AdapterError('PRIVATE_STORAGE_UNCONFIGURED');
        return json(200,await (url.pathname==='/api/storage/intents'?storage.prepare(principal,input):url.pathname==='/api/storage/finalize'?storage.finalize(principal,input??{}):storage.verify(principal,input??{})));
      }
      throw new AdapterError('METHOD_NOT_ALLOWED',405);
    }catch(error){
      if(error?.name==='DomainError')return json(['FORBIDDEN','UNAUTHORIZED'].includes(error.code)?403:400,{ok:false,code:error.code,confirmed:false});
      if(error instanceof AdapterError)return json(error.status,{ok:false,code:error.code,confirmed:false});
      return json(503,{ok:false,code:'STAGING_OPERATION_NOT_CONFIRMED',confirmed:false});
    }
  };
}
