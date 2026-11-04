/** Offline synthetic mapping-contract rehearsal. Not an importer or production validator. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

if (process.argv.length > 2) throw new Error('Arbitrary input is disabled; this rehearsal accepts its fixed synthetic fixture only.');
const contract = JSON.parse(readFileSync(new URL('./synthetic-import-contract.json', import.meta.url), 'utf8'));
const fixture = JSON.parse(readFileSync(new URL('./rehearsal-cases.json', import.meta.url), 'utf8'));
assert.equal(contract.mode, 'synthetic-rehearsal-only');
assert.equal(contract.realImportEnabled, false);
assert.equal(contract.remoteAccessEnabled, false);
assert.equal(fixture.synthetic, true);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const baselineHash = hash(fixture.legacySnapshot);

// This projection does not convert records or create domain events. It only reports
// mapping blockers against the fixed synthetic fixture and preserves its source envelope.
function inspectSynthetic(snapshot) {
  const sourceEnvelope = structuredClone(snapshot);
  const ids = new Set();
  const unresolvedForeignKeys = [];
  const unsupportedValues = [];
  const unknownMetadata = [];
  const collections = ['practices', 'providers', 'applications', 'documents', 'tasks', 'historicalEvents'];
  for (const collection of collections) {
    for (const row of snapshot[collection]) {
      assert.equal(typeof row.id, 'string');
      assert(row.id.startsWith('synthetic-'), 'Fixture identity must be explicitly synthetic');
      assert(!ids.has(row.id), 'Duplicate fixture ID');
      ids.add(row.id);
    }
  }
  const providerIds = new Set(snapshot.providers.map(row => row.id));
  const clientIds = new Set(snapshot.practices.map(row => row.clientProfileId));
  const documentIds = new Set(snapshot.documents.map(row => row.id));
  for (const row of snapshot.applications) {
    if (!providerIds.has(row.provider_id)) unresolvedForeignKeys.push({id: row.id, field: 'provider_id'});
    if (!clientIds.has(row.client_id)) unresolvedForeignKeys.push({id: row.id, field: 'client_id'});
    if (row.submission_proof_document_id !== null && !documentIds.has(row.submission_proof_document_id)) unresolvedForeignKeys.push({id: row.id, field: 'submission_proof_document_id'});
    if (![...contract.selectableLifecycleValues, ...contract.historicalReaderValues].includes(row.status)) unsupportedValues.push({id: row.id, field: 'status', value: row.status});
  }
  for (const row of snapshot.documents) {
    for (const field of ['reviewerId', 'reviewedAt', 'historicalVersions']) {
      if (row[field] === null) unknownMetadata.push({id: row.id, field});
    }
  }
  for (const row of snapshot.historicalEvents) {
    if (row.occurredAt === null) unknownMetadata.push({id: row.id, field: 'occurredAt'});
  }
  for (const row of snapshot.practices) {
    if (row.displayZone === null) unknownMetadata.push({id: row.id, field: 'displayZone'});
  }
  return {
    sourceEnvelope,
    report: {
      mode: contract.mode,
      realImportEnabled: false,
      rowCounts: Object.fromEntries(collections.map(name => [name, snapshot[name].length])),
      preservedFieldHash: hash(sourceEnvelope),
      unresolvedForeignKeys,
      unsupportedValues,
      unknownMetadata,
      generatedEvents: [],
      generatedTasks: [],
      outboundEffects: [],
    },
  };
}

let checks = 0;
const check = (label, fn) => { fn(); checks++; return label; };
const passed = [];
const {sourceEnvelope, report} = inspectSynthetic(fixture.legacySnapshot);
passed.push(check('Legacy source envelope is lossless and unchanged', () => {
  assert.deepEqual(sourceEnvelope, fixture.legacySnapshot);
  assert.equal(hash(fixture.legacySnapshot), baselineHash);
  assert.equal(report.preservedFieldHash, baselineHash);
}));
passed.push(check('Legacy active/no-proof application is not downgraded', () => {
  const app = sourceEnvelope.applications[0];
  assert.equal(app.status, 'Active in Network');
  assert.equal(app.network_participation, 'in_network');
  assert.equal(app.submission_proof_document_id, null);
  assert.equal(app.submitted_at, '2026-06-04T10:30:00.000Z');
  assert.equal(app.submission_tracking_id, 'SYNTHETIC-OLD-REF-07');
  assert.equal(app.submitted_over_phone, true);
  assert.deepEqual(report.generatedTasks, []);
  assert.deepEqual(report.generatedEvents, []);
}));
passed.push(check('Historical totals and actual actor remain unverified source observations', () => {
  assert.deepEqual(sourceEnvelope.historicalTotals, {submissions: 7, payerDenials: 2, staffActorId: 'synthetic-staff-old', verification: 'legacy-as-stored'});
  assert.equal(sourceEnvelope.tasks[1].completedBy, 'synthetic-staff-old');
  assert.equal(sourceEnvelope.tasks[0].dueAt, '2026-11-02T09:00:00.000Z');
}));
passed.push(check('Unknown review and occurrence metadata stays unknown', () => {
  const doc = sourceEnvelope.documents[0];
  assert.equal(doc.status, 'Approved');
  assert.equal(doc.reviewerId, null);
  assert.equal(doc.reviewedAt, null);
  assert.equal(doc.historicalVersions, null);
  assert.equal(sourceEnvelope.historicalEvents[0].occurredAt, null);
  assert.equal(sourceEnvelope.practices[0].displayZone, null);
  assert.equal(report.unknownMetadata.length, 5);
}));
passed.push(check('Foreign-key inspection reports orphans without repairing data', () => {
  const sample = structuredClone(fixture.legacySnapshot);
  sample.applications[0].provider_id = 'synthetic-missing-provider';
  const inspected = inspectSynthetic(sample);
  assert.deepEqual(inspected.report.unresolvedForeignKeys, [{id: 'synthetic-application-active', field: 'provider_id'}]);
  assert.equal(inspected.sourceEnvelope.applications[0].provider_id, 'synthetic-missing-provider');
  assert.equal(report.unresolvedForeignKeys.length, 0);
}));
passed.push(check('Unknown lifecycle values retain exact spelling and whitespace', () => {
  const sample = structuredClone(fixture.legacySnapshot);
  const status = fixture.cases.find(row => row.id === 'unknown-lifecycle-string').sourceStatus;
  sample.applications[0].status = status;
  const inspected = inspectSynthetic(sample);
  assert.equal(inspected.sourceEnvelope.applications[0].status, status);
  assert.equal(inspected.report.unsupportedValues[0].value, status);
}));
passed.push(check('Deferred and outbound features remain disabled', () => {
  assert.deepEqual(contract.defaultFlags, {futureTaskDistribution: false, realImport: false, outboundDelivery: false, expiryAutomation: false});
  assert.deepEqual(report.outboundEffects, []);
}));
passed.push(check('Required future scenarios and duplicate evidence boundary are explicit', () => {
  assert.equal(fixture.cases.length, 11);
  assert.deepEqual(contract.historicalDuplicateIdentity, ['same_real_payer_event', 'same_application_scope', 'same_occurred_date', 'matching_evidence']);
  assert(contract.forbiddenImportEffects.includes('infer_review'));
  assert(contract.forbiddenImportEffects.includes('delete_duplicate_hypothesis'));
  assert(contract.approvedDecisionIds.includes('D-147'));
}));
console.log(JSON.stringify({ok: true, checks, passed, report, limits: 'Contract/fixture rehearsal only. No importer, database integration, real data copy, source deployment verification or production migration tested.'}, null, 2));
