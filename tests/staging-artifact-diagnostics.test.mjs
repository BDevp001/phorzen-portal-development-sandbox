import {fileURLToPath} from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {buildReleaseArtifact,verifyReleaseArtifact} from '../staging/release-artifact.mjs';
import {verifiedRuntimeTarget} from '../staging-hosted/verified-target.mjs';
const sourceRoot=resolve(fileURLToPath(new URL('..',import.meta.url))),sourceCommit='d'.repeat(40);
function fixture(t){const dir=mkdtempSync(join(tmpdir(),'artifact-diagnostic-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const out=join(dir,'artifact');buildReleaseArtifact({sourceRoot,destination:out,sourceCommit,attestation:{version:1,sourceCommit,cloudApprovalReference:'Sentinel_d94519b98adc81918e2717363162ffd1',codeReviewReference:'SYNTHETIC diagnostic fixture',metadata:{...verifiedRuntimeTarget,accountEmail:'fahad@phorzen.com',teamSlug:'phorzen-s-projects',origin:'https:'+['','project-2aje7.vercel.app'].join('//'),vercelAuthenticationVerified:true,verificationReference:'SYNTHETIC metadata'}}});return out;}
for(const name of ['package.json','package-lock.json','api/index.mjs','static/portal.mjs','static/assets/phorzen-logo.png'])test(`hash check still blocks changed ${name} and identifies only its path`,t=>{const out=fixture(t),m=JSON.parse(readFileSync(join(out,'artifact-manifest.json')));const path=name;assert.ok(path in m.sha256);writeFileSync(join(out,path),Buffer.concat([readFileSync(join(out,path)),Buffer.from('\nSYNTHETIC_MUTATION_DO_NOT_PRINT\n')]));assert.throws(()=>verifyReleaseArtifact(out),/ARTIFACT_HASH_MISMATCH/);const r=spawnSync(process.execPath,['scripts/check-artifact.mjs'],{cwd:out,encoding:'utf8'});assert.notEqual(r.status,0);assert.ok(r.stderr.includes('ARTIFACT_HASH_MISMATCH: '+path));assert.ok(!r.stderr.includes('SYNTHETIC_MUTATION_DO_NOT_PRINT'));});
test('standalone diagnostic checker accepts an unmodified byte-exact release',t=>{const out=fixture(t),r=spawnSync(process.execPath,['scripts/check-artifact.mjs'],{cwd:out,encoding:'utf8'});assert.equal(r.status,0,r.stderr);assert.equal(verifyReleaseArtifact(out).credentialsIncluded,false);});
