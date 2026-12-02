// Local PostgreSQL adapter for the shared staff/supervisor/admin API contract.
// This is the local counterpart of staging-hosted/staff-data.mjs, not another route.
import {AdapterError} from '../staging/config.mjs';
import {buildStaffWorkspace} from '../staging/staff-data-contract.mjs';
import {randomUUID} from 'node:crypto';

const fail=(code,status=503)=>{throw new AdapterError(code,status);};
const localIdentities=({staffSubject,supervisorSubject,adminSubject})=>[
  ...(typeof staffSubject==='string'?[{subject:staffSubject,email:'maya@synthetic.invalid',dbRole:'employee',role:'staff'}]:[]),
  ...(typeof supervisorSubject==='string'?[{subject:supervisorSubject,email:'jules@synthetic.invalid',dbRole:'supervisor',role:'supervisor'}]:[]),
  ...(typeof adminSubject==='string'?[{subject:adminSubject,email:'admin@synthetic.invalid',dbRole:'admin',role:'admin'}]:[])
];

/** Local-only relational reader. The fixture session is verified by the shared auth
 * boundary; staff/supervisor fixture subjects bind to their seeded DB profiles.
 */
export function createLocalStaffData({database,uploadStore,staffSubject,supervisorSubject,adminSubject}){
  const identities=localIdentities({staffSubject,supervisorSubject,adminSubject});
  if(!database||!identities.length)fail('STAFF_DATA_CONFIGURATION_REQUIRED');
  const uuid=value=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value??'');
  const identityFor=principal=>identities.find(identity=>identity.subject===principal?.subject);
  async function actorFor(principal){
    const identity=identityFor(principal);
    if(!identity||typeof principal?.revalidateSession!=='function')fail('STAFF_SCOPE_REQUIRED',403);
    const result=await database.query('SELECT id,full_name,role::text AS role FROM public.profiles WHERE role::text=$1 AND email=$2',[identity.dbRole,identity.email]);
    if(result.rowCount!==1)fail('STAFF_PROFILE_UNAVAILABLE',403);
    return {id:result.rows[0].id,name:result.rows[0].full_name,role:identity.role};
  }
  return {
    kind:'local-postgres-staff',
    handles:principal=>!!identityFor(principal),
    async readDocument(principal,value){
      if(!identityFor(principal)||typeof principal?.revalidateSession!=='function')fail('STAFF_SCOPE_REQUIRED',403);
      await principal.revalidateSession();
      const documentId=uuid(value)?value:null;if(!documentId)fail('STAFF_DOCUMENT_NOT_FOUND',404);
      if(!uploadStore)fail('STAFF_DOCUMENT_UNAVAILABLE');
      try{
        const actor=await actorFor(principal);
        const assignments=actor.role==='admin'?await database.query("SELECT id AS client_id FROM public.profiles WHERE role::text='client'"):await database.query('SELECT client_id FROM public.client_staff_assignments WHERE staff_id=$1',[actor.id]);
        const clientIds=[...new Set(assignments.rows.map(row=>row.client_id).filter(uuid))];
        if(!clientIds.length)fail('STAFF_ASSIGNMENT_REQUIRED',403);
        const found=await database.query(`SELECT id,client_id,document_name,file_path FROM public.documents
          WHERE id=$1 AND client_id=ANY($2::uuid[])`,[documentId,clientIds]);
        if(found.rowCount!==1||found.rows[0].file_path!==`local-documents/${documentId}.txt`)fail('STAFF_DOCUMENT_NOT_FOUND',404);
        const content=await uploadStore.read(documentId);
        if(typeof content!=='string'||!content.startsWith('SYNTHETIC')||content!==content.trim()||Buffer.byteLength(content,'utf8')>20000)fail('STAFF_DOCUMENT_UNAVAILABLE');
        await principal.revalidateSession();
        return {name:found.rows[0].document_name,content};
      }catch(error){if(error instanceof AdapterError)throw error;fail(error?.code==='42501'?'STAFF_DATABASE_ACCESS_DENIED':'STAFF_DOCUMENT_UNAVAILABLE',error?.code==='42501'?403:503);}
    },
    async appendSupportReply(principal,ticketValue,input){
      if(!identityFor(principal)||typeof principal?.revalidateSession!=='function')fail('STAFF_SCOPE_REQUIRED',403);
      await principal.revalidateSession();
      const ticketId=input&&uuid(ticketValue)?ticketValue:null,messageId=input&&uuid(input.messageId)?input.messageId:null;
      const message=typeof input?.message==='string'?input.message.trim():'';
      if(!ticketId||!messageId||!message||message.length>2000)fail('LOCAL_INPUT_INVALID',400);
      const markerPrefix=`[Staff reply id=${messageId} actor=`;
      try{
        const actor=await actorFor(principal),actorId=actor.id,marker=`${markerPrefix}${actorId} at=`;
        for(let attempt=0;attempt<2;attempt++){
          const saved=await database.query(`UPDATE public.support_tickets AS t
            SET description=COALESCE(description,'') || $3 || $4,
                staff_response=$4,last_response_at=now(),updated_at=now(),status='open'
            WHERE t.id=$1 AND (t.assigned_staff_id=$2 OR ($6='admin' AND EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=t.client_id AND c.role::text='client'))) AND t.status NOT IN ('closed','resolved')
              AND ($6='admin' OR EXISTS (SELECT 1 FROM public.client_staff_assignments a WHERE a.staff_id=$2 AND a.client_id=t.client_id))
              AND position($5 in COALESCE(t.description,''))=0
            RETURNING t.id`,[ticketId,actorId,`\n\n${marker}${new Date().toISOString()}]\n`,message,marker,actor.role]);
          if(saved.rowCount===1){await principal.revalidateSession();return {ticketId,messageId,replayed:false};}
          const existing=await database.query(`SELECT t.id,t.description,t.status FROM public.support_tickets t
            WHERE t.id=$1 AND (t.assigned_staff_id=$2 OR ($3='admin' AND EXISTS (SELECT 1 FROM public.profiles c WHERE c.id=t.client_id AND c.role::text='client'))) AND ($3='admin' OR EXISTS
              (SELECT 1 FROM public.client_staff_assignments a WHERE a.staff_id=$2 AND a.client_id=t.client_id))`,[ticketId,actorId,actor.role]);
          if(existing.rowCount!==1)fail('STAFF_SUPPORT_TICKET_NOT_FOUND',404);
          if(String(existing.rows[0].description??'').includes(marker)){await principal.revalidateSession();return {ticketId,messageId,replayed:true};}
          if(['closed','resolved'].includes(String(existing.rows[0].status).toLowerCase()))fail('SUPPORT_CONVERSATION_CLOSED',409);
        }
        fail('STAFF_DATA_WRITE_CONFLICT',409);
      }catch(error){if(error instanceof AdapterError)throw error;fail(error?.code==='42501'?'STAFF_DATABASE_ACCESS_DENIED':'STAFF_DATA_UNAVAILABLE',error?.code==='42501'?403:503);}
    },
    async read(principal,{practiceId,page='dashboard',signal}={}){
      if(signal?.aborted)fail('STAFF_DATA_UNAVAILABLE');
      if(!identityFor(principal)||typeof principal?.revalidateSession!=='function')fail('STAFF_SCOPE_REQUIRED',403);
      await principal.revalidateSession();
      try{
        const actor=await actorFor(principal);
        // Count providers for each assigned practice so the list stays relational.
        const assignmentResult=actor.role==='admin'?await database.query(`SELECT p.id,p.company_name,p.full_name,
          (SELECT count(*)::int FROM public.providers pr WHERE pr.client_id=p.id) AS provider_count,
          (SELECT count(DISTINCT ci.insurance_id)::int FROM public.client_insurances ci WHERE ci.client_id=p.id) AS payer_count
          FROM public.profiles p WHERE p.role::text='client' ORDER BY p.company_name`):await database.query(`SELECT p.id,p.company_name,p.full_name,
          (SELECT count(*)::int FROM public.providers pr WHERE pr.client_id=p.id) AS provider_count,
          (SELECT count(DISTINCT ci.insurance_id)::int FROM public.client_insurances ci WHERE ci.client_id=p.id) AS payer_count
          FROM public.client_staff_assignments a JOIN public.profiles p ON p.id=a.client_id
          WHERE a.staff_id=$1 AND p.role::text='client' ORDER BY p.company_name`,[actor.id]);
        const choices=assignmentResult.rows.map(row=>({id:row.id,name:row.company_name||row.full_name||'Practice',providerCount:row.provider_count,payerCount:row.payer_count}));
        if(!choices.length)fail(actor.role==='admin'?'ADMIN_PRACTICES_UNAVAILABLE':'STAFF_ASSIGNMENT_REQUIRED',403);
        // A fresh local session can arrive with a non-database route key. Use the
        // first live authorized assignment until the UI receives the DB choices;
        // actual database IDs must match an assignment exactly.
        const requested=uuid(practiceId)?practiceId:undefined;
        const practice=requested?choices.find(row=>row.id===requested):choices[0];
        if(!practice)fail('TENANT_SCOPE_DENIED',403);
      const pageName=page||'dashboard';
      const needProviders=['practices','documents'].includes(pageName),needWork=['dashboard','actions','documents','submissions','followups','application','reporting'].includes(pageName),needDocuments=['dashboard','actions','documents','reporting'].includes(pageName),needActivity=pageName==='reporting',needTickets=pageName==='support';
      const [practiceProfile,providers,documents,work,activity,tickets]=await Promise.all([
          database.query("SELECT id,company_name,full_name FROM public.profiles WHERE id=$1 AND role::text='client'",[practice.id]),
          needProviders?database.query('SELECT id,full_name,specialty,email,phone FROM public.providers WHERE client_id=$1 ORDER BY full_name',[practice.id]):Promise.resolve({rows:[]}),
          needDocuments?database.query('SELECT id,document_name,status::text AS status,is_required,file_path,provider_id,staff_note,updated_at FROM public.documents WHERE client_id=$1 ORDER BY updated_at DESC,id',[practice.id]):Promise.resolve({rows:[]}),
          needWork?database.query(`SELECT w.id,w.task_type,w.source_type,w.source_id,w.client_insurance_id,w.provider_id,w.status,w.priority,w.generated_reason,w.completed_at,w.updated_at,
              p.full_name AS provider_name,pay.official_name AS payer_name,s.name AS state_name,ci.status AS enrollment_status,
              d.id AS document_id,d.document_name,d.status::text AS document_status,(d.file_path IS NOT NULL) AS document_has_file
            FROM public.work_items w
            LEFT JOIN public.providers p ON p.id=w.provider_id AND p.client_id=w.client_id
            LEFT JOIN public.client_insurances ci ON ci.id=w.client_insurance_id AND ci.client_id=w.client_id
            LEFT JOIN public.insurance_payers pay ON pay.id=ci.insurance_id
            LEFT JOIN public.states s ON s.id=ci.state_id
            LEFT JOIN public.documents d ON w.source_type='document' AND d.id=w.source_id AND d.client_id=w.client_id
            WHERE w.client_id=$1 AND (w.assigned_staff_id=$2 OR ($3 IN ('supervisor','admin') AND EXISTS
              (SELECT 1 FROM public.client_staff_assignments a WHERE a.client_id=w.client_id AND a.staff_id=w.assigned_staff_id)))
            ORDER BY w.priority DESC NULLS LAST,w.created_at DESC,w.id`,[practice.id,actor.id,actor.role]):Promise.resolve({rows:[]}),
          needActivity?database.query(`SELECT e.id,e.staff_id,e.activity_type,e.occurred_at,e.source_type,e.source_id,e.metadata,
              p.full_name AS provider_name,pay.official_name AS payer_name
            FROM public.staff_activity_events e
            LEFT JOIN public.providers p ON p.id=e.provider_id
            LEFT JOIN public.insurance_payers pay ON pay.id=e.insurance_id
            WHERE e.client_id=$1 AND (e.staff_id=$2 OR e.verified IS TRUE OR ($3 IN ('supervisor','admin') AND EXISTS
              (SELECT 1 FROM public.client_staff_assignments a WHERE a.client_id=e.client_id AND a.staff_id=e.staff_id)))
            ORDER BY e.occurred_at DESC NULLS LAST,e.id DESC`,[practice.id,actor.id,actor.role]):Promise.resolve({rows:[]}),
          needTickets?database.query(`SELECT t.id,t.assigned_staff_id,t.subject,t.category,t.description,t.status,t.priority,t.staff_response,t.last_response_at,t.created_at,t.updated_at
            FROM public.support_tickets t WHERE t.client_id=$1 AND (t.assigned_staff_id=$2 OR ($3 IN ('supervisor','admin') AND EXISTS
              (SELECT 1 FROM public.client_staff_assignments a WHERE a.client_id=t.client_id AND a.staff_id=t.assigned_staff_id)))
            ORDER BY t.updated_at DESC,t.id`,[practice.id,actor.id,actor.role]):Promise.resolve({rows:[]})
        ]);
        if(practiceProfile.rowCount!==1)fail('TENANT_SCOPE_DENIED',403);
        const normalizeWork=work.rows.map(row=>({id:row.id,taskType:row.task_type,sourceType:row.source_type,sourceId:row.source_id,clientInsuranceId:row.client_insurance_id,providerId:row.provider_id,providerName:row.provider_name,payerName:row.payer_name,stateName:row.state_name,enrollmentStatus:row.enrollment_status,status:row.status,statusLabel:row.status,generatedReason:row.generated_reason,completedAt:row.completed_at,updatedAt:row.updated_at,documentId:row.document_id,documentName:row.document_name,documentStatus:row.document_status,documentHasFile:row.document_has_file===true,blocker:row.document_status==='Action Required'?'Required synthetic document is still missing':undefined}));
        const normalizeEvents=activity.rows.map(row=>({id:row.id,staffId:row.staff_id,activityType:row.activity_type,occurredAt:row.occurred_at,sourceId:row.source_id,providerName:row.provider_name,payerName:row.payer_name,summary:row.metadata?.summary||row.activity_type||'Staff activity recorded',synthetic:row.metadata?.synthetic===true}));
        const normalizeTickets=tickets.rows.map(row=>({id:row.id,assignedStaffId:row.assigned_staff_id,subject:row.subject,category:row.category,status:row.status,priority:row.priority,description:row.description,staffResponse:row.staff_response,lastResponseAt:row.last_response_at,createdAt:row.created_at,updatedAt:row.updated_at,clientName:practice.name}));
        await principal.revalidateSession();
        const safeDocuments=documents.rows.map(({id,document_name,status,is_required,file_path,provider_id,staff_note,updated_at})=>({id,document_name,status,is_required,hasFile:!!file_path,provider_id,staff_note,updated_at}));
        return buildStaffWorkspace({actor,practice,choices,workItems:normalizeWork,events:normalizeEvents,tickets:normalizeTickets,providers:providers.rows,documents:safeDocuments,local:true});
      }catch(error){if(error instanceof AdapterError)throw error;fail(error?.code==='42501'?'STAFF_DATABASE_ACCESS_DENIED':'STAFF_DATA_UNAVAILABLE',error?.code==='42501'?403:503);}
    },
    async readDirectory(principal,{practiceId}={}){
      if(!identityFor(principal)||typeof principal?.revalidateSession!=='function')fail('STAFF_SCOPE_REQUIRED',403);
      await principal.revalidateSession();
      try{const actor=await actorFor(principal);if(actor.role!=='admin')fail('ADMIN_SCOPE_REQUIRED',403);
        if(practiceId){const choices=await database.query("SELECT id FROM public.profiles WHERE role::text='client'");
          if(!choices.rows.some(row=>row.id===practiceId))fail('TENANT_SCOPE_DENIED',403);}
        const staff=await database.query("SELECT id,full_name AS name FROM public.profiles WHERE role::text='employee' AND lower(email) LIKE '%@synthetic.invalid' ORDER BY full_name");
        await principal.revalidateSession();return {staff:staff.rows};
      }catch(error){if(error instanceof AdapterError)throw error;fail(error?.code==='42501'?'STAFF_DATABASE_ACCESS_DENIED':'STAFF_DATA_UNAVAILABLE',error?.code==='42501'?403:503);}
    },
    async createPractice(principal,input={}){
      if(!identityFor(principal)||typeof principal?.revalidateSession!=='function')fail('STAFF_SCOPE_REQUIRED',403);
      await principal.revalidateSession();
      const companyName=typeof input.companyName==='string'?input.companyName.trim():'',
        contactName=typeof input.contactName==='string'?input.contactName.trim():'',
        email=typeof input.email==='string'?input.email.trim().toLowerCase():'',
        staffId=uuid(input.assignedStaffId)?input.assignedStaffId:null;
      if(!companyName||companyName.length>160||!contactName||contactName.length>120||!email||email.length>254||!/^[a-z0-9][a-z0-9._+-]{0,63}@synthetic\.invalid$/.test(email)||!staffId)fail('PRACTICE_INPUT_INVALID',400);
      try{
        const actor=await actorFor(principal);if(actor.role!=='admin')fail('ADMIN_SCOPE_REQUIRED',403);
        const practiceId=randomUUID();
        await database.transaction(async query=>{
          const staff=await query("SELECT id FROM public.profiles WHERE id=$1 AND role::text='employee' AND lower(email) LIKE '%@synthetic.invalid'",[staffId]);
          if(staff.rowCount!==1)fail('STAFF_DIRECTORY_ENTRY_INVALID',400);
          const duplicate=await query('SELECT id FROM public.profiles WHERE lower(email)=$1 LIMIT 1',[email]);
          if(duplicate.rowCount)fail('PRACTICE_EMAIL_ALREADY_EXISTS',409);
          await query("INSERT INTO public.profiles(id,user_id,full_name,company_name,role,setup_completed,email,password_set,working_hours) VALUES($1,NULL,$2,$3,'client',false,$4,false,'{\"timezone\":\"America/Chicago\",\"days\":{}}'::jsonb)",[practiceId,contactName,companyName,email]);
          await query('INSERT INTO public.client_staff_assignments(client_id,staff_id) VALUES($1,$2)',[practiceId,staffId]);
          await principal.revalidateSession();
        });
        await principal.revalidateSession();
        return {practiceId,name:companyName,assignedStaffId:staffId};
      }catch(error){if(error instanceof AdapterError)throw error;if(error?.code==='23505')fail('PRACTICE_EMAIL_ALREADY_EXISTS',409);if(error?.code==='23503')fail('PRACTICE_RELATION_INVALID',400);fail(error?.code==='42501'?'STAFF_DATABASE_ACCESS_DENIED':'STAFF_DATA_UNAVAILABLE',error?.code==='42501'?403:503);}
    },
    async reassignPractice(principal,{practiceId,newStaffId,reason}={}){
      if(!identityFor(principal)||typeof principal?.revalidateSession!=='function')fail('STAFF_SCOPE_REQUIRED',403);
      await principal.revalidateSession();
      const practiceKey=uuid(practiceId)?practiceId:null,staffKey=uuid(newStaffId)?newStaffId:null,note=typeof reason==='string'?reason.trim():'';
      if(!practiceKey||!staffKey||!note||note.length>500)fail('LOCAL_INPUT_INVALID',400);
      try{
        const actor=await actorFor(principal);if(actor.role!=='admin')fail('ADMIN_SCOPE_REQUIRED',403);
        const result=await database.transaction(async query=>{
          const practice=await query("SELECT id FROM public.profiles WHERE id=$1 AND role::text='client' FOR UPDATE",[practiceKey]);
          if(practice.rowCount!==1)fail('TENANT_SCOPE_DENIED',403);
          const staff=await query("SELECT id FROM public.profiles WHERE id=$1 AND role::text='employee' AND lower(email) LIKE '%@synthetic.invalid'",[staffKey]);
          if(staff.rowCount!==1)fail('STAFF_DIRECTORY_ENTRY_INVALID',400);
          const old=await query("SELECT a.staff_id FROM public.client_staff_assignments a JOIN public.profiles p ON p.id=a.staff_id WHERE a.client_id=$1 AND p.role::text='employee' FOR UPDATE",[practiceKey]);
          const deleted=await query("DELETE FROM public.client_staff_assignments a USING public.profiles p WHERE a.staff_id=p.id AND a.client_id=$1 AND p.role::text='employee'",[practiceKey]);
          await query('INSERT INTO public.client_staff_assignments(client_id,staff_id) VALUES($1,$2) ON CONFLICT(client_id,staff_id) DO NOTHING',[practiceKey,staffKey]);
          const previousIds=[...new Set(old.rows.map(row=>row.staff_id))];
          let workCount=0,ticketCount=0;
          if(previousIds.length){
            const work=await query("UPDATE public.work_items SET assigned_staff_id=$2,updated_at=now() WHERE client_id=$1 AND assigned_staff_id=ANY($3::uuid[]) AND status::text NOT IN ('completed','approved','rejected','cancelled','resolved') RETURNING id",[practiceKey,staffKey,previousIds]);workCount=work.rowCount;
            const tickets=await query("UPDATE public.support_tickets SET assigned_staff_id=$2,updated_at=now() WHERE client_id=$1 AND assigned_staff_id=ANY($3::uuid[]) AND status::text NOT IN ('closed','resolved') RETURNING id",[practiceKey,staffKey,previousIds]);ticketCount=tickets.rowCount;
          }
          await query(`INSERT INTO public.staff_activity_events
            (id,staff_id,client_id,activity_type,occurred_at,source_type,source_id,verified,metadata)
            VALUES(gen_random_uuid(),$1,$2,'practice.reassigned',now(),'practice',$2,false,$3::jsonb)`,
            [actor.id,practiceKey,JSON.stringify({synthetic:true,summary:'Practice responsibility reassigned by an administrator.',reason:note,previousStaffIds:old.rows.map(row=>row.staff_id),newStaffId:staffKey})]);
          await principal.revalidateSession();
          return {practiceId:practiceKey,staffId:staffKey,previousStaff:old.rows.map(row=>row.staff_id),assignmentChanges:deleted.rowCount,workItemsChanged:workCount,ticketsChanged:ticketCount};
        });
        await principal.revalidateSession();return result;
      }catch(error){if(error instanceof AdapterError)throw error;fail(error?.code==='42501'?'STAFF_DATABASE_ACCESS_DENIED':'STAFF_DATA_UNAVAILABLE',error?.code==='42501'?403:503);}
    }
  };
}
