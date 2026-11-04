import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { instant, businessMinutesBetween, staffCreditDay } from '../build/domain/time.js';
import { execute } from '../build/domain/service.js';
import { syntheticSeed } from '../build/domain/seed.js';

const invalid=(value,field='sourceTime')=>assert.throws(()=>instant(value,field),error=>error?.code==='INVALID_TIME'&&error.message.includes(field));

test('R4 impossible month/day combinations reject before any calendar normalization',()=>{
  for(const at of ['2026-02-30T12:00:00Z','2026-04-31T12:00:00Z','2026-06-31T12:00:00Z','2026-09-31T12:00:00Z','2026-11-31T12:00:00Z','2026-01-32T12:00:00Z','2026-00-12T12:00:00Z','2026-13-12T12:00:00Z','2026-01-00T12:00:00Z'])invalid(at);
});

test('Gregorian century leap rules preserve real leap days and reject impossible ones',()=>{
  for(const year of ['2026','1900','2100'])invalid(`${year}-02-29T12:00:00Z`);
  for(const year of ['2024','2000','2400','0000'])assert.equal(instant(`${year}-02-29T12:00:00Z`),`${year}-02-29T12:00:00.000Z`);
  assert.equal(instant('0096-02-29T12:00:00Z'),'0096-02-29T12:00:00.000Z');
  invalid('0100-02-29T12:00:00Z');
});

test('impossible clock fields reject including 24:00 and leap-second normalization',()=>{
  for(const at of ['2026-01-01T24:00:00Z','2026-01-01T24:01:00Z','2026-01-01T25:00:00Z','2026-01-01T12:60:00Z','2026-01-01T12:00:60Z','2026-01-01T12:00:99Z','2026-01-01T-1:00:00Z'])invalid(at);
});

test('invalid or missing explicit offsets reject without accepting locale-dependent input',()=>{
  for(const at of ['2026-01-01T12:00:00+24:00','2026-01-01T12:00:00-24:00','2026-01-01T12:00:00+05:60','2026-01-01T12:00:00-00:60','2026-01-01T12:00:00+5:00','2026-01-01T12:00:00+0500','2026-01-01T12:00:00','2026-01-01','Jan 1 2026 12:00 UTC','2026-01-01 12:00:00Z',' 2026-01-01T12:00:00Z','2026-01-01T12:00:00Z '])invalid(at);
  for(const at of [null,undefined,0,{},[],true])invalid(at);
});

test('valid offset-local dates crossing UTC day and year remain valid',()=>{
  const cases=[
    ['2026-01-01T00:15:00+14:00','2025-12-31T10:15:00.000Z'],
    ['2026-12-31T23:45:00-12:00','2027-01-01T11:45:00.000Z'],
    ['2024-02-29T00:15:00+05:45','2024-02-28T18:30:00.000Z'],
    ['2024-02-29T23:45:00-03:30','2024-03-01T03:15:00.000Z'],
    ['2026-10-28T17:40:00+05:00','2026-10-28T12:40:00.000Z'],
    ['2026-01-01T00:00:00-00:00','2026-01-01T00:00:00.000Z'],
    ['2026-01-01T00:00:00+00:00','2026-01-01T00:00:00.000Z'],
    ['0000-01-01T00:15:00+01:00','-000001-12-31T23:15:00.000Z'],
  ];
  for(const [source,expected] of cases)assert.equal(instant(source),expected);
});

test('valid fractional seconds and minute-precision ISO input retain canonical UTC behavior',()=>{
  assert.equal(instant('2026-10-28T12:40:00.1Z'),'2026-10-28T12:40:00.100Z');
  assert.equal(instant('2026-10-28T12:40:00.123Z'),'2026-10-28T12:40:00.123Z');
  assert.equal(instant('2026-10-28T18:25:00.123456+05:45'),'2026-10-28T12:40:00.123Z');
  assert.equal(instant('2026-10-28T18:25+05:45'),'2026-10-28T12:40:00.000Z');
  invalid('2026-10-28T12:40:.123Z');invalid('2026-10-28T12:40:00.Z');
});

test('valid fixed-offset instants remain distinct across a repeated DST wall-clock hour',()=>{
  assert.equal(instant('2026-11-01T01:30:00-05:00'),'2026-11-01T06:30:00.000Z');
  assert.equal(instant('2026-11-01T01:30:00-06:00'),'2026-11-01T07:30:00.000Z');
  // An explicit source offset is not an inferred IANA-zone claim. Do not reject
  // a real instant by guessing a location's wall-clock DST rules.
  assert.equal(instant('2026-03-08T02:30:00-06:00'),'2026-03-08T08:30:00.000Z');
  assert.equal(staffCreditDay(instant('2026-10-27T23:30:00-04:00')),'2026-10-28');
});

test('business-time calculation preserves real elapsed minutes through spring and fall DST changes',()=>{
  const calendar={timeZone:'America/Chicago',weekdays:[0],openMinute:60,closeMinute:240,holidays:[],response:{value:1,unit:'hours'}};
  assert.equal(businessMinutesBetween('2026-03-08T01:00:00-06:00','2026-03-08T04:00:00-05:00',calendar),120);
  assert.equal(businessMinutesBetween('2026-11-01T01:00:00-05:00','2026-11-01T04:00:00-06:00',calendar),240);
  assert.throws(()=>businessMinutesBetween('2026-02-30T12:00:00Z','2026-03-02T13:00:00Z',calendar),e=>e.code==='INVALID_TIME');
});

test('invalid receipt date cannot create document bytes, task, audit or receipt mutation',()=>{
  const state=syntheticSeed(),before=structuredClone(state),rt={now:()=> '2026-10-28T12:40:00.000Z',digest:value=>createHash('sha256').update(value).digest('hex')};
  for(const receivedAt of ['2026-02-30T12:00:00Z','2026-04-31T12:00:00+05:00']){
    assert.throws(()=>execute(state,{actorId:'client-avery',key:'invalid-receipt-operation',type:'upload',requirementId:'req-w9',source:'portal',fileName:'synthetic-invalid-time.txt',receivedAt,syntheticContent:'SYNTHETIC invalid date must not save'},rt),e=>e.code==='INVALID_TIME');
    assert.deepEqual(state,before);
  }
});

test('invalid actual work date cannot create verified followup or shift-credit audit',()=>{
  const state=syntheticSeed(),before=structuredClone(state),rt={now:()=> '2026-10-28T12:40:00.000Z',digest:value=>createHash('sha256').update(value).digest('hex')};
  assert.throws(()=>execute(state,{actorId:'staff-maya',key:'invalid-occurred-operation',type:'followup.record',applicationId:'app-avery-united',reference:'SYN-INVALID-TIME',summary:'Must not be credited.',occurredAt:'2026-02-29T12:00:00Z'},rt),e=>e.code==='INVALID_TIME');
  assert.deepEqual(state,before);
});
