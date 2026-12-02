import {fileURLToPath} from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {containsPackageSecret,verifyArtifact} from '../staging/package-artifact.mjs';
import {releaseTarget,buildReleaseArtifact,verifyReleaseArtifact} from '../staging/release-artifact.mjs';
import {verifiedRuntimeTarget} from '../staging-hosted/verified-target.mjs';
const sourceRoot=resolve(fileURLToPath(new URL('..',import.meta.url))),sourceCommit='d'.repeat(40);
const fakeJwt='eyJ'+'A'.repeat(24)+'.'+'B'.repeat(24)+'.'+'C'.repeat(24);
const header=kind=>['-----BEGIN ',kind?kind+' ':'','PRIVATE KEY-----'].join('');
const markers=[['jwt',fakeJwt],['private',header('')],['rsa',header('RSA')],['ec',header('EC')],['openssh',header('OPENSSH')],['server-key','sb_'+'secret_'+'x'.repeat(24)],['personal-token','sb'+'p_'+'y'.repeat(24)]];
const approved=()=>({version:1,sourceCommit,cloudApprovalReference:'Sentinel_d94519b98adc81918e2717363162ffd1',codeReviewReference:'SYNTHETIC nonsecret review',metadata:{projectRef:verifiedRuntimeTarget.projectRef,vercelProjectId:verifiedRuntimeTarget.vercelProjectId,environmentId:verifiedRuntimeTarget.environmentId,accountEmail:'fahad@phorzen.com',teamSlug:'phorzen-s-projects',origin:'https:'+['','project-2aje7.vercel.app'].join('//'),vercelAuthenticationVerified:true,verificationReference:'/SYNTHETIC/metadata.md; operator record'}});
function fixture(t){const root=mkdtempSync(join(tmpdir(),'portal-secret-screen-'));t.after(()=>rmSync(root,{recursive:true,force:true}));const out=join(root,'artifact');return {out,build:()=>buildReleaseArtifact({sourceRoot,destination:out,sourceCommit,attestation:approved()})};}
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const failSecret=e=>e.message==='POTENTIAL_SECRET_IN_ARTIFACT';
function rejectBoth(out){assert.throws(()=>verifyArtifact(out),failSecret);assert.throws(()=>verifyReleaseArtifact(out),failSecret);try{execFileSync(process.execPath,['scripts/check-artifact.mjs'],{cwd:out,stdio:'pipe'});assert.fail('Standalone checker must reject recognized markers');}catch(e){assert.match(String(e.stderr),/POTENTIAL_SECRET_IN_ARTIFACT/);}}

for(const [name,value]of markers)for(const field of ['review','verification'])test(`RLS1 shared classifier rejects ${name} in ${field} before creating package bytes`,t=>{
 assert.equal(containsPackageSecret(value),true);const f=fixture(t),a=approved();if(field==='review')a.codeReviewReference='SYNTHETIC record '+value;else a.metadata.verificationReference='SYNTHETIC record '+value;
 assert.throws(()=>buildReleaseArtifact({sourceRoot,destination:f.out,sourceCommit,attestation:a}),/RELEASE_ATTESTATION_SECRET_SHAPE/);assert.equal(existsSync(f.out),false);
});
for(const file of ['staging-hosted/verified-target.mjs','scripts/check-artifact.mjs','README.txt'])for(const [name,value]of [['jwt',fakeJwt],['private',header('')]])test(`RLS1 final verifier and standalone checker reject rehashed ${name} in ${file}`,t=>{
 const f=fixture(t);f.build();const p=join(f.out,file),m=JSON.parse(readFileSync(join(f.out,'artifact-manifest.json'),'utf8'));
 const body=readFileSync(p,'utf8')+'\n'+(file.endsWith('.mjs')?'// ':'')+value+' SYNTHETIC ONLY\n';writeFileSync(p,body);m.sha256[file]=hash(body);writeFileSync(join(f.out,'artifact-manifest.json'),JSON.stringify(m));rejectBoth(f.out);
});
for(const [name,value]of [['jwt',fakeJwt],['private',header('')]])test(`RLS1 final verifier and standalone checker reject ${name} in already materialized manifest metadata`,t=>{
 const f=fixture(t);f.build();const p=join(f.out,'artifact-manifest.json'),m=JSON.parse(readFileSync(p,'utf8'));m.extraOperatorNote=value;writeFileSync(p,JSON.stringify(m));rejectBoth(f.out);
});
test('RLS1 JSON escaped manifest marker is screened after decoding',t=>{
 const f=fixture(t);f.build();const p=join(f.out,'artifact-manifest.json'),m=JSON.parse(readFileSync(p,'utf8'));m.extraOperatorNote=fakeJwt;const raw=JSON.stringify(m).replace(fakeJwt,fakeJwt.replaceAll('A','\\u0041'));assert.equal(containsPackageSecret(raw),false);writeFileSync(p,raw);rejectBoth(f.out);
});
test('RLS1 complete attestation screening rejects a marker outside reference fields before packaging',t=>{
 const f=fixture(t),a=approved();a.unusedOperatorNote=fakeJwt;assert.throws(()=>buildReleaseArtifact({sourceRoot,destination:f.out,sourceCommit,attestation:a}),/RELEASE_ATTESTATION_SECRET_SHAPE/);assert.equal(existsSync(f.out),false);
});
test('RLS1 strict references reject controls, escape sequences and meaningless punctuation',()=>{
 for(const value of ['SYNTHETIC\nrecord','SYNTHETIC\tmetadata','SYNTHETIC\\u0041','SYNTHETIC\u2028record','---','SYNTHETIC `code`','SYNTHETIC "+input+"'])for(const field of ['codeReviewReference','verificationReference']){const a=approved();if(field==='codeReviewReference')a[field]=value;else a.metadata[field]=value;assert.throws(()=>releaseTarget(a,sourceCommit));}
});
test('RLS1 valid ordinary references remain supported and final package self-check passes',t=>{
 const f=fixture(t);const m=f.build();assert.equal(m.credentialsIncluded,false);assert.equal(m.readyForPortalUse,false);assert.equal(verifyReleaseArtifact(f.out).sourceCommit,sourceCommit);assert.match(execFileSync(process.execPath,['scripts/check-artifact.mjs'],{cwd:f.out,encoding:'utf8'}),/hosted readiness remains unconfirmed/);
 for(const file of ['artifact-manifest.json',...Object.keys(m.sha256)])assert.equal(containsPackageSecret(readFileSync(join(f.out,file))),false);
});
