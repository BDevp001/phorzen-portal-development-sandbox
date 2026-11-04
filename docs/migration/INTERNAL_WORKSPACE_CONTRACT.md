# Internal workspace compatibility contract

No persisted schema, SQL, domain command or original-data import is added by this presentation slice. Workspace contractVersion1 and authoritative actor/binding/practice checks remain unchanged. New rows are disposable projections of currently authorized requirements, exact versions, applications, tasks and known semantic events. Queue visibility is not completion or earned work credit.

| Legacy/current fact | Internal presentation contract |
| --- | --- |
| Original employee-role UI versus V2 staff role | Conceptual display mapping only; no identity or permission migration is performed |
| Current pending review version | One current-version review row; exact version ID passed to ordinary review command |
| Approved version invalidated or replaced | Historical earned action retained; old evidence labelled invalidated/prior; readiness uses accepted domain gate |
| Staff adds externally received file | Uploader and on-behalf-of client preserved; receipt remains separate from review |
| Generic activity labelled submission | No initial-submission count inferred; known confirmed payer.submitted semantics required |
| Unknown occurred-at or all started-at missing | Preserve unknown source history; no invented reporting day, duration, today-credit or submission |
| Whole-practice transfer | Open responsibility follows new owner; completed events credit actual historical actor |
| Urgent temporary task grant ends after completion | Receipt-only recovery may still be requested; current server receipt/binding authorization remains mandatory; no expanded view/write access |
| Pending command on a different visible practice | Same actor/operation proof required; no automatic re-entry or cross-context write retry |

Synthetic contract cases are in internal-workspace.test.mjs and internal-recovery.test.mjs, alongside retained six migration rehearsals. These are mapping/rehearsal assertions, not actual migrations or real-data reconciliation.
