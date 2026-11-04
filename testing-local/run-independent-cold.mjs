// Execute byte-identical reviewer assertions in a disposable local source-link harness.
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,copyFileSync,symlinkSync,cpSync} from 'node:fs';
import {resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const root=resolve(new URL('..',import.meta.url).pathname),original=resolve(root,'testing-local/independent-cold'),out=resolve(root,'evidence/auth-settlement/retained-independent-cold'),scratch=mkdtempSync(resolve(tmpdir(),'portal-cold-review-'));
const runtimeSHA256=createHash('sha256').update(readFileSync(resolve(root,'web/portal.mjs'))).digest('hex');
const hashes=JSON.parse(readFileSync(resolve(original,'original-hashes.json'),'utf8'));
for(const [name,hash] of Object.entries(hashes)){const file=readFileSync(resolve(original,name));if(createHash('sha256').update(file).digest('hex')!==hash)throw Error('INDEPENDENT_REPRO_CHANGED');writeFileSync(resolve(scratch,name),file);}
symlinkSync(root,resolve(scratch,'portal'),'dir');mkdirSync(out,{recursive:true});const results=[];
for(const [name,args] of [['api',['--test','reviewer-cold-api.test.mjs']],['no-feedback-delay',['reviewer-cold-browser.mjs']],['delayed-feedback',['reviewer-cold-browser.delayed-feedback.mjs']]]){
 const cwd=resolve(scratch,name);mkdirSync(cwd);const run=spawnSync(process.execPath,args.map(x=>x.endsWith('.mjs')?resolve(scratch,x):x),{cwd,encoding:'utf8'});const passed=run.status===0;results.push({name,passed,exitCode:run.status});writeFileSync(resolve(out,name+'.txt'),(run.stdout??'')+(run.stderr??''));if(name!=='api')cpSync(resolve(cwd,'reviewer-browser-evidence'),resolve(out,name),{recursive:true});process.stdout.write((passed?'PASS ':'FAIL ')+name+'\n');
}
if(createHash('sha256').update(readFileSync(resolve(root,'web/portal.mjs'))).digest('hex')!==runtimeSHA256)throw Error('SOURCE_CHANGED_DURING_REPRO');
writeFileSync(resolve(out,'verification.json'),JSON.stringify({scope:'Unchanged independent assertions; synthetic local source symlink only',originalHashes:hashes,runtimeSHA256,sourceRoot:root,scratch,results,ok:results.every(x=>x.passed),cloudChanges:0},null,2)+'\n');process.exitCode=results.every(x=>x.passed)?0:1;
