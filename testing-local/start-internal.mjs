// EXCLUDED from deployment. Local client/internal portal entry point: creates a
// synthetic-only server, local PostgreSQL adapters, and the shared API deployment.
import {resolve} from 'node:path';
import process from 'node:process';
const envFile=process.env.PHORZEN_ENV_FILE??(process.env.LOCALAPPDATA?resolve(process.env.LOCALAPPDATA,'Phorzen','.env'):undefined);
if(envFile){try{process.loadEnvFile(envFile);}catch(error){if(error.code!=='ENOENT')throw new Error('LOCAL_DATABASE_ENV_FILE_INVALID');}}
const {installNoOutboundGuard}=await import('../server/network-guard.mjs');installNoOutboundGuard();
const {createLocalDatabase}=await import('../server/local-database.mjs');
const {createLocalUploadStore}=await import('../server/local-upload-store.mjs');
import {createFixtureApp} from './fixture-app.mjs';
const args=process.argv.slice(2);if(!args.includes('--synthetic-only'))throw Error('SYNTHETIC_PREVIEW_FLAG_REQUIRED');
const portArg=args.find(arg=>arg.startsWith('--port=')),port=portArg?Number(portArg.slice('--port='.length)):0;
if(args.some(arg=>arg!=='--synthetic-only'&&arg!==portArg))throw Error('INVALID_SYNTHETIC_PREVIEW_OPTION');
const database=createLocalDatabase();let databaseStatus;
const uploadStore=createLocalUploadStore();
try{databaseStatus=await database.verify();}catch{await database.close();throw new Error('LOCAL_DATABASE_CONNECTION_FAILED');}
const app=await createFixtureApp({port,database,uploadStore});
process.stdout.write(`Synthetic internal/provider preview: ${app.origin}\n`);
process.stdout.write('Use client, staff, supervisor, admin or noah @synthetic.invalid. Demo password: synthetic-local-only.\n');
process.stdout.write(`Client, staff, supervisor, and admin records: ${databaseStatus.database} as ${databaseStatus.role}; Noah uses the isolated memory fixture.\n`);
process.stdout.write('Synthetic login only; hosted auth, cloud services and external delivery stay disabled. Stop with Ctrl+C.\n');
let closing=false;const close=async()=>{if(closing)return;closing=true;await app.close();};
process.once('SIGINT',()=>close().then(()=>database.close()).then(()=>process.exit(0)));process.once('SIGTERM',()=>close().then(()=>database.close()).then(()=>process.exit(0)));
