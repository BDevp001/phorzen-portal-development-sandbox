import test from 'node:test';import assert from 'node:assert/strict';
import {X509Certificate,createHash} from 'node:crypto';import {checkServerIdentity} from 'node:tls';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';import {execFileSync,spawnSync} from 'node:child_process';
import {databaseCa} from '../staging-hosted/database-ca.mjs';
import {databaseTarget,poolOptions,createPgProvider} from '../staging-hosted/pg-provider.mjs';
const uri=`postgresql:${'//'}${databaseTarget.role}.${databaseTarget.projectRef}:SYNTHETIC_ONLY@${databaseTarget.host}:6543/postgres?sslmode=verify-full`;
test('database public CA exactly matches verified browser evidence and is a valid self-signed CA',()=>{
 assert.equal(createHash('sha256').update(databaseCa).digest('hex'),'700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7');
 const x=new X509Certificate(databaseCa);assert.equal(x.fingerprint256.replaceAll(':',''),'807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA');assert.equal(x.ca,true);assert.equal(x.subject,x.issuer);assert.equal(x.verify(x.publicKey),true);assert.match(x.subject,/Supabase Root 2021 CA/);assert(Date.parse(x.validFrom)<=Date.now()&&Date.parse(x.validTo)>Date.now());assert(!databaseCa.includes('PRIVATE KEY'));
});
test('public CA is scoped to the exact database TLS object; verification and hostname cannot be overridden',()=>{
 for(const mode of ['require','verify-full']){const o=poolOptions(uri.replace('verify-full',mode));assert.deepEqual(o.ssl,{rejectUnauthorized:true,servername:databaseTarget.host,ca:databaseCa});assert.equal(o.connectionString,undefined);assert.equal(o.enableChannelBinding,true);assert.equal(o.host,databaseTarget.host);}
 for(const extra of ['sslrootcert=x','sslcert=x','sslkey=x','rejectUnauthorized=false','ca=x'])assert.throws(()=>poolOptions(uri+'&'+extra),e=>e.code==='DATABASE_CONFIGURATION_INVALID');
 assert.throws(()=>poolOptions(uri.replace(databaseTarget.host,'wrong.example.invalid')),e=>e.code==='DATABASE_CONFIGURATION_INVALID');
});
test('database TLS options are byte-preserved except for the exact fixed public CA addition',()=>{
 const original=readFileSync(new URL('./fixtures/baselines/be13f3c--staging-hosted_pg-provider.mjs.txt',import.meta.url),'utf8'),current=readFileSync(new URL('../staging-hosted/pg-provider.mjs',import.meta.url),'utf8');
 assert.equal(current.replace("import {databaseCa} from './database-ca.mjs';\n",'').replace(',ca:databaseCa',''),original);
});
test('wrong CA and wrong hostname fail cryptographic fixture verification while correct CA/host succeeds',t=>{
 const dir=mkdtempSync(join(tmpdir(),'db-ca-cryptographic-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const run=(...args)=>execFileSync('/usr/bin/openssl',args,{cwd:dir,stdio:'pipe'});
 for(const label of ['root','wrong'])run('req','-x509','-newkey','rsa:2048','-nodes','-keyout',label+'.key','-out',label+'.crt','-days','1','-subj','/CN=SYNTHETIC '+label);
 run('req','-new','-newkey','rsa:2048','-nodes','-keyout','leaf.key','-out','leaf.csr','-subj','/CN='+databaseTarget.host);
 writeFileSync(join(dir,'leaf.ext'),'subjectAltName=DNS:'+databaseTarget.host+'\nbasicConstraints=CA:FALSE\n');
 run('x509','-req','-in','leaf.csr','-CA','root.crt','-CAkey','root.key','-CAcreateserial','-out','leaf.crt','-days','1','-extfile','leaf.ext');
 const verify=ca=>spawnSync('/usr/bin/openssl',['verify','-CAfile',ca,'leaf.crt'],{cwd:dir,encoding:'utf8'});
 assert.equal(verify('root.crt').status,0);assert.notEqual(verify('wrong.crt').status,0);
 const x=new X509Certificate(readFileSync(join(dir,'leaf.crt')));assert.equal(x.checkHost(databaseTarget.host),databaseTarget.host);assert.equal(x.checkHost('wrong.example.invalid'),undefined);assert.equal(checkServerIdentity(databaseTarget.host,x.toLegacyObject()),undefined);assert.equal(checkServerIdentity('wrong.example.invalid',x.toLegacyObject()).code,'ERR_TLS_CERT_ALTNAME_INVALID');
});
test('an encrypted but unauthorized database connection stays failclosed with CA supplied',async()=>{
 for(const stream of [{encrypted:true,authorized:false},{encrypted:false,authorized:true}]){
 let released,queries=0,options;class Pool{constructor(o){options=o;}on(){}async connect(){return {connection:{stream},release(v){released=v;},async query(){queries++;}};}async end(){}}
 const p=createPgProvider({connectionString:uri,PoolImpl:Pool});const r=await p.probe();assert.equal(options.ssl.rejectUnauthorized,true);assert.equal(options.ssl.ca,databaseCa);assert.equal(r.ready,false);assert.equal(r.connected,false);assert.equal(r.code,'DATABASE_TLS_REQUIRED');assert.equal(r.productionReady,false);assert.equal(released,true);assert.equal(queries,0);await p.close();
 }
});
