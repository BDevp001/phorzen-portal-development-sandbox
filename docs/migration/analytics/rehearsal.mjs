// Fixed synthetic inspection only; never a historical correction or importer.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
if(process.argv.length>2)throw Error('Arbitrary source/import input disabled.');
const read=n=>JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8')),fixture=read('./fixture.json'),contract=read('./contract.json');
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex'),before=hash(fixture),passed=[];
const check=(name,fn)=>{fn();passed.push(name);};
const observations=fixture.activities.map(row=>({sourceId:row.id,applicationId:row.applicationId,classification:'unknown-actual-send',sourcePreserved:true}));
check('Only fixed synthetic fixture; no importer or historical rewrite',()=>{assert.equal(fixture.synthetic,true);assert.equal(contract.realImportEnabled,false);assert.equal(contract.historicalRewriteEnabled,false);});
check('Verified generic submission labels across four other statuses do not prove actual sending',()=>{assert(fixture.activities.slice(0,4).every(a=>a.activity_type==='submission'&&a.verified));assert.deepEqual(fixture.activities.slice(0,4).map(a=>a.toStatus),['Dependent On','Active in Network','Approved','In Review']);assert(observations.every(o=>o.classification==='unknown-actual-send'));});
check('Application Submitted label alone still cannot supply missing occurrence/evidence',()=>{assert.equal(fixture.activities[4].toStatus,'Application Submitted');assert.equal(fixture.activities[4].occurredAt,null);assert.equal(observations[4].classification,'unknown-actual-send');});
check('Repeated applications do not authorize event erasure or guessed duplicate counts',()=>{assert.equal(fixture.activities.length,5);assert.equal(new Set(fixture.activities.map(a=>a.applicationId)).size,4);assert.equal(observations.length,5);assert.equal(new Set(observations.map(o=>o.sourceId)).size,5);});
check('Missing human start times remain unknown despite case creation/completion times',()=>{assert(fixture.workItems.every(w=>w.started_at===null));assert.equal(fixture.unknownSourceTotals.humanTouchMinutes,null);assert.notEqual(fixture.workItems[0].created_at,fixture.workItems[0].completed_at);});
check('No invented historical submission total, occurrence, shift or credit',()=>{assert.equal(fixture.unknownSourceTotals.actualInitialSubmissions,null);assert(fixture.activities.every(a=>a.occurredAt===null));assert.equal(contract.initialSubmissionEvidence.length,4);});
check('New event semantics distinguish initial send, resend, supplement, status, confirmation and activation',()=>{assert.equal(Object.keys(contract.newEventKinds).length,6);assert.equal(new Set(Object.values(contract.newEventKinds)).size,6);assert(contract.newEventKinds.fullResubmission.includes('not implemented'));});
check('All original source values and rows remain unchanged after inspection',()=>{assert.equal(hash(fixture),before);});
console.log(JSON.stringify({ok:true,checks:passed.length,passed,sourceHash:before,observations,actualInitialSubmissions:null,humanTouchMinutes:null,generatedSubmissionEvents:[],generatedCredits:[],outboundEffects:[],realImportEnabled:false},null,2));
