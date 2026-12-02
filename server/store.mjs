import {
  mkdirSync,
  existsSync,
  readFileSync,
  openSync,
  writeFileSync,
  fsyncSync,
  closeSync,
  renameSync,
  chmodSync,
  unlinkSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { createHash } from "node:crypto";
import { syntheticSeed } from "../build/domain/seed.js";
import {
  execute,
  recover,
  view,
  advanceLocalClock,
  resolveActionLink,
} from "../build/domain/service.js";
import { documentInteractions } from "../build/presentation/document-feedback.js";
import { workspace } from "../build/presentation/workspace.js";

export const runtime = {
  now: () => new Date().toISOString(),
  digest: (content) => createHash("sha256").update(content).digest("hex"),
};
// Single-process synchronous transactions: business state, synthetic bytes, audit,
// notices and receipts are written together to one atomic snapshot before reply.
export class FileStore {
  constructor(path, clock = runtime, options = {}) {
    this.path = resolve(path);
    this.runtime = clock;
    this.beforeCommit = options.beforeCommit;
    this.recoveryMarker = `${this.path}.audit-recovery-required.json`;
    this.failureSinkPath =
      options.failureSinkPath ??
      resolve(dirname(this.path), "audit-persistence-failures.json");
    this.auditBlocked = existsSync(this.recoveryMarker);
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
    this.lockPath = `${this.path}.lock`;
    try {
      const lock = openSync(this.lockPath, "wx", 0o600);
      writeFileSync(lock, String(process.pid));
      closeSync(lock);
      this.ownsLock = true;
    } catch (error) {
      if (error.code === "EEXIST")
        throw new Error(
          "Local state is already locked. Stop the other V2 process; do not run simultaneous writers.",
        );
      throw error;
    }
    try {
      if (existsSync(this.path)) {
        this.state = JSON.parse(readFileSync(this.path, "utf8"));
        if (
          this.state.schemaVersion !== 1 ||
          this.state.settings?.delivery !== "local-simulation" ||
          this.state.settings?.taskDistribution !== false ||
          !Array.isArray(this.state.blobs) ||
          this.state.blobs.some((b) => b.synthetic !== true)
        )
          throw new Error(
            "Unsupported or unsafe state; no automatic migration/reset.",
          );
      } else {
        this.state = (options.seed ?? syntheticSeed)();
        this.persist(this.state);
      }
    } catch (error) {
      this.close();
      throw error;
    }
  }
  persist(state) {
    const tmp = `${this.path}.tmp`;
    const fd = openSync(tmp, "w", 0o600);
    try {
      writeFileSync(fd, JSON.stringify(state, null, 2));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    chmodSync(tmp, 0o600);
    if (this.beforeCommit) this.beforeCommit(state);
    renameSync(tmp, this.path);
    // Persist directory entry where the platform supports it.
    let directory;
    try {
      directory = openSync(dirname(this.path), "r");
      fsyncSync(directory);
    } catch {
    } finally {
      if (directory !== undefined) closeSync(directory);
    }
  }
  command(input) {
    const outcome = execute(this.state, input, this.runtime);
    if (!outcome.replayed) {
      try {
        this.persist(outcome.state);
      } catch (error) {
        // Audit is in the same snapshot as the domain write. No audit -> no domain commit.
        // This separate failure sink contains only bounded fixed diagnostics, no payload.
        this.auditBlocked = true;
        this.recordPersistenceFailure();
        throw error;
      }
      this.state = outcome.state;
      // A repaired, explicitly retried command has its own durable audit. Only
      // then clear the recovery latch; restarting alone cannot resume auto work.
      try {
        if (existsSync(this.recoveryMarker)) unlinkSync(this.recoveryMarker);
        this.auditBlocked = false;
      } catch {
        this.auditBlocked = true;
      }
    }
    return { result: outcome.result, replayed: outcome.replayed };
  }
  view(actorId, practiceId) {
    return view(this.state, actorId, practiceId);
  }
  workspace(actorId, options = {}) {
    return workspace(this.state, actorId, {
      ...options,
      auditBlocked: this.auditBlocked,
    });
  }
  documentInteractions(actorId, options = {}) {
    return documentInteractions(this.state, actorId, options);
  }
  resolveAction(actorId, threadId, linkId) {
    return resolveActionLink(this.state, actorId, threadId, linkId);
  }
  recover(actorId, key) {
    return recover(this.state, actorId, key);
  }
  tick() {
    if (this.auditBlocked) return { changed: false, auditBlocked: true };
    const outcome = advanceLocalClock(this.state, this.runtime);
    if (outcome.changed) {
      try {
        this.persist(outcome.state);
        this.state = outcome.state;
      } catch (error) {
        this.auditBlocked = true;
        this.recordPersistenceFailure();
        throw error;
      }
    }
    return { changed: outcome.changed };
  }
  recordPersistenceFailure() {
    try {
      const path = this.failureSinkPath;
      const prior = existsSync(path)
        ? JSON.parse(readFileSync(path, "utf8"))
        : null;
      const at = this.runtime.now();
      const report = {
        jobId: "local-domain-audit-persistence",
        stage: "atomic-snapshot",
        environment: "local-v2",
        recipient: "Fahad · local owner sink",
        firstAt: prior?.firstAt ?? at,
        lastAt: at,
        occurrences: (prior?.occurrences ?? 0) + 1,
        diagnostics: "ATOMIC_AUDIT_PERSISTENCE_FAILED",
        retryDetails:
          "Fix local persistence, then prompt user to retry unchanged draft with same operation key. No business change committed.",
      };
      writeFileSync(
        this.recoveryMarker,
        JSON.stringify({
          required: true,
          environment: "local-v2",
          at,
          diagnostics: "ATOMIC_AUDIT_PERSISTENCE_FAILED",
        }),
        { mode: 0o600 },
      );
      writeFileSync(path, JSON.stringify(report, null, 2), { mode: 0o600 });
    } catch {
      process.stderr.write(
        "Local audit persistence failure; local failure sink unavailable. No domain commit.\n",
      );
    }
  }
  close() {
    if (this.ownsLock) {
      try {
        unlinkSync(this.lockPath);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      this.ownsLock = false;
    }
  }
}
