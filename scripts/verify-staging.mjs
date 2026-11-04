import {spawnSync} from 'node:child_process';
import {mkdirSync,writeFileSync,readdirSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
const root=resolve(new URL('..',import.meta.url).pathname),full=process.argv.includes('--full-regression');
const adapterTests=readdirSync(resolve(root,'tests')).filter(n=>n.startsWith('staging-')&&n.endsWith('.test.mjs')).map(n=>`tests/${n}`);
const steps=[['typecheck',['tools/typescript/bin/tsc','--noEmit']],['build',['tools/typescript/bin/tsc']],['source-safety',['scripts/check-safety.mjs']],['staging-adapter-tests',['--test','--test-timeout=10000',...adapterTests]]];
for(const dir of ['staging','staging-hosted','api','web','testing-local'])for(const name of readdirSync(resolve(root,dir)).filter(n=>n.endsWith('.mjs')))steps.push([`syntax:${dir}/${name}`,['--check',`${dir}/${name}`]]);
if(full)steps.push(['full-retained-portal-regression',['scripts/verify.mjs','--consolidation','--navigation']]);
const results=[];
for(const [name,args] of steps){const r=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8'});results.push({name,ok:r.status===0,status:r.status,stdout:r.stdout??'',stderr:r.stderr??''});process.stdout.write(`${r.status===0?'PASS':'FAIL'} ${name}\n`);if(r.status!==0){process.stdout.write((r.stdout??'')+(r.stderr??''));break;}}
const ok=results.length===steps.length&&results.every(x=>x.ok),evidence=resolve(root,'evidence/staging-adapters');mkdirSync(evidence,{recursive:true});
let retained;if(full&&ok)retained=JSON.parse(readFileSync(resolve(root,'evidence/navigation/verification.json'),'utf8'));
const report={at:new Date().toISOString(),node:process.version,ok,scope:'Synthetic local adapter and retained portal verification; PostgreSQL protocol fixture, not a real PostgreSQL server',fullRetainedRegression:full&&ok,cloudCalls:0,cloudWrites:0,realCredentials:false,unverified:['Real PostgreSQL driver/server and transaction semantics','Real Supabase Auth/session/JWKS and private Storage providers','Hosted Auth/Storage policy provisioning and authoritative session lookup','Real binary document finalization (local synthetic text finalization is verified)','Hosted Vercel routing/provider composition and deployment identity'],results,...(retained?{retained}: {})};
writeFileSync(resolve(evidence,'verification.json'),JSON.stringify(report,null,2)+'\n');process.exitCode=ok?0:1;
