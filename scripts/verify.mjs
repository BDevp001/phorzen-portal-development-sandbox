import {fileURLToPath} from 'node:url';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const fileOnly=process.argv.includes('--file-only');
// Explicitly retain, but do not bypass the denied bind for these socket cases.
const socketPattern='^(?:HTTP first slice |HTTP denies |HTTP response security |R1/R2 HTTP |R3 HTTP |R4 HTTP |HTTP feed |prior (?:foundation|lifecycle|operations) HTTP mode )';
const socketOnlyFiles=['document-feedback-http.test.mjs','remediation-http.test.mjs'];
const testFiles=[...readdirSync(resolve(root,'tests')).filter(n=>n.endsWith('.test.mjs')&&(!fileOnly||!socketOnlyFiles.includes(n))).map(n=>`tests/${n}`),...readdirSync(root).filter(n=>n.endsWith('.test.mjs'))];
const steps=[['typecheck',['tools/typescript/bin/tsc','--noEmit']],['build',['tools/typescript/bin/tsc']],['source-safety',['scripts/check-safety.mjs']],[fileOnly?'domain-persistence-in-process-http-tests':'domain-and-persistence-http-tests',['--test','--test-timeout=15000',...(fileOnly?[`--test-skip-pattern=${socketPattern}`]:[]),...testFiles]],['migration-contract-rehearsal',['docs/migration/rehearsal.mjs']]];
for(const dir of ['server','scripts'])for(const file of readdirSync(resolve(root,dir)).filter(n=>n.endsWith('.mjs')))steps.push([`syntax:${dir}/${file}`,['--check',`${dir}/${file}`]]);
steps.push(['syntax:public/app.js',['--check','public/app.js']],['syntax:public-lifecycle/app.js',['--check','public-lifecycle/app.js']],['lifecycle-migration-rehearsal',['docs/migration/lifecycle/rehearsal.mjs']]);
if(process.argv.includes('--operations')||process.argv.includes('--journeys')||process.argv.includes('--consolidation'))steps.push(['operations-migration-rehearsal',['docs/migration/operations/rehearsal.mjs']]);
if(process.argv.includes('--journeys')||process.argv.includes('--consolidation')){
  for(const file of readdirSync(resolve(root,'public-journeys')).filter(n=>n.endsWith('.js')||n.endsWith('.mjs')))steps.push([`syntax:public-journeys/${file}`,['--check',`public-journeys/${file}`]]);
  steps.push(['journeys-migration-rehearsal',['docs/migration/journeys/rehearsal.mjs']]);
}
if(process.argv.includes('--consolidation')||process.argv.includes('--document-feedback'))steps.push(['document-feedback-mapping-rehearsal',['docs/migration/document-feedback/rehearsal.mjs']]);
if(process.argv.includes('--consolidation'))steps.push(['analytics-semantics-rehearsal',['docs/migration/analytics/rehearsal.mjs']]);
const results=[];
for(const [name,args] of steps){
  const run=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8'});
  results.push({name,ok:run.status===0,exitCode:run.status,stdout:run.stdout??'',stderr:run.stderr??''});
  process.stdout.write(`${run.status===0?'PASS':'FAIL'} ${name}\n`);
  if(run.status!==0){process.stdout.write((run.stdout??'')+(run.stderr??''));break;}
}
const evidenceDir=process.argv.includes('--navigation')?'evidence/navigation':process.argv.includes('--document-feedback')?'evidence/document-feedback':process.argv.includes('--consolidation')?'evidence/consolidation':process.argv.includes('--ack-remediation')?'evidence/ack-remediation':process.argv.includes('--journeys')?'evidence/journeys':process.argv.includes('--operations')?'evidence/operations':process.argv.includes('--proof-task-remediation')?'evidence/proof-task-remediation':process.argv.includes('--lifecycle-remediation')?'evidence/lifecycle-remediation':process.argv.includes('--lifecycle')?'evidence/lifecycle':'evidence';
mkdirSync(resolve(root,evidenceDir),{recursive:true});
const ok=results.length===steps.length&&results.every(r=>r.ok);
const report={at:new Date().toISOString(),node:process.version,mode:'synthetic-local-only',ok,fullyVerified:ok&&!fileOnly,scope:fileOnly?'File/direct/in-process HTTP verification only; socket cases explicitly not run.':'Supplied verification suite',unverified:fileOnly?['12 retained socket-bound HTTP cases; bind denial not bypassed','Combined browser execution after feedback integration']:[],results};
writeFileSync(resolve(root,evidenceDir,'verification.json'),JSON.stringify(report,null,2));
process.exitCode=report.ok?0:1;
