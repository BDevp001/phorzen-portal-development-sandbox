// EXCLUDED from deployment. Explicit disposable local preview only.
import {createFixtureApp} from './fixture-app.mjs';
if(process.argv.length!==3||process.argv[2]!=='--synthetic-only')throw Error('SYNTHETIC_PREVIEW_FLAG_REQUIRED');
const app=await createFixtureApp();
process.stdout.write(`Synthetic internal/provider preview: ${app.origin}\n`);
process.stdout.write('Use client, staff, supervisor, admin or noah @synthetic.invalid. Demo password: synthetic-local-only.\n');
process.stdout.write('Memory-only synthetic state; no cloud, real data or external delivery. Stop with Ctrl+C.\n');
let closing=false;const close=async()=>{if(closing)return;closing=true;await app.close();};
process.once('SIGINT',()=>close().then(()=>process.exit(0)));process.once('SIGTERM',()=>close().then(()=>process.exit(0)));
