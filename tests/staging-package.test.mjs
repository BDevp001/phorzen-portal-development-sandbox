import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,symlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {buildArtifact,verifyArtifact} from '../staging/package-artifact.mjs';
const revision='0'.repeat(40);
function setup(t){const root=mkdtempSync(join(tmpdir(),'portal-package-')),source=join(root,'source'),out=join(root,'artifact');mkdirSync(join(source,'api'),{recursive:true});t.after(()=>rmSync(root,{recursive:true,force:true}));return {root,source,out,put(name,body){const p=join(source,name);mkdirSync(resolve(p,'..'),{recursive:true});writeFileSync(p,body);},build(){return buildArtifact({sourceRoot:source,destination:out,sourceCommit:revision});}};}
test('package follows runtime imports and excludes unrelated local data/docs/test fixtures',t=>{
  const f=setup(t);f.put('api/index.mjs',"export {default} from '../staging/runtime.mjs';\n");f.put('staging/runtime.mjs',"import {createHash} from 'node:crypto';\nexport default {fetch:()=>new Response('unavailable',{status:503})};\n");
  f.put('data/state.json','SYNTHETIC unrelated state');f.put('tests/fixture.mjs','SYNTHETIC test only');f.put('.env.local','SYNTHETIC excluded config');
  const m=f.build();assert.equal(m.readyForPortalUse,false);assert.equal(m.credentialsIncluded,false);assert.equal(Object.keys(m.sha256).some(p=>p.startsWith('data/')||p.startsWith('tests/')||p.startsWith('.env')),false);assert.equal(existsSync(join(f.out,'staging/runtime.mjs')),true);verifyArtifact(f.out);
});
test('package verifier build command is portable and unconfigured handler remains 503',async t=>{
  const f=setup(t);f.put('api/index.mjs',"export default {fetch:()=>new Response(JSON.stringify({ok:false,confirmed:false}),{status:503})};\n");f.build();
  const output=execFileSync(process.execPath,['scripts/check-artifact.mjs'],{cwd:f.out,encoding:'utf8'});assert.match(output,/providers are not installed/);
  const entry=await import(pathToFileURL(join(f.out,'api/index.mjs')).href);const r=await entry.default.fetch(new Request('https://example.invalid'));assert.equal(r.status,503);assert.equal((await r.json()).confirmed,false);
});
test('package output content manifest is deterministic for identical source',t=>{
  const f=setup(t);f.put('api/index.mjs','export default {};\n');const a=f.build(),b=buildArtifact({sourceRoot:f.source,destination:join(f.root,'artifact2'),sourceCommit:revision});assert.deepEqual(a,b);
});
test('package never overwrites an existing output',t=>{
  const f=setup(t);f.put('api/index.mjs','export default {};\n');f.build();const before=readFileSync(join(f.out,'artifact-manifest.json'),'utf8');assert.throws(()=>f.build(),/DESTINATION_EXISTS/);assert.equal(readFileSync(join(f.out,'artifact-manifest.json'),'utf8'),before);
});
test('package destination cannot be the source or inside it',t=>{
  const f=setup(t);f.put('api/index.mjs','export default {};\n');for(const destination of [f.source,join(f.source,'output')])assert.throws(()=>buildArtifact({sourceRoot:f.source,destination,sourceCommit:revision}),/DESTINATION_MUST_BE_OUTSIDE_SOURCE/);
});
for(const name of ['../data/state.mjs','../tests/helper.mjs','../staging/seed.mjs','../staging/fixture.mjs','../.env.local.mjs'])test(`package refuses reachable forbidden module ${name}`,t=>{
  const f=setup(t);f.put('api/index.mjs',`export {default} from '${name}';`);f.put(name.slice(3),'export default {};');assert.throws(()=>f.build(),/FORBIDDEN_RUNTIME_PATH/);assert.equal(existsSync(f.out),false);
});
test('package refuses a relative import escaping source without reading it',t=>{
  const f=setup(t);f.put('api/index.mjs',"export {default} from '../../outside.mjs';");writeFileSync(join(f.root,'outside.mjs'),'export default {};');assert.throws(()=>f.build(),/RUNTIME_PATH_ESCAPE/);assert.equal(existsSync(f.out),false);
});
test('package refuses symlinked runtime module',t=>{
  const f=setup(t);f.put('api/index.mjs',"export {default} from '../runtime.mjs';");writeFileSync(join(f.root,'outside.mjs'),'export default {};');symlinkSync(join(f.root,'outside.mjs'),join(f.source,'runtime.mjs'));assert.throws(()=>f.build(),/RUNTIME_PATH_ESCAPE/);
});
test('package refuses dynamic imports and undeclared package dependencies',t=>{
  const f=setup(t);f.put('api/index.mjs',"export default await import('../runtime.mjs');");assert.throws(()=>f.build(),/DYNAMIC_IMPORT_REQUIRES_REVIEW/);
  // Generate prohibited fixture text; this test never imports a DB package.
  f.put('api/index.mjs',["import pg ","from ","'pg'; export default pg;"].join(''));assert.throws(()=>f.build(),/UNPINNED_RUNTIME_DEPENDENCY/);
});
test('package detects a recognized secret-shaped runtime literal without printing it',t=>{
  const f=setup(t);f.put('api/index.mjs',`export default '${'sb_secret_'+'x'.repeat(24)}';`);assert.throws(()=>f.build(),/POTENTIAL_SECRET_IN_RUNTIME/);assert.equal(existsSync(f.out),false);
});
test('package verification rejects changed bytes, extra environment files and symlinks',t=>{
  const f=setup(t);f.put('api/index.mjs','export default {};\n');f.build();writeFileSync(join(f.out,'api/index.mjs'),'changed');assert.throws(()=>verifyArtifact(f.out),/ARTIFACT_HASH_MISMATCH/);
  writeFileSync(join(f.out,'api/index.mjs'),'export default {};\n');writeFileSync(join(f.out,'.env.local'),'SYNTHETIC extra');assert.throws(()=>verifyArtifact(f.out),/ARTIFACT_FILESET_MISMATCH/);rmSync(join(f.out,'.env.local'));symlinkSync(join(f.source,'api/index.mjs'),join(f.out,'linked.mjs'));assert.throws(()=>verifyArtifact(f.out),/ARTIFACT_SYMLINK/);
});
test('package has no target link, cron, environment values or production domain assignment',t=>{
  const f=setup(t);f.put('api/index.mjs','export default {};\n');f.build();const v=JSON.parse(readFileSync(join(f.out,'vercel.json'),'utf8'));assert.equal(v.crons,undefined);assert.equal(v.env,undefined);assert.equal(v.alias,undefined);assert.equal(existsSync(join(f.out,'.vercel')),false);assert.equal(JSON.parse(readFileSync(join(f.out,'package.json'),'utf8')).dependencies,undefined);
});
test('UI artifact includes verified static presentation and excludes local identities/provenance',t=>{
 const f=setup(t);f.put('api/index.mjs','export default {};\n');
 f.put('web/r15-provenance.json',JSON.stringify({copiedPresentationAssets:{}}));f.put('web/index.html','<!doctype html><title>Sandbox</title>');f.put('web/portal.mjs','export const safe=true;');f.put('testing-local/fixture-app.mjs','fixture identities never deployed');
 const m=f.build();assert.equal(m.ui.included,true);assert.equal(m.ui.staticFiles,2);assert.equal(existsSync(join(f.out,'static/index.html')),true);assert.equal(existsSync(join(f.out,'testing-local')),false);assert.equal(existsSync(join(f.out,'static/r15-provenance.json')),false);
 assert.deepEqual(JSON.parse(readFileSync(join(f.out,'vercel.json'),'utf8')).rewrites,[{source:'/api/:path*',destination:'/api/index'}]);assert.match(readFileSync(join(f.out,'README.txt'),'utf8'),/providers are NOT installed/);verifyArtifact(f.out);
});
test('UI artifact rejects a changed frozen presentation asset before creating output',t=>{
 const f=setup(t);f.put('api/index.mjs','export default {};\n');f.put('web/r15-provenance.json',JSON.stringify({copiedPresentationAssets:{'consumer.css':'0'.repeat(64)}}));f.put('web/consumer.css','changed');assert.throws(()=>f.build(),/FROZEN_R15_ASSET_CHANGED/);assert.equal(existsSync(f.out),false);
});
test('inactive-source package cannot silently include activated runtime under an unconfigured manifest',t=>{const f=setup(t);f.put('api/index.mjs',"export {verifiedRuntimeTarget as default} from '../staging-hosted/verified-target.mjs';");f.put('staging-hosted/verified-target.mjs','export const verifiedRuntimeTarget={enabled:true,};');assert.throws(()=>f.build(),/RUNTIME_ACTIVATION_REQUIRES_RELEASE_REVIEW/);assert.equal(existsSync(f.out),false);});
