import {fileURLToPath} from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {buildReleaseArtifact,verifyReleaseArtifact,releaseTarget} from '../staging/release-artifact.mjs';
import {buildArtifact} from '../staging/package-artifact.mjs';
import {verifiedRuntimeTarget} from '../staging-hosted/verified-target.mjs';
const sourceRoot=resolve(fileURLToPath(new URL('..',import.meta.url))),sourceCommit='b'.repeat(40);
const origin='https:'+['','phorzen-onboarding-v2-sandbox.vercel.app'].join('//');
const approved=()=>({version:1,sourceCommit,cloudApprovalReference:'Sentinel_d94519b98adc81918e2717363162ffd1',codeReviewReference:'SYNTHETIC explicitly recorded release review',metadata:{projectRef:verifiedRuntimeTarget.projectRef,vercelProjectId:verifiedRuntimeTarget.vercelProjectId,environmentId:verifiedRuntimeTarget.environmentId,accountEmail:'fahad@phorzen.com',teamSlug:'phorzen-s-projects',origin,vercelAuthenticationVerified:true,verificationReference:'SYNTHETIC browser metadata only'}});
function fixture(t){const dir=mkdtempSync(join(tmpdir(),'portal-release-'));t.after(()=>rmSync(dir,{force:true,recursive:true}));return {dir,out:join(dir,'artifact')};}
const readManifest=out=>JSON.parse(readFileSync(join(out,'artifact-manifest.json'),'utf8'));
test('protected validation package activates only packaged target, preserving inactive source and honest readiness',t=>{
 const f=fixture(t),before=readFileSync(join(sourceRoot,'staging-hosted/verified-target.mjs'),'utf8');
 const m=buildReleaseArtifact({sourceRoot,destination:f.out,sourceCommit,attestation:approved()});
 assert.equal(m.defaultCompositionConfigured,true);assert.equal(m.readyForPortalUse,false);assert.equal(m.hostedValidationPending,true);assert.equal(m.credentialsIncluded,false);assert.equal(m.externalDelivery,false);assert.equal(m.includesLocalIdentities,false);
 assert.equal(m.activation.target.enabled,true);assert.equal(m.activation.target.origin,origin);assert.equal(readFileSync(join(sourceRoot,'staging-hosted/verified-target.mjs'),'utf8'),before);assert.equal(verifiedRuntimeTarget.enabled,false);
 assert.equal(verifyReleaseArtifact(f.out).sourceCommit,sourceCommit);
 assert.match(execFileSync(process.execPath,['scripts/check-artifact.mjs'],{cwd:f.out,encoding:'utf8'}),/hosted readiness remains unconfirmed/);
 const v=JSON.parse(readFileSync(join(f.out,'vercel.json'),'utf8'));assert.equal(v.env,undefined);assert.equal(v.alias,undefined);assert.equal(v.crons,undefined);
});
for(const [name,change]of [
 ['missing approval',a=>delete a.cloudApprovalReference],
 ['wrong approval',a=>a.cloudApprovalReference='SYNTHETIC unrelated authorization'],
 ['missing release review',a=>delete a.codeReviewReference],
 ['source review mismatch',a=>a.sourceCommit='c'.repeat(40)],
 ['missing browser metadata',a=>delete a.metadata.verificationReference],
 ['unprotected deployment',a=>a.metadata.vercelAuthenticationVerified=false],
 ['wrong account',a=>a.metadata.accountEmail='SYNTHETIC-wrong@synthetic.invalid'],
 ['wrong team',a=>a.metadata.teamSlug='SYNTHETIC-other'],
 ['protected live ref',a=>a.metadata.projectRef='eytylcxdpdurkiulwfsw'],
 ['old Vercel project',a=>a.metadata.vercelProjectId='prj_wjdxGPF3h9tVg4wWMxDBnd6i3LUV'],
 ['wrong environment',a=>a.metadata.environmentId='SYNTHETIC-other'],
 ['missing origin',a=>delete a.metadata.origin],
 ['insecure origin',a=>a.metadata.origin=origin.replace('https:','http:')],
 ['origin path',a=>a.metadata.origin=origin+'/path'],
 ['origin query',a=>a.metadata.origin=origin+'?SYNTHETIC=1'],
 ['origin lookalike',a=>a.metadata.origin=origin+'.example.invalid'],
 ['origin credentials',a=>a.metadata.origin=origin.replace('https:','https:').replace('//','//SYNTHETIC:ONLY@')],
 ['multiline reference',a=>a.codeReviewReference='SYNTHETIC\nforged'],
 ['secret-shaped reference',a=>a.codeReviewReference='sb_'+'secret_SYNTHETIC_ONLY']
])test(`release validation rejects ${name} before creating an artifact`,t=>{const f=fixture(t),a=approved();change(a);assert.throws(()=>buildReleaseArtifact({sourceRoot,destination:f.out,sourceCommit,attestation:a}));assert.equal(existsSync(f.out),false);});
test('ordinary packaging stays inactive and release builder never overwrites an existing package',t=>{const f=fixture(t);const m=buildArtifact({sourceRoot,destination:f.out,sourceCommit}),before=readFileSync(join(f.out,'artifact-manifest.json'),'utf8');assert.equal(m.defaultCompositionConfigured,false);assert.throws(()=>buildReleaseArtifact({sourceRoot,destination:f.out,sourceCommit,attestation:approved()}),/DESTINATION_EXISTS/);assert.equal(readFileSync(join(f.out,'artifact-manifest.json'),'utf8'),before);});
test('release build checker rejects changed manifest source/activation without trusting caller configuration',t=>{const f=fixture(t);buildReleaseArtifact({sourceRoot,destination:f.out,sourceCommit,attestation:approved()});const m=readManifest(f.out);m.activation.target.origin=origin+'.example.invalid';writeFileSync(join(f.out,'artifact-manifest.json'),JSON.stringify(m));assert.throws(()=>verifyReleaseArtifact(f.out));assert.throws(()=>execFileSync(process.execPath,['scripts/check-artifact.mjs'],{cwd:f.out,stdio:'pipe'}));});
test('release verifier rejects edited runtime bytes and cannot turn a package into an accepted deployment',t=>{const f=fixture(t);buildReleaseArtifact({sourceRoot,destination:f.out,sourceCommit,attestation:approved()});writeFileSync(join(f.out,'staging-hosted/verified-target.mjs'),'export const verifiedRuntimeTarget={enabled:false};');assert.throws(()=>verifyReleaseArtifact(f.out),/ARTIFACT_HASH_MISMATCH/);});
test('release target construction is deterministic and does not retain extra input fields',()=>{const a=approved();a.metadata.unused='SYNTHETIC must not be serialized';const target=releaseTarget(a,sourceCommit);assert.equal('unused'in target,false);assert.deepEqual(target,releaseTarget(approved(),sourceCommit));assert.equal(Object.isFrozen(target),true);});
