import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { executeRenewal, renewalProjection, tickRenewalAdminNotices } from '../build/domain/renewal.js';
import { syntheticSeed } from '../build/domain/seed.js';
import { authorize } from '../build/domain/service.js';
import { DomainError } from '../build/domain/model.js';

const NOW = '2026-10-28T14:00:00.000Z', A = 'app-avery-united', B = 'app-jordan-aetna';
const STAFF = 'staff-maya', ADMIN = 'admin-robin', SUP = 'supervisor-jules', OTHER = 'staff-noah', CLIENT = 'client-avery';
const denied = (fn, code) => assert.throws(fn, error => error?.code === code);
const ctx = {
  authorize,
  nextId(s, prefix) { return `${prefix}-${++s.serial}`; },
  event(s, rt, actor, practiceId, type, summary, extra = {}) {
    const record = { id: this.nextId(s, 'event'), practiceId, actorId: actor.id, type, summary, occurredAt: rt.now(), recordedAt: rt.now(), clientVisible: true, details: {}, credit: null, ...extra };
    s.events.push(record); return record;
  },
  approvedEvidence(s, app, versionId) {
    const version = s.versions.find(version => version.id === versionId);
    const requirement = s.requirements.find(requirement => requirement.id === version?.requirementId);
    const blob = s.blobs.find(blob => blob.id === version?.blobId);
    if (!version || !requirement || !blob || requirement.practiceId !== app.practiceId || !requirement.applicationIds.includes(app.id) || version.status !== 'approved' || !version.valid || !version.reviewerId || !version.reviewedAt) throw new DomainError('INVALID_EVIDENCE', 'Reviewed scoped evidence required.');
    return { versionId, requirementId: requirement.id, blobId: blob.id, digest: blob.digest, approvedBy: version.reviewerId, approvedAt: version.reviewedAt, applicationId: app.id };
  },
};
function harness() {
  let state = syntheticSeed(), now = NOW, n = 0;
  const runtime = { now: () => now, digest: content => createHash('sha256').update(content).digest('hex') };
  return {
    get state() { return state; }, time(value) { now = value; },
    run(command) { const working = structuredClone(state); const c = { actorId: STAFF, key: `renewal-test-${++n}`, ...command }; const actor = working.identities.find(actor => actor.id === c.actorId); const result = executeRenewal(working, c, runtime, actor, ctx); state = working; return result; },
    tick() { const working = structuredClone(state); const changed = tickRenewalAdminNotices(working, runtime, ctx); state = working; return changed; },
  };
}
const record = (h, extra = {}) => h.run({ type: 'renewal.record', applicationId: A, episodeKey: 'SYN-RENEWAL-2027', reference: 'SYN-PAYER-RENEWAL-REFERENCE', ...extra });
const maintenance = (h, enabled = true, extra = {}) => h.run({ actorId: ADMIN, type: 'maintenance.set', practiceId: 'p1', enabled, reason: 'Synthetic per-client maintenance authorization.', ...extra });
const start = (h, episodeId, extra = {}) => h.run({ type: 'renewal.start', episodeId, ...extra });
const work = (h, episodeId, extra = {}) => h.run({ type: 'renewal.record-work', episodeId, occurredAt: NOW, reference: 'SYN-RENEWAL-CALL-1', summary: 'Payer renewal requirements were confirmed with a case reference.', ...extra });

test('older state and client projection remain unchanged without operations', () => {
  const h = harness(), before = structuredClone(h.state);
  assert.equal(h.tick(), false); assert.deepEqual(h.state, before);
  assert.equal(renewalProjection(h.state, 'p1', false), undefined);
  assert.equal(h.state.operations, undefined);
});

test('maintenance defaults off and only a currently scoped administrator can change it', () => {
  const h = harness(); assert.equal(renewalProjection(h.state, 'p1', true).maintenanceEnabled, false);
  for (const actorId of [STAFF, SUP, CLIENT]) denied(() => maintenance(h, true, { actorId }), 'FORBIDDEN');
  h.state.identities.find(actor => actor.id === ADMIN).practiceIds = ['p2'];
  denied(() => maintenance(h), 'FORBIDDEN'); assert.equal(h.state.operations, undefined);
  h.state.identities.find(actor => actor.id === ADMIN).practiceIds = ['p1', 'p2'];
  maintenance(h); assert.equal(h.state.operations.maintenanceByPractice.p1.enabled, true);
  assert.equal(h.state.operations.maintenanceByPractice.p2, undefined);
  const before = structuredClone(h.state); maintenance(h); assert.deepEqual(h.state, before);
});

test('proof-backed unknown dates remain unknown without universal renewal or reminder intervals', () => {
  const h = harness(), appBefore = structuredClone(h.state.applications);
  const result = record(h), episode = h.state.operations.renewals[0];
  assert.equal(episode.id, result.episodeId); assert.equal(episode.dateBasis, 'unknown');
  for (const field of ['dueAt', 'sourceAt', 'cycleMonths', 'remindAdminAt', 'taskId']) assert.equal(episode[field], undefined);
  assert.equal(episode.workCycle, 0); assert.deepEqual(episode.originalEnrollment, { status: 'Pending' });
  assert.deepEqual(h.state.applications, appBefore); assert.equal(h.tick(), false);
  denied(() => start(h, result.episodeId), 'MAINTENANCE_DISABLED');
  assert.equal(h.state.tasks.filter(task => task.kind === 'renewal').length, 0);
});

test('source dates, cycle lengths and reminder instants can be independently known while due date stays unknown', () => {
  const h = harness(); record(h, { actorId: ADMIN, sourceAt: '2026-09-15T10:00:00Z', remindAdminAt: '2026-10-01T10:00:00Z' });
  assert.equal(h.state.operations.renewals[0].dueAt, undefined); assert.equal(h.tick(), false);
  record(h, { episodeKey: 'SYN-CYCLE-ONLY', cycleMonths: 12 });
  assert.equal(h.state.operations.renewals[1].dateBasis, 'unknown'); assert.equal(h.state.operations.renewals[1].dueAt, undefined);
});

test('calculation retains exact UTC day, time, milliseconds and supplied cycle', () => {
  const h = harness(); record(h, { sourceAt: '2026-04-30T10:11:12.123Z', cycleMonths: 6, calculationBasis: 'utc-calendar-months' });
  const episode = h.state.operations.renewals[0]; assert.equal(episode.dueAt, '2026-10-30T10:11:12.123Z'); assert.equal(episode.dateBasis, 'calendar-months');
  assert.equal(episode.sourceAt, '2026-04-30T10:11:12.123Z'); assert.equal(episode.cycleMonths, 6); assert.equal(episode.calculationBasis, 'utc-calendar-months');
  assert.equal(episode.remindAdminAt, undefined);
});

test('Jan31, leap day and impossible calendar instants fail closed instead of normalizing to month end', () => {
  for (const [sourceAt, cycleMonths] of [['2026-01-31T12:00:00Z', 1], ['2024-02-29T12:00:00Z', 12], ['2026-08-31T12:00:00Z', 1]]) {
    const h = harness(), before = structuredClone(h.state);
    denied(() => record(h, { sourceAt, cycleMonths, calculationBasis: 'utc-calendar-months' }), 'DATE_BASIS_REQUIRED'); assert.deepEqual(h.state, before);
  }
  const h = harness(); denied(() => record(h, { sourceAt: '2026-02-30T12:00:00Z', cycleMonths: 1, calculationBasis: 'utc-calendar-months' }), 'INVALID_TIME');
  denied(() => record(h, { dueAt: '2027-02-29T12:00:00Z' }), 'INVALID_TIME');
  denied(() => record(h, { sourceAt: '2026-02-20' }), 'INVALID_TIME');
});

test('a genuinely supplied explicit due instant resolves an ambiguous month basis without inventing a default', () => {
  const h = harness(); record(h, { sourceAt: '2026-01-31T12:00:00Z', cycleMonths: 1, dueAt: '2026-02-27T16:00:00Z' });
  assert.equal(h.state.operations.renewals[0].dueAt, '2026-02-27T16:00:00.000Z'); assert.equal(h.state.operations.renewals[0].dateBasis, 'explicit');
  record(h, { episodeKey: 'SYN-EXACT-YEAR', sourceAt: '2026-01-31T12:00:00Z', cycleMonths: 12, calculationBasis: 'utc-calendar-months' });
  assert.equal(h.state.operations.renewals[1].dueAt, '2027-01-31T12:00:00.000Z');
});

test('invalid supplied cycle lengths are rejected and offset timestamps normalize before UTC-day calculation', () => {
  const h = harness(); for (const cycleMonths of [0, -1, 1.5, '12', null, Infinity]) denied(() => record(h, { cycleMonths }), 'INVALID_INPUT');
  record(h, { sourceAt: '2026-04-30T23:30:00-02:00', cycleMonths: 1, calculationBasis: 'utc-calendar-months' });
  assert.equal(h.state.operations.renewals[0].sourceAt, '2026-05-01T01:30:00.000Z'); assert.equal(h.state.operations.renewals[0].dueAt, '2026-06-01T01:30:00.000Z');
});

test('renewal recording rejects unsupported notes, client actors, unassigned staff and wrong application proof', () => {
  const h = harness(); denied(() => record(h, { reference: undefined }), 'PROOF_REQUIRED');
  for (const actorId of [CLIENT, OTHER]) denied(() => record(h, { actorId }), 'FORBIDDEN');
  denied(() => record(h, { applicationId: B, reference: undefined, versionId: 'version-license-1' }), 'INVALID_EVIDENCE');
  h.state.versions[0].valid = false;
  denied(() => record(h, { reference: undefined, versionId: 'version-license-1' }), 'INVALID_EVIDENCE');
  assert.equal(h.state.operations, undefined);
});

test('reviewed proof snapshot and original enrollment remain immutable when later source records change', () => {
  const h = harness(); h.state.applications[0].status = 'Active in Network'; h.state.applications[0].submittedAt = '2025-04-01T12:00:00Z';
  record(h, { reference: undefined, versionId: 'version-license-1' });
  const snapshot = structuredClone(h.state.operations.renewals[0]); h.state.blobs[0].digest = 'later-change'; h.state.versions[0].reviewerId = ADMIN; h.state.applications[0].status = 'Approved';
  assert.deepEqual(h.state.operations.renewals[0], snapshot); assert.equal(snapshot.proofSnapshot.digest, 'seed-fixture');
  assert.deepEqual(snapshot.originalEnrollment, { status: 'Active in Network', submittedAt: '2025-04-01T12:00:00Z' });
});

test('episode keys deduplicate identical facts and reject conflicting facts without rewriting history', () => {
  const h = harness(); const first = record(h, { dueAt: '2027-04-01T12:00:00Z' }), before = structuredClone(h.state);
  const retry = record(h, { dueAt: '2027-04-01T12:00:00Z' }); assert.equal(retry.episodeId, first.episodeId); assert.deepEqual(h.state, before);
  for (const change of [{ reference: 'SYN-OTHER-PROOF' }, { dueAt: '2027-05-01T12:00:00Z' }, { sourceAt: '2026-04-01T12:00:00Z' }, { actorId: ADMIN, remindAdminAt: NOW }]) denied(() => record(h, { dueAt: '2027-04-01T12:00:00Z', ...change }), 'SOURCE_EVENT_CONFLICT');
  assert.deepEqual(h.state, before);
  record(h, { applicationId: B, dueAt: '2027-04-01T12:00:00Z' }); assert.equal(h.state.operations.renewals.length, 2);
});

test('starting renewal upserts one current-owner task with the known actual deadline', () => {
  const h = harness(); maintenance(h); const episode = record(h, { dueAt: '2027-04-01T12:00:00Z' });
  const first = start(h, episode.episodeId), second = start(h, episode.episodeId);
  assert.equal(first.taskId, second.taskId); assert.equal(h.state.tasks.filter(task => task.kind === 'renewal').length, 1);
  const task = h.state.tasks.find(task => task.id === first.taskId); assert.equal(task.ownerId, STAFF); assert.equal(task.dueAt, '2027-04-01T12:00:00.000Z'); assert.equal(task.maintenanceRequired, true);
  assert.equal(h.state.operations.renewals[0].workCycle, 1);
  denied(() => start(h, episode.episodeId, { actorId: OTHER }), 'FORBIDDEN');
});

test('disabling maintenance holds exact pending task and deadline; reenabling resumes the same task', () => {
  const h = harness(); maintenance(h); const episode = record(h, { dueAt: '2027-01-02T12:00:00Z' }), pending = start(h, episode.episodeId);
  const taskBefore = structuredClone(h.state.tasks.find(task => task.id === pending.taskId));
  maintenance(h, false); assert.deepEqual(h.state.tasks.find(task => task.id === pending.taskId), taskBefore);
  assert.equal(renewalProjection(h.state, 'p1', true).renewals[0].maintenanceHeld, true);
  denied(() => work(h, episode.episodeId), 'MAINTENANCE_DISABLED'); denied(() => start(h, episode.episodeId), 'MAINTENANCE_DISABLED');
  maintenance(h); assert.equal(start(h, episode.episodeId).taskId, pending.taskId); assert.equal(h.state.operations.renewals[0].workCycle, 1);
  assert.deepEqual(h.state.tasks.find(task => task.id === pending.taskId), taskBefore);
});

test('actual proof-supported work completes exact cycle once without changing application status or submission credits', () => {
  const h = harness(); maintenance(h); const beforeApps = structuredClone(h.state.applications); const beforeCredit = h.state.events.filter(event => event.credit === 'submission').length;
  const episode = record(h), pending = start(h, episode.episodeId); const first = work(h, episode.episodeId), retry = work(h, episode.episodeId);
  assert.equal(first.workId, retry.workId); assert.equal(h.state.operations.renewals[0].workLog.length, 1);
  const task = h.state.tasks.find(task => task.id === pending.taskId); assert.equal(task.status, 'complete'); assert.equal(task.completedBy, STAFF); assert.equal(task.completedAt, NOW);
  assert.deepEqual(h.state.applications, beforeApps); assert.equal(h.state.events.filter(event => event.credit === 'submission').length, beforeCredit);
  assert(h.state.events.filter(event => event.type.startsWith('renewal.')).every(event => event.credit === null && event.clientVisible === false));
  denied(() => work(h, episode.episodeId, { reference: 'SYN-NEW-WORK' }), 'SOURCE_EVENT_CONFLICT');
  const next = start(h, episode.episodeId); assert.notEqual(next.taskId, pending.taskId); assert.equal(h.state.operations.renewals[0].workCycle, 2);
  work(h, episode.episodeId, { reference: 'SYN-NEW-WORK' }); assert.equal(h.state.operations.renewals[0].workLog.length, 2);
});

test('work requires maintenance, an explicitly started exact task, actual proof, a real date and a specific summary', () => {
  const h = harness(); maintenance(h); const episode = record(h); denied(() => work(h, episode.episodeId), 'TASK_REQUIRED'); start(h, episode.episodeId);
  denied(() => work(h, episode.episodeId, { taskId: 'task-w9' }), 'TASK_REQUIRED');
  denied(() => work(h, episode.episodeId, { reference: undefined }), 'PROOF_REQUIRED');
  denied(() => work(h, episode.episodeId, { occurredAt: '2026-10-29T14:00:00Z' }), 'INVALID_TIME');
  denied(() => work(h, episode.episodeId, { summary: ' ' }), 'INVALID_INPUT');
  assert.equal(h.state.operations.renewals[0].workLog.length, 0);
});

test('task-specific leave coverage can log only the exact urgent renewal task and preserves actual actor', () => {
  const h = harness(); maintenance(h); const episode = record(h), pending = start(h, episode.episodeId); const otherEpisode = record(h, { episodeKey: 'SYN-OTHER-CYCLE' }), other = start(h, otherEpisode.episodeId);
  h.state.practices[0].ownerOnLeave = true; h.state.coverage.push({ practiceId: 'p1', taskId: pending.taskId, actorId: OTHER, assignedBy: SUP, reason: 'Synthetic urgent leave coverage.' });
  denied(() => start(h, otherEpisode.episodeId, { actorId: OTHER }), 'FORBIDDEN');
  denied(() => work(h, otherEpisode.episodeId, { taskId: other.taskId, actorId: OTHER }), 'FORBIDDEN');
  work(h, episode.episodeId, { actorId: OTHER, taskId: pending.taskId });
  assert.equal(h.state.operations.renewals[0].workLog[0].actorId, OTHER); assert.equal(h.state.tasks.find(task => task.id === pending.taskId).ownerId, STAFF);
  assert.equal(h.state.tasks.find(task => task.id === pending.taskId).completedBy, OTHER);
});

test('whole-practice owner change affects new work while historic actual actor remains unchanged', () => {
  const h = harness(); maintenance(h); const episode = record(h); start(h, episode.episodeId); work(h, episode.episodeId);
  h.state.practices[0].ownerId = OTHER; const next = start(h, episode.episodeId, { actorId: OTHER });
  assert.equal(h.state.tasks.find(task => task.id === next.taskId).ownerId, OTHER);
  work(h, episode.episodeId, { actorId: OTHER, reference: 'SYN-NEW-OWNER-WORK' });
  assert.deepEqual(h.state.operations.renewals[0].workLog.map(work => work.actorId), [STAFF, OTHER]);
  denied(() => start(h, episode.episodeId), 'FORBIDDEN');
});

test('explicit admin reminder triggers once even with maintenance off and creates no staff work or delivery effects', () => {
  const h = harness(); const initialTasks = structuredClone(h.state.tasks), effects = structuredClone(h.state.effects), notices = structuredClone(h.state.notices);
  record(h, { actorId: ADMIN, dueAt: '2027-04-01T12:00:00Z', remindAdminAt: '2026-11-01T09:00:00Z' }); assert.equal(h.tick(), false);
  h.time('2026-11-01T09:00:00Z'); assert.equal(h.tick(), true); assert.equal(h.tick(), false);
  assert.equal(h.state.operations.adminNotices.length, 1); assert.equal(h.state.operations.adminNotices[0].kind, 'renewal-admin'); assert.equal(h.state.operations.adminNotices[0].state, 'simulated');
  assert.deepEqual(h.state.tasks, initialTasks); assert.deepEqual(h.state.effects, effects); assert.deepEqual(h.state.notices, notices);
  assert.equal(h.state.operations.maintenanceByPractice.p1, undefined); assert.equal(h.state.operations.renewals[0].workLog.length, 0);
});

test('admin reminders require both a known due instant and an explicitly supplied reached reminder instant', () => {
  const h = harness(); record(h, { dueAt: '2026-10-01T12:00:00Z' }); record(h, { actorId: ADMIN, episodeKey: 'SYN-UNKNOWN-DUE', remindAdminAt: NOW }); assert.equal(h.tick(), false); assert.equal(h.state.operations.adminNotices.length, 0);
});

test('client projection hides renewals and admin notices; staff projection is scoped and detached', () => {
  const h = harness(); record(h, { actorId: ADMIN, dueAt: '2027-04-01T12:00:00Z', remindAdminAt: NOW }); h.tick();
  assert.equal(renewalProjection(h.state, 'p1', false, true), undefined);
  const staff = renewalProjection(h.state, 'p1', true); assert.equal(staff.adminNotices, undefined); assert.equal(staff.renewals.length, 1);
  assert.equal(renewalProjection(h.state, 'p2', true, true).renewals.length, 0); assert.equal(renewalProjection(h.state, 'p2', true, true).adminNotices.length, 0);
  const admin = renewalProjection(h.state, 'p1', true, true); assert.equal(admin.adminNotices.length, 1); admin.renewals[0].episodeKey = 'CHANGED-PROJECTION'; admin.adminNotices.length = 0;
  assert.equal(h.state.operations.renewals[0].episodeKey, 'SYN-RENEWAL-2027'); assert.equal(h.state.operations.adminNotices.length, 1);
});


test('month computation requires an explicit source-supported calendar basis and never selects UTC policy silently', () => {
  const h = harness(), before = structuredClone(h.state);
  denied(() => record(h, { sourceAt: '2026-04-15T12:00:00Z', cycleMonths: 12 }), 'DATE_BASIS_REQUIRED');
  denied(() => record(h, { sourceAt: '2026-04-15T12:00:00Z', cycleMonths: 12, calculationBasis: 'assume-month-end' }), 'DATE_BASIS_REQUIRED');
  assert.deepEqual(h.state, before);
  record(h, { sourceAt: '2026-04-15T12:00:00Z', cycleMonths: 12, dueAt: '2027-04-16T10:00:00Z' });
  assert.equal(h.state.operations.renewals[0].calculationBasis, undefined);
  assert.equal(h.state.operations.renewals[0].dateBasis, 'explicit');
  assert.equal(h.state.operations.renewals[0].dueAt, '2027-04-16T10:00:00.000Z');
});


const schedule = (h, episodeId, extra = {}) => h.run({ actorId: ADMIN, type: 'renewal.schedule-admin-reminder', episodeId, remindAdminAt: '2026-11-01T09:00:00Z', reason: 'Explicit administrator reminder timing for this synthetic episode.', ...extra });

test('initial reminder timing and later schedules require explicit current admin authority', () => {
  const h = harness();
  for (const actorId of [STAFF, SUP]) denied(() => record(h, { actorId, remindAdminAt: NOW }), 'FORBIDDEN');
  assert.equal(h.state.operations, undefined);
  const episode = record(h), before = structuredClone(h.state);
  for (const actorId of [STAFF, SUP, CLIENT]) denied(() => schedule(h, episode.episodeId, { actorId }), 'FORBIDDEN');
  assert.deepEqual(h.state, before);
  schedule(h, episode.episodeId);
  const stored = h.state.operations.renewals[0];
  assert.equal(stored.remindAdminAt, undefined);
  assert.deepEqual(stored.adminReminderSchedule, { at: '2026-11-01T09:00:00.000Z', changedAt: NOW, changedBy: ADMIN, reason: 'Explicit administrator reminder timing for this synthetic episode.' });
});

test('admin scheduling preserves original renewal source facts, enrollment history and unknown-date semantics', () => {
  const h = harness(); h.state.applications[0].submittedAt = '2025-01-02T12:00:00Z';
  const episode = record(h, { versionId: 'version-license-1', dueAt: '2027-01-02T12:00:00Z' });
  const original = structuredClone(h.state.operations.renewals[0]), apps = structuredClone(h.state.applications);
  schedule(h, episode.episodeId); const { adminReminderSchedule, ...after } = h.state.operations.renewals[0];
  assert.deepEqual(after, original); assert.deepEqual(h.state.applications, apps); assert.equal(h.state.operations.maintenanceByPractice.p1, undefined);
  const unknown = record(h, { episodeKey: 'SYN-SCHEDULE-UNKNOWN-DUE' }); schedule(h, unknown.episodeId, { remindAdminAt: NOW });
  assert.equal(h.state.operations.renewals[1].dueAt, undefined); assert.equal(h.state.operations.renewals[1].dateBasis, 'unknown'); assert.equal(h.tick(), false);
});

test('an explicit admin schedule supersedes initial timing while each episode still creates one local notice only', () => {
  const h = harness(); const episode = record(h, { actorId: ADMIN, dueAt: '2027-01-02T12:00:00Z', remindAdminAt: NOW });
  schedule(h, episode.episodeId); assert.equal(h.tick(), false);
  assert.equal(h.state.operations.renewals[0].remindAdminAt, NOW);
  h.time('2026-11-01T09:00:00Z'); assert.equal(h.tick(), true); assert.equal(h.tick(), false);
  h.time('2026-11-02T09:00:00Z'); assert.equal(h.tick(), false);
  assert.equal(h.state.operations.adminNotices.length, 1); assert.equal(h.state.tasks.filter(task => task.kind === 'renewal').length, 0);
});
