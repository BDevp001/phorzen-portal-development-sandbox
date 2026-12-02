// Local PostgreSQL connection pool and local client-data queries. The internal
// preview injects this adapter into the shared handler; hosted requests use
// staging-hosted adapters instead. Connection target is hard-limited to loopback.
import {Pool} from 'pg';
import {randomUUID} from 'node:crypto';
import {AdapterError} from '../staging/config.mjs';
import {buildClientDataResponse} from '../staging/client-data-contract.mjs';

const invalid=()=>{throw new Error('LOCAL_DATABASE_CONFIGURATION_INVALID');};
const clinicId='a1000000-0000-4000-8000-000000000001';
const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const asText=(v,label,max,{optional=false}={})=>{if(optional&&(v===undefined||v===null||v===''))return null;if(typeof v!=='string'||!v.trim()||v.trim().length>max)throw Object.assign(Error('LOCAL_INPUT_INVALID'),{code:'LOCAL_INPUT_INVALID',field:label});return v.trim();};
const asUuid=(v,label)=>{if(typeof v!=='string'||!uuidPattern.test(v))throw Object.assign(Error('LOCAL_INPUT_INVALID'),{code:'LOCAL_INPUT_INVALID',field:label});return v;};
const asSyntheticUuid=(v,label,prefix)=>{const id=asUuid(v,label);if(!id.startsWith(`${prefix}-`))throw Object.assign(Error('LOCAL_INPUT_INVALID'),{code:'LOCAL_INPUT_INVALID',field:label});return id;};
const localUuid=prefix=>`${prefix}-${randomUUID().slice(9)}`;

/** Local-only PostgreSQL pool; hosted code keeps its separate pinned/TLS provider. */
export function createLocalDatabase(env=process.env){
 const host=env.PHORZEN_DB_HOST??'127.0.0.1';
 const port=Number(env.PHORZEN_DB_PORT??5432);
 const database=env.PHORZEN_DB_NAME??'phorzen_portal_local';
 const user=env.PHORZEN_DB_USER??'root';
 const password=env.PHORZEN_DB_PASSWORD;
 // Accept only the named loopback database, so local config cannot target a hosted server.
 if(host!=='127.0.0.1'||port!==5432||database!=='phorzen_portal_local'||user!=='root'||typeof password!=='string'||!password)invalid();
 const pool=new Pool({host,port,database,user,password,max:3,connectionTimeoutMillis:2000,idleTimeoutMillis:10000,query_timeout:5000,allowExitOnIdle:true});
 pool.on('error',()=>{}); // Keep driver errors private; callers receive only fixed local diagnostics.
 return {
  async verify(){
   const result=await pool.query("SELECT current_database() AS database, current_user AS role, (SELECT count(*)::int FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE') AS public_tables");
   if(result.rows.length!==1||result.rows[0].database!==database||result.rows[0].role!==user)invalid();
   return {connected:true,database,role:user,publicTables:result.rows[0].public_tables};
  },
  query:(text,values)=>pool.query(text,values),
  async transaction(operation){
   const client=await pool.connect();
   try{await client.query('BEGIN');const result=await operation((text,values)=>client.query(text,values));await client.query('COMMIT');return result;}
   catch(error){try{await client.query('ROLLBACK');}catch{}throw error;}
   finally{client.release();}
  },
   async readSyntheticClientSection({section='overview',recordId}={}){
    const sections=new Set(['overview','providers','provider','applications','application','documents','activity','support']);
    if(!sections.has(section))throw Object.assign(Error('CLIENT_DATA_SECTION_INVALID'),{code:'CLIENT_DATA_SECTION_INVALID'});
    if(['provider','application'].includes(section))recordId=asUuid(recordId,'id');
   const profile=await pool.query("SELECT id,company_name,full_name,role FROM public.profiles WHERE id=$1 AND role::text='client'",[clinicId]);
   if(profile.rowCount!==1)throw Object.assign(Error('LOCAL_DEMO_CLIENT_PROFILE_UNAVAILABLE'),{code:'LOCAL_DEMO_CLIENT_PROFILE_UNAVAILABLE'});
   const read=(sql,values=[clinicId])=>pool.query(sql,values).then(result=>result.rows);
    const data={providers:[],enrollments:[],documents:[],statusEvents:[],notifications:[],emailLogs:[],payerFollowups:[],supportTickets:[],payers:[],plans:[],states:[]};
    const providersSql='SELECT id,full_name,specialty,email,phone FROM public.providers WHERE client_id=$1';
    const enrollmentsSql='SELECT id,provider_id,insurance_id,plan_id,state_id,status::text AS status,network_participation,submitted_at,updated_at FROM public.client_insurances WHERE client_id=$1';
    if(['overview','providers','activity'].includes(section)){
     [data.providers,data.enrollments,data.documents,data.statusEvents,data.payerFollowups]=await Promise.all([
      read(providersSql),read(enrollmentsSql),
      read('SELECT id,document_name,status::text AS status,is_required,staff_note,provider_id,file_path,updated_at FROM public.documents WHERE client_id=$1 ORDER BY document_name'),
      read('SELECT id,client_insurance_id,provider_id,from_status,to_status,network_participation,source,note,created_at FROM public.insurance_status_events WHERE client_id=$1 ORDER BY created_at DESC'),
      read('SELECT id,client_insurance_id,payer_id,representative_name,outcome,notes,payer_reference_id,created_at FROM public.payer_followups WHERE client_id=$1 ORDER BY created_at DESC')
     ]);
     if(section==='overview') [data.notifications,data.emailLogs]=await Promise.all([
      read('SELECT id,type,title,message,read,created_at FROM public.notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 20'),
      read("SELECT id,subject,status,created_at FROM public.email_log WHERE target_user_id=$1 AND status='demo_only' ORDER BY created_at DESC LIMIT 20")
     ]);
     if(section==='activity') [data.notifications,data.emailLogs]=await Promise.all([
      read('SELECT id,type,title,message,read,created_at FROM public.notifications WHERE user_id=$1 ORDER BY created_at DESC'),
      read("SELECT id,subject,status,created_at FROM public.email_log WHERE target_user_id=$1 AND status='demo_only' ORDER BY created_at DESC")
     ]);
    }else if(section==='provider'){
     data.providers=await read(`${providersSql} AND id=$2 ORDER BY full_name`,[clinicId,recordId]);
     data.enrollments=await read(`${enrollmentsSql} AND provider_id=$2 ORDER BY insurance_id`,[clinicId,recordId]);
     [data.documents,data.statusEvents,data.payerFollowups]=await Promise.all([
      read('SELECT id,document_name,status::text AS status,is_required,staff_note,provider_id,file_path,updated_at FROM public.documents WHERE client_id=$1 AND provider_id=$2 ORDER BY document_name',[clinicId,recordId]),
      read('SELECT id,client_insurance_id,provider_id,from_status,to_status,network_participation,source,note,created_at FROM public.insurance_status_events WHERE client_id=$1 AND provider_id=$2 ORDER BY created_at DESC',[clinicId,recordId]),
      read('SELECT id,client_insurance_id,payer_id,representative_name,outcome,notes,payer_reference_id,created_at FROM public.payer_followups WHERE client_id=$1 AND client_insurance_id IN (SELECT id FROM public.client_insurances WHERE client_id=$1 AND provider_id=$2) ORDER BY created_at DESC',[clinicId,recordId])
     ]);
    }else if(section==='applications'||section==='application'){
     data.enrollments=section==='application'?await read(`${enrollmentsSql} AND id=$2`,[clinicId,recordId]):await read(enrollmentsSql);
     const appIds=data.enrollments.map(row=>row.id),providerIds=[...new Set(data.enrollments.map(row=>row.provider_id))];
     if(providerIds.length){data.providers=await read('SELECT id,full_name,specialty,email,phone FROM public.providers WHERE client_id=$1 AND id=ANY($2::uuid[]) ORDER BY full_name',[clinicId,providerIds]);data.documents=await read('SELECT id,document_name,status::text AS status,is_required,staff_note,provider_id,file_path,updated_at FROM public.documents WHERE client_id=$1 AND provider_id=ANY($2::uuid[]) ORDER BY document_name',[clinicId,providerIds]);}
     if(appIds.length){data.statusEvents=await read('SELECT id,client_insurance_id,provider_id,from_status,to_status,network_participation,source,note,created_at FROM public.insurance_status_events WHERE client_id=$1 AND client_insurance_id=ANY($2::uuid[]) ORDER BY created_at DESC',[clinicId,appIds]);data.payerFollowups=await read('SELECT id,client_insurance_id,payer_id,representative_name,outcome,notes,payer_reference_id,created_at FROM public.payer_followups WHERE client_id=$1 AND client_insurance_id=ANY($2::uuid[]) ORDER BY created_at DESC',[clinicId,appIds]);}
    }else if(section==='documents'){
     [data.providers,data.enrollments,data.documents]=await Promise.all([read(providersSql),read(enrollmentsSql),read('SELECT id,document_name,status::text AS status,is_required,staff_note,provider_id,file_path,updated_at FROM public.documents WHERE client_id=$1 ORDER BY updated_at DESC,id')]);
    }else if(section==='support'){
     data.supportTickets=await read('SELECT id,subject,category,description,status,staff_response,last_response_at,created_at,updated_at FROM public.support_tickets WHERE client_id=$1 ORDER BY updated_at DESC');
    }
    const enrollments=data.enrollments;
   const ids=column=>[...new Set(enrollments.map(row=>row[column]).filter(Boolean))];
   const payerIds=ids('insurance_id'),planIds=ids('plan_id'),stateIds=ids('state_id');
    [data.payers,data.plans,data.states]=await Promise.all([
    payerIds.length?read('SELECT id,official_name,type FROM public.insurance_payers WHERE id=ANY($1::uuid[])',[payerIds]):[],
    planIds.length?read('SELECT id,payer_id,name,state_id FROM public.insurance_plans WHERE id=ANY($1::uuid[])',[planIds]):[],
    stateIds.length?read('SELECT id,name FROM public.states WHERE id=ANY($1::uuid[])',[stateIds]):[]
   ]);
    return buildClientDataResponse({profile:profile.rows[0],...data});
  },
  async uploadSyntheticDocument(input,store,{beforeCommit}={}){
   const documentId=asSyntheticUuid(input?.recordId,'recordId','b6000000'),requirementId=input?.requirementId?asSyntheticUuid(input.requirementId,'requirementId','b6000000'):null,name=asText(input?.name,'name',160),providerId=asUuid(input?.providerId,'providerId'),comment=asText(input?.comment,'comment',1000,{optional:true}),content=input?.content;
   if(requirementId&&requirementId!==documentId)throw Object.assign(Error('LOCAL_INPUT_INVALID'),{code:'LOCAL_INPUT_INVALID'});
   if(!/^synthetic-[a-zA-Z0-9_.-]+\.txt$/.test(name)||typeof content!=='string'||!content.startsWith('SYNTHETIC')||content!==content.trim()||Buffer.byteLength(content,'utf8')<1||Buffer.byteLength(content,'utf8')>20000)throw Object.assign(Error('LOCAL_DOCUMENT_INVALID'),{code:'LOCAL_DOCUMENT_INVALID'});
   const id=documentId,filePath=`local-documents/${documentId}.txt`,client=await pool.connect();let stored=false;
   try{
    await client.query('BEGIN');
    const profile=await client.query("SELECT id FROM public.profiles WHERE id=$1 AND role::text='client'",[clinicId]);if(profile.rowCount!==1)throw Object.assign(Error('LOCAL_DEMO_CLIENT_PROFILE_UNAVAILABLE'),{code:'LOCAL_DEMO_CLIENT_PROFILE_UNAVAILABLE'});
    // Keep this as a normal scoped read: provider rows are read-only for the client role,
    // so an explicit row lock would also require an UPDATE policy and hide valid providers.
    const provider=await client.query('SELECT id FROM public.providers WHERE id=$1 AND client_id=$2',[providerId,clinicId]);if(provider.rowCount!==1)throw Object.assign(Error('LOCAL_RELATION_INVALID'),{code:'LOCAL_RELATION_INVALID'});
    const staffNote=comment?`Client upload note: ${comment}`:'Synthetic local upload; no external delivery occurred.';
    if(requirementId){
     // The earlier relation check is advisory. Keep the actual state transition
     // atomic in the conditional UPDATE below; SELECT FOR UPDATE is filtered by
     // PostgreSQL RLS when the local UPDATE policy is absent and looks like a
     // missing document even though the client can read it.
     const required=await client.query("SELECT id,provider_id,file_path,status::text AS status,is_required,staff_note FROM public.documents WHERE id=$1 AND client_id=$2",[requirementId,clinicId]);
     if(!required.rowCount||required.rows[0].provider_id!==providerId||!required.rows[0].is_required)throw Object.assign(Error('LOCAL_RELATION_INVALID'),{code:'LOCAL_RELATION_INVALID'});
     const row=required.rows[0];
     if(row.file_path===filePath&&row.status==='Verification Pending'&&row.staff_note===staffNote){
      stored=await store.write(id,content);if(stored)throw Object.assign(Error('LOCAL_IDEMPOTENCY_CONFLICT'),{code:'LOCAL_IDEMPOTENCY_CONFLICT'});
      if(beforeCommit&&!(await beforeCommit()))throw Object.assign(Error('SESSION_CHANGED'),{code:'SESSION_CHANGED'});
      await client.query('COMMIT');return {id,name:row.document_name,status:row.status,hasFile:true,replayed:true};
     }
     if(row.file_path!==null||row.status!=='Action Required')throw Object.assign(Error('LOCAL_DOCUMENT_NOT_REQUESTED'),{code:'LOCAL_DOCUMENT_NOT_REQUESTED'});
     stored=await store.write(id,content);
     const updated=await client.query("UPDATE public.documents SET file_path=$3,status='Verification Pending',staff_note=$4,updated_at=now() WHERE id=$1 AND client_id=$2 AND provider_id=$5 AND is_required=true AND status::text='Action Required' AND file_path IS NULL RETURNING id,document_name,status::text AS status",[id,clinicId,filePath,staffNote,providerId]);
     if(!updated.rowCount)throw Object.assign(Error('LOCAL_DOCUMENT_NOT_REQUESTED'),{code:'LOCAL_DOCUMENT_NOT_REQUESTED'});
     if(beforeCommit&&!(await beforeCommit()))throw Object.assign(Error('SESSION_CHANGED'),{code:'SESSION_CHANGED'});
     await client.query('COMMIT');return {id,name:updated.rows[0].document_name,status:updated.rows[0].status,hasFile:true,replayed:false};
    }
    stored=await store.write(id,content);
    const inserted=await client.query("INSERT INTO public.documents(id,client_id,provider_id,document_name,file_path,status,staff_note,is_required) VALUES($1,$2,$3,$4,$5,'Verification Pending',$6,false) ON CONFLICT(id) DO NOTHING RETURNING id",[id,clinicId,providerId,name,filePath,staffNote]);
    if(!inserted.rowCount){const prior=await client.query("SELECT id FROM public.documents WHERE id=$1 AND client_id=$2 AND provider_id=$3 AND document_name=$4 AND file_path=$5 AND staff_note=$6 AND status::text='Verification Pending'",[id,clinicId,providerId,name,filePath,staffNote]);if(!prior.rowCount)throw Object.assign(Error('LOCAL_IDEMPOTENCY_CONFLICT'),{code:'LOCAL_IDEMPOTENCY_CONFLICT'});}
    if(beforeCommit&&!(await beforeCommit()))throw Object.assign(Error('SESSION_CHANGED'),{code:'SESSION_CHANGED'});
    await client.query('COMMIT');return {id,name,status:'Verification Pending',hasFile:true};
   }catch(error){try{await client.query('ROLLBACK');}catch{}if(stored)await store.remove(id);throw error;}finally{client.release();}
  },
  async appendSyntheticSupportComment(ticketValue,input,{beforeCommit}={}){
   const ticketId=asUuid(ticketValue,'ticketId'),messageId=asUuid(input?.messageId,'messageId'),comment=asText(input?.comment,'comment',2000);
   const client=await pool.connect();
   try{
    await client.query('BEGIN');
    const profile=await client.query("SELECT id FROM public.profiles WHERE id=$1 AND role::text='client'",[clinicId]);if(profile.rowCount!==1)throw Object.assign(Error('LOCAL_DEMO_CLIENT_PROFILE_UNAVAILABLE'),{code:'LOCAL_DEMO_CLIENT_PROFILE_UNAVAILABLE'});
    const ticket=await client.query('SELECT id,description FROM public.support_tickets WHERE id=$1 AND client_id=$2 FOR UPDATE',[ticketId,clinicId]);if(!ticket.rowCount)throw Object.assign(Error('LOCAL_SUPPORT_TICKET_NOT_FOUND'),{code:'LOCAL_SUPPORT_TICKET_NOT_FOUND'});
    const marker=`[Client comment id=${messageId} at=`;
    if(ticket.rows[0].description.includes(marker)){if(beforeCommit&&!(await beforeCommit()))throw Object.assign(Error('SESSION_CHANGED'),{code:'SESSION_CHANGED'});await client.query('COMMIT');return {ticketId,messageId,replayed:true};}
    const saved=await client.query("UPDATE public.support_tickets SET description=description||E'\\n\\n' || $3 || to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') || ']' || E'\\n' || $4,updated_at=now(),status='open' WHERE id=$1 AND client_id=$2 RETURNING id",[ticketId,clinicId,marker,comment]);
    if(!saved.rowCount)throw Object.assign(Error('LOCAL_SUPPORT_TICKET_NOT_FOUND'),{code:'LOCAL_SUPPORT_TICKET_NOT_FOUND'});
    if(beforeCommit&&!(await beforeCommit()))throw Object.assign(Error('SESSION_CHANGED'),{code:'SESSION_CHANGED'});
    await client.query('COMMIT');return {ticketId,messageId,replayed:false};
   }catch(error){try{await client.query('ROLLBACK');}catch{}throw error;}finally{client.release();}
  },
  async readSyntheticDocument(id,store){
   const documentId=asUuid(id,'id');
   const result=await pool.query('SELECT document_name,file_path FROM public.documents WHERE id=$1 AND client_id=$2',[documentId,clinicId]);
   if(!result.rowCount||result.rows[0].file_path!==`local-documents/${documentId}.txt`)throw Object.assign(Error('LOCAL_RECORD_NOT_FOUND'),{code:'LOCAL_RECORD_NOT_FOUND'});
   return {name:result.rows[0].document_name,content:await store.read(documentId)};
  },
  close:()=>pool.end()
 };
}

/** Local implementation of the same client-data API contract used by hosted.
 * Session ownership is checked by the shared handler; this adapter adds the
 * local synthetic-client scope and maps the shared route onto PostgreSQL.
 */
export function createLocalClientData({database,uploadStore,clientSubject}){
 const fail=(code,status)=>{throw new AdapterError(code,status);};
 const scope=async principal=>{
  if(!database||typeof clientSubject!=='string'||principal?.subject!==clientSubject||typeof principal?.revalidateSession!=='function')fail('CLIENT_SCOPE_REQUIRED',403);
  await principal.revalidateSession();
 };
 const beforeCommit=async principal=>{await principal.revalidateSession();return true;};
 const mapped=async operation=>{
  try{return await operation();}catch(error){
   if(error instanceof AdapterError)throw error;
    const codes={LOCAL_INPUT_INVALID:400,CLIENT_DATA_SECTION_INVALID:400,LOCAL_DOCUMENT_INVALID:400,LOCAL_RELATION_INVALID:400,LOCAL_IDEMPOTENCY_CONFLICT:409,LOCAL_DOCUMENT_NOT_REQUESTED:409,LOCAL_RECORD_NOT_FOUND:404,LOCAL_SUPPORT_TICKET_NOT_FOUND:404,SESSION_CHANGED:401,LOCAL_UPLOAD_STORE_UNAVAILABLE:503,LOCAL_DEMO_CLIENT_PROFILE_UNAVAILABLE:403};
   if(error?.code==='42501')fail('LOCAL_DATABASE_WRITE_DENIED',403);
   if(codes[error?.code])fail(error.code,codes[error.code]);
   fail('CLIENT_DATA_UNAVAILABLE',503);
  }
 };
 return {kind:'local-postgres',
  async probe(){try{const result=await database.verify();return {ready:result.connected===true,code:result.connected?'CLIENT_DATA_PROVIDER_READY':'CLIENT_DATA_UNAVAILABLE'};}catch{return {ready:false,code:'CLIENT_DATA_UNAVAILABLE'};}},
   async read(principal,{section='overview',recordId}={}){await scope(principal);const result=await mapped(()=>database.readSyntheticClientSection({section,recordId}));await principal.revalidateSession();return result;},
  async uploadDocument(principal,input){await scope(principal);if(!uploadStore)fail('LOCAL_UPLOAD_STORE_UNAVAILABLE',503);const result=await mapped(()=>database.uploadSyntheticDocument(input,uploadStore,{beforeCommit:()=>beforeCommit(principal)}));await principal.revalidateSession();return result;},
  async appendSupportComment(principal,ticketId,input){await scope(principal);const result=await mapped(()=>database.appendSyntheticSupportComment(ticketId,input,{beforeCommit:()=>beforeCommit(principal)}));await principal.revalidateSession();return result;},
  async readDocument(principal,id){await scope(principal);if(!uploadStore)fail('LOCAL_UPLOAD_STORE_UNAVAILABLE',503);const result=await mapped(()=>database.readSyntheticDocument(id,uploadStore));await principal.revalidateSession();return {name:result.name,content:result.content};}
 };
}
