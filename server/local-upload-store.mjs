import {lstat,mkdir,open,readFile,realpath,unlink} from 'node:fs/promises';
import {dirname,relative,resolve,sep} from 'node:path';

const fail=()=>{throw Object.assign(Error('LOCAL_UPLOAD_STORE_UNAVAILABLE'),{code:'LOCAL_UPLOAD_STORE_UNAVAILABLE'});};
function validId(id){return typeof id==='string'&&/^b6000000-[0-9a-f-]{27}$/i.test(id);}

/** Synthetic .txt uploads stay in the user's AppData folder, never in the repo. */
export function createLocalUploadStore(env=process.env){
 const appData=env.LOCALAPPDATA;
 if(!appData||!resolve(appData))fail();
 const root=resolve(appData,'Phorzen','local-documents');
 async function safePath(id,{create=false}={}){
  if(!validId(id))fail();
  if(create)await mkdir(root,{recursive:true});
  const parent=await realpath(dirname(root));
  const actual=await realpath(root).catch(()=>null);
  if(!actual||relative(parent,actual)!=='local-documents'||actual.includes('..'+sep))fail();
  return resolve(actual,`${id}.txt`);
 }
 return {
  async write(id,content){
   const file=await safePath(id,{create:true});let handle;
   try{handle=await open(file,'wx',0o600);}catch(error){
    if(error.code!=='EEXIST')fail();
    const meta=await lstat(file);if(meta.isSymbolicLink()||!meta.isFile())fail();
    if(await readFile(file,'utf8')!==content)throw Object.assign(Error('LOCAL_IDEMPOTENCY_CONFLICT'),{code:'LOCAL_IDEMPOTENCY_CONFLICT'});
    return false;
   }
   try{await handle.writeFile(content,'utf8');}finally{await handle.close();}
   return true;
  },
  async read(id){const file=await safePath(id),meta=await lstat(file);if(meta.isSymbolicLink()||!meta.isFile())fail();return readFile(file,'utf8');},
  async remove(id){try{await unlink(await safePath(id));}catch(error){if(error.code!=='ENOENT')fail();}}
 };
}
