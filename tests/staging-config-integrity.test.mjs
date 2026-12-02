import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {buildReleaseArtifact,verifyReleaseArtifact} from '../staging/release-artifact.mjs';
import {verifiedRuntimeTarget} from '../staging-hosted/verified-target.mjs';
import {canonicalJson} from '../staging/json-integrity.mjs';
const sourceRoot=resolve(fileURLToPath(new URL('..',import.meta.url))),sourceCommit='e'.repeat(40);
function fixture(t){const dir=mkdtempSync(join(tmpdir(),'config-integrity-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const out=join(dir,'artifact');buildReleaseArtifact({sourceRoot,destination:out,sourceCommit,attestation:{version:1,sourceCommit,cloudApprovalReference:'Sentinel_d94519b98adc81918e2717363162ffd1',codeReviewReference:'SYNTHETIC config fixture',metadata:{...verifiedRuntimeTarget,accountEmail:'fahad@phorzen.com',teamSlug:'phorzen-s-projects',origin:'https:'+['','project-2aje7.vercel.app'].join('//'),vercelAuthenticationVerified:true,verificationReference:'SYNTHETIC metadata'}}});return {out,config:JSON.parse(readFileSync(join(out,'vercel.json')))};}
function check(out){return spawnSync(process.execPath,['scripts/check-artifact.mjs'],{cwd:out,encoding:'utf8'});}
for(const [name,format] of [['minified',c=>JSON.stringify(c)],['reordered',c=>JSON.stringify(Object.fromEntries(Object.entries(c).reverse()),null,4)+'\r\n'],['CRLF',c=>JSON.stringify(c,null,2).replaceAll('\n','\r\n')],['tabs',c=>JSON.stringify(c,null,'\t')]])test(`config ${name} remains semantically verified without rehashing`,t=>{const {out,config}=fixture(t),manifest=readFileSync(join(out,'artifact-manifest.json'));writeFileSync(join(out,'vercel.json'),format(config));assert.equal(verifyReleaseArtifact(out).credentialsIncluded,false);const r=check(out);assert.equal(r.status,0,r.stderr);assert.deepEqual(readFileSync(join(out,'artifact-manifest.json')),manifest);});
for(const [name,mutate] of [
 ['API routing',c=>c.rewrites[0].destination='/static/index.html'],
 ['route scope',c=>c.rewrites[0].source='/:path*'],
 ['additional route',c=>c.rewrites.unshift({source:'/auth',destination:'/api/index'})],
 ['install scripts enabled',c=>c.installCommand='npm ci'],
 ['unlocked install',c=>c.installCommand='npm install'],
 ['verification skipped',c=>c.buildCommand='true'],
 ['output directory',c=>c.outputDirectory='.'],
 ['framework',c=>c.framework='nextjs'],
 ['version',c=>c.version=1],
 ['outbound cron',c=>c.crons=[{path:'/api/side-effect',schedule:'* * * * *'}]],
 ['env injection',c=>c.env={SYNTHETIC:'ONLY'}],
 ['build env',c=>c.build={env:{SYNTHETIC:'ONLY'}}],
 ['unknown config',c=>c.experimental={SYNTHETIC:true}],
 ['headers',c=>c.headers=[{source:'/(.*)',headers:[{key:'SYNTHETIC',value:'ONLY'}]}]],
 ['missing install',c=>delete c.installCommand]
])test(`changed ${name} is rejected by standalone and release verifiers`,t=>{const {out,config}=fixture(t);mutate(config);writeFileSync(join(out,'vercel.json'),JSON.stringify(config));assert.throws(()=>verifyReleaseArtifact(out),/ARTIFACT_CONFIGURATION_MISMATCH/);const r=check(out);assert.notEqual(r.status,0);assert.match(r.stderr,/ARTIFACT_CONFIGURATION_MISMATCH: vercel.json/);});
for(const raw of ['{"version":2,"version":2}','{"a":{"x":1,"x":1}}','{"rewrites":[{"source":"a","source":"a"}]}','{"a":1,"\\u0061":2}'])test('duplicate JSON keys are rejected including escaped and nested names '+raw,t=>{assert.throws(()=>canonicalJson(raw),/ARTIFACT_JSON_DUPLICATE_KEY/);const {out}=fixture(t);writeFileSync(join(out,'vercel.json'),raw);assert.throws(()=>verifyReleaseArtifact(out),/ARTIFACT_JSON_DUPLICATE_KEY/);assert.match(check(out).stderr,/ARTIFACT_JSON_DUPLICATE_KEY/);});
test('malformed JSON errors never echo its contents',t=>{const {out}=fixture(t);writeFileSync(join(out,'vercel.json'),'{SYNTHETIC_PRIVATE_DIAGNOSTIC');assert.throws(()=>verifyReleaseArtifact(out),/ARTIFACT_INVALID_JSON/);const r=check(out);assert.match(r.stderr,/ARTIFACT_INVALID_JSON/);assert.ok(!r.stderr.includes('SYNTHETIC_PRIVATE_DIAGNOSTIC'));});
test('all other JSON stays byte exact',t=>{const {out}=fixture(t),p=join(out,'package-lock.json');writeFileSync(p,JSON.stringify(JSON.parse(readFileSync(p))));assert.throws(()=>verifyReleaseArtifact(out),/ARTIFACT_HASH_MISMATCH/);assert.match(check(out).stderr,/ARTIFACT_HASH_MISMATCH: package-lock.json/);});
test('canonicalization preserves array ordering and string content',()=>{assert.equal(canonicalJson('{"b":[true,null,"\\\"\\\\],{}",2],"a":{"z":0,"x":1}}'),canonicalJson('{"a":{"x":1,"z":0},"b":[true,null,"\\\"\\\\],{}",2]}'));assert.notEqual(canonicalJson('[1,2]'),canonicalJson('[2,1]'));assert.notEqual(canonicalJson('"a b"'),canonicalJson('"ab"'));});

test('manifest cannot omit the configuration integrity entry',t=>{const {out}=fixture(t),p=join(out,'artifact-manifest.json'),m=JSON.parse(readFileSync(p));delete m.sha256['vercel.json'];writeFileSync(p,JSON.stringify(m));assert.throws(()=>verifyReleaseArtifact(out),/ARTIFACT_FILESET_MISMATCH/);assert.match(check(out).stderr,/ARTIFACT_CONFIGURATION_REQUIRED/);});

for(const [name,mutate] of [
 ['CI1 UI routing',f=>{f.m.ui.included=false;f.config.rewrites.unshift({source:'/',destination:'/api/index'});}],
 ['CI1 locked install',f=>{f.m.databaseDriver=null;delete f.config.installCommand;}]
])test(`mutable reporting flags cannot select ${name}`,t=>{const f=fixture(t),p=join(f.out,'artifact-manifest.json');f.m=JSON.parse(readFileSync(p));mutate(f);writeFileSync(p,JSON.stringify(f.m));writeFileSync(join(f.out,'vercel.json'),JSON.stringify(f.config));assert.throws(()=>verifyReleaseArtifact(f.out),/ARTIFACT_CONFIGURATION_MISMATCH/);assert.match(check(f.out).stderr,/ARTIFACT_CONFIGURATION_MISMATCH: vercel.json/);});
for(const [name,mutate] of [
 ['UI false',m=>m.ui.included=false],
 ['UI missing',m=>delete m.ui.included],
 ['driver absent',m=>m.databaseDriver=null],
 ['driver version',m=>m.databaseDriver.version='0.0.0'],
 ['driver unlocked',m=>m.databaseDriver.locked=false]
])test(`conflicting ${name} metadata rejected even with unchanged configuration`,t=>{const {out}=fixture(t),p=join(out,'artifact-manifest.json'),m=JSON.parse(readFileSync(p));mutate(m);writeFileSync(p,JSON.stringify(m));assert.throws(()=>verifyReleaseArtifact(out),/ARTIFACT_PROFILE_MISMATCH/);});

test('standalone mismatch prints bounded path/type/hash report without actual configuration values',t=>{const {out,config}=fixture(t);delete config.framework;config.buildCommand='SYNTHETIC_PRIVATE_COMMAND_NO_LOG';writeFileSync(join(out,'vercel.json'),JSON.stringify(config));const r=check(out);assert.notEqual(r.status,0);assert.ok(!r.stderr.includes('SYNTHETIC_PRIVATE_COMMAND_NO_LOG'));const line=r.stderr.split('\n').find(x=>x.startsWith('Error: ARTIFACT_CONFIGURATION_MISMATCH: vercel.json '));assert.ok(line,r.stderr);const d=JSON.parse(line.slice('Error: ARTIFACT_CONFIGURATION_MISMATCH: vercel.json '.length));assert.equal(d.truncated,false);assert.ok(d.changes.some(x=>x.path==='$.framework'&&x.reason==='removed'));assert.ok(d.changes.some(x=>x.path==='$.buildCommand'&&x.reason==='value-changed'));assert.match(d.actualCanonicalSha256,/^[a-f0-9]{64}$/);assert.match(d.expectedCanonicalSha256,/^[a-f0-9]{64}$/);});

for(const [name,mutate] of [
 ['wrong platform name',c=>c.name='SYNTHETIC-other-project'],
 ['missing platform name',c=>delete c.name],
 ['wrong name type',c=>c.name=null],
 ['extra platform-looking field',c=>c.projectName='phorzen-onboarding-v2-sandbox']
])test(`exact platform metadata rejects ${name}`,t=>{const {out,config}=fixture(t);mutate(config);writeFileSync(join(out,'vercel.json'),JSON.stringify(config));assert.throws(()=>verifyReleaseArtifact(out),/ARTIFACT_CONFIGURATION_MISMATCH/);assert.match(check(out).stderr,/ARTIFACT_CONFIGURATION_MISMATCH: vercel.json/);});
test('generated config already includes the one exact proven platform name',t=>{const {out,config}=fixture(t);assert.equal(config.name,'phorzen-onboarding-v2-sandbox');assert.equal(verifyReleaseArtifact(out).credentialsIncluded,false);assert.equal(check(out).status,0);});

test('exact reconstructed hosted configuration matches actual canonical digest and passes strict checks',t=>{const {out,config}=fixture(t);const digest=createHash('sha256').update(canonicalJson(JSON.stringify(config))).digest('hex');assert.equal(digest,'d12bbd7f2c49e7f45bad45b5cdf26301710dc03982c45eeebf086dc74ddb75b4');writeFileSync(join(out,'vercel.json'),canonicalJson(JSON.stringify(config)));assert.equal(verifyReleaseArtifact(out).readyForPortalUse,false);assert.equal(check(out).status,0);});
test('duplicate exact platform name is still rejected',t=>{const {out,config}=fixture(t),raw=JSON.stringify(config).replace('"name":"phorzen-onboarding-v2-sandbox"','"name":"phorzen-onboarding-v2-sandbox","name":"phorzen-onboarding-v2-sandbox"');writeFileSync(join(out,'vercel.json'),raw);assert.throws(()=>verifyReleaseArtifact(out),/ARTIFACT_JSON_DUPLICATE_KEY/);assert.match(check(out).stderr,/ARTIFACT_JSON_DUPLICATE_KEY/);});
