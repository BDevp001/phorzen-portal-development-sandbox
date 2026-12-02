# Developer Guide - Phorzen Portal

Yeh guide naye developer ko current project ka overview deta hai. Neeche **actual code** ka haal likha hai; jahan koi cheez maujood/active nahi, usay alag se mention kiya gaya hai.

## Project ka short overview

- Yeh onboarding aur payer-enrollment workflow portal hai.
- Local development **synthetic demo data** par hoti hai; yeh real client records nahi hain.
- Main browser UI `web/` mein, business rules aur TypeScript contracts `src/domain/` mein, local server `server/` mein, aur guarded hosted adapter `staging/` mein hain.
- Node.js 22+ chahiye. Local synthetic preview ke liye `npm run dev:internal:synthetic` hai.

## Roles aur users

- **Client:** Apne practice ke documents, applications, activity aur support conversations dekhta hai; requested document upload kar sakta hai.
- **Staff:** Assigned practice ka work dekhta hai; documents review karta hai, submissions aur payer follow-ups record karta hai, aur support handle karta hai.
- **Supervisor:** Authorized scope mein staff work oversee karta hai.
- **Admin:** Management/configuration aur authorized practices ka broader scope; kuch admin-only actions/screens bhi hain.
- **System:** Background/local workflow identity; public user nahi aur workspace mein sign in nahi karta.
- **Payer:** Enrollment ka external party/data hai. Current code mein payer ke liye alag login role ya payer-facing screen nazar nahi aati.

### Roles aur screens ka visual map

```mermaid
flowchart LR
    Client[Client] --> C1[Documents]
    Client --> C2[Applications]
    Client --> C3[Activity]
    Client --> C4[Support]

    Staff[Staff] --> S1[Current work / tasks]
    Staff --> S2[Documents]
    Staff --> S3[Applications]
    Staff --> S4[Support]

    Supervisor[Supervisor] --> StaffScope[Authorized staff scope]
    Admin[Admin] --> A1[Outbox]
    Admin --> A2[Configuration]
    Admin --> StaffScope

    Payer[Payer] -. External enrollment party; no separate portal screen found .-> Enrollment[Application / payer record]
    System[System identity] -. Internal workflow actor .-> Workflow[Local workflow actions]
```

## Login, signup aur authentication

- Local synthetic preview mein demo identities/fixture sign-in use hota hai; local workspace real user authentication nahi karta. `README.md` mein synthetic identities aur local-only fixture details hain.
- Local `/api/session` demo identities aur role list deta hai (`server/app.mjs`). Yeh production login endpoint nahi hai.
- Hosted adapter mein `/api/auth/sign-in` aur `/api/auth/sign-out` flows maujood hain (`staging/handler.mjs`, `staging/sessions.mjs`). Auth provider dependency ke zariye inject honi chahiye.
- **Signup/registration flow ya signup API route code mein nahi mili.** Supabase signup integration bhi active nahi hai.
- `package.json` mein `pg` dependency hai; Supabase JS package nahi. Hosted auth adapter Supabase Auth-compatible issuer/token checks ke liye design hua hai, magar credentials/provider nahi hain.

## Screens aur unke code

- `web/index.html` browser app ka shell hai; zyada screen HTML JavaScript template strings se banti/render hoti hai.
- Client aur internal/staff portal ka main browser flow `web/portal.mjs` mein hai. Client-specific rendering/helpers `web/client-surfaces.mjs` aur anya `web/client-*.mjs` files mein bhi hain.
- Staff workspace HTML `web/internal-workspace.mjs` render karta hai; route/screen parsing aur view projection `web/internal-model.mjs` mein hai.
- CSS `web/` mein hai: misal `client.css`, `internal.css`, `consumer.css`, `desktop.css`.
- `src/presentation/workspace.ts` ke screen contract mein client screens `documents`, `applications`, `activity`, `support`; staff screens `tasks`, `documents`, `applications`, `support`; admin ko `outbox` aur `configuration` bhi mil sakte hain. Browser portal mein dashboard/practices/action tracker/reporting jaise internal pages bhi hain.

## Main entities (data ke bunyadi objects)

Inki definitions `src/domain/model.ts` aur related model files mein hain:

- **Identity:** user/actor ID, naam, role aur authorized practice IDs.
- **Practice:** client organization/account, owner aur client identity se link.
- **Application:** provider + payer enrollment record, status, submission/effective dates aur outcome details.
- **Requirement:** application ke liye required document/proof aur uska task/cycle.
- **DocumentVersion / BlobRecord:** document ki exact version/receipt aur synthetic file content/integrity digest.
- **Task / Coverage:** kaam, owner/status; leave ke dauran limited task coverage grant.
- **Event / Receipt:** history/audit record aur saved command ka idempotent result/authorization context.
- **Thread / Message:** client-staff support conversation.
- **Notice / Reminder / LocalEffect:** simulated notice/reminder aur local-only delivery effect; real outbound delivery nahi.

### Core data entities ka visual map

```mermaid
erDiagram
    IDENTITY ||--o{ PRACTICE : client_for
    IDENTITY ||--o{ PRACTICE : owns
    PRACTICE ||--o{ APPLICATION : has
    PRACTICE ||--o{ REQUIREMENT : defines
    APPLICATION }o--o{ REQUIREMENT : needs
    REQUIREMENT ||--o{ DOCUMENT_VERSION : receives
    REQUIREMENT ||--o| TASK : tracks
    PRACTICE ||--o{ TASK : contains
    TASK ||--o{ COVERAGE : may_have
    PRACTICE ||--o{ THREAD : has
    THREAD ||--o{ MESSAGE : contains
    PRACTICE ||--o{ EVENT : records
    APPLICATION }o--o{ EVENT : outcome_history
```

Payer ka naam/ID `Application` record mein hota hai; alag `Payer` user/login entity nahi.

## Main business workflow / lifecycle

`src/domain/service.ts`, `operations.ts`, `lifecycle.ts`, `renewal.ts` aur `presentation/workspace.ts` related rules/projections rakhte hain. Aam flow:

1. Practice aur payer application/enrollment record hota hai.
2. Application ke mutabiq document requirements aur tasks bante/track hote hain.
3. Client document upload karta hai, ya staff received document record karta hai; version aur receipt details preserve hote hain.
4. Staff exact document version approve ya return karta hai. Approval/review state aur related task/history update hoti hai.
5. Ready application ki submission aur payer follow-up staff record karta hai; payer outcome/effective date evidence ke saath track ho sakti hai.
6. Baad ke lifecycle cases mein issue, maintenance, resolution ya renewal rules apply ho sakte hain. Har payer/application ka outcome alag track hota hai.

Demo/local mode mein notice, reminder aur delivery effects simulated hain; system payer ko contact ya real email send nahi karta.

### Enrollment se renewal tak

```mermaid
flowchart TD
    Start[Practice onboarding] --> App[Provider + payer application]
    App --> Req[Required documents and tasks]
    Req --> Upload[Client uploads or staff records document]
    Upload --> Review[Staff reviews exact document version]
    Review -->|Return / correction needed| Req
    Review -->|Approve| Ready{Application ready?}
    Ready -->|Not yet| Req
    Ready -->|Yes| Submit[Staff records submission]
    Submit --> FollowUp[Staff records evidence-supported payer follow-up]
    FollowUp --> Outcome[Payer outcome / effective date recorded]
    Outcome --> Maintain[Maintenance or issue resolution]
    Maintain --> Renewal[Renewal cycle when due]
    Renewal --> Req
```

## Browser request se response tak

**Screen JS (`web/`) → `fetch()` API request → route handler (`server/app.mjs` local / `staging/handler.mjs` hosted adapter) → store/service/domain rules → JSON response → browser screen update.**

- Browser se request JavaScript ke built-in `fetch()` se jaati hai.
- Local server **Node built-in `http`** use karta hai; Express installed nahi (`package.json` mein dependency nahi).
- Local API ke examples: `/api/session`, `/api/view`, `/api/workspace`, `/api/command`.
- Hosted adapter fetch-compatible handler hai; auth/session, request validation, tenant binding aur command handling staging modules mein hain.

### Browser request ka visual flow

```mermaid
sequenceDiagram
    actor User as Client ya Staff
    participant UI as Browser UI (web/ JS)
    participant API as Local API (server/app.mjs)
    participant Domain as Domain rules (src/domain/)
    participant Store as Local store (server/store.mjs)
    User->>UI: Screen par action karta hai
    UI->>API: fetch() se API request bhejta hai
    API->>Domain: Role, scope aur workflow rules apply
    Domain->>Store: Allowed change read/write
    Store-->>Domain: Updated result
    Domain-->>API: Result / error
    API-->>UI: JSON response
    UI-->>User: Updated screen dikhata hai
```

## Database, Supabase aur Vercel ki current status

- Local preview `server/store.mjs` ke file-backed ya synthetic in-memory mode par chal sakta hai; run configuration/slice par depend karta hai.
- `staging/postgres-store.mjs` mein Postgres adapter code hai. `pg` package listed hai, magar adapter injected pool/provider maangta hai; local preview is wajah se live DB se automatically connect nahi hota.
- Supabase project/client SDK active connection is repository mein configured nahi. Staging config Supabase-compatible Auth/Postgres endpoints ko validate karne ki boundaries rakhti hai, lekin provider aur credentials absent hain.
- Vercel adapter/entrypoint files hain (`api/index.mjs`, `staging/`, `staging-hosted/`), lekin `verifiedRuntimeTarget.enabled` **false** hai. README ke mutabiq Vercel deployment/project ya hosted runtime configured nahi.
- Is liye repo mein hosted integration ka kuch adapter code hona, active Supabase/Vercel/database connection hone ke barabar nahi.

```mermaid
flowchart LR
    Dev[Developer] --> Local[Local synthetic preview]
    Local --> LocalAPI[Node built-in HTTP server]
    LocalAPI --> Synthetic[Local synthetic state]

    Hosted[Hosted adapter code] -. Disabled target; providers/credentials absent .-> Vercel[Vercel runtime]
    Vercel -. Would require separately reviewed provider setup .-> Supabase[Supabase-compatible Auth / Postgres]
```

## Developer ke liye entry files

- `README.md` - local start, synthetic identities aur safety boundaries.
- `package.json` - scripts aur dependencies (`pg` runtime dependency).
- `web/portal.mjs` - browser orchestration, API fetches aur role-aware portal rendering.
- `web/internal-workspace.mjs` - staff/internal screen templates.
- `server/app.mjs` - local Node HTTP API routes.
- `server/store.mjs` - local persistence and command boundary.
- `src/domain/model.ts` - core entities, roles aur state types.
- `src/domain/service.ts` - core domain commands/authorization flow.
- `src/domain/operations.ts`, `lifecycle.ts`, `renewal.ts` - operations aur lifecycle rules.
- `staging/handler.mjs`, `staging/deployment.mjs` - inactive/guarded hosted adapter implementation.

## Safety boundaries yaad rakhein

- Sirf synthetic local fixtures use karein.
- Authentication, authorization, tenant/practice scope, session ownership, acknowledgements, integrity aur strict TLS checks ko preserve karein.
- Hosted runtime ko enable, live database migrate, scheduled jobs/outbound messages activate, ya cloud project change na karein; yeh normal local development ka hissa nahi.
- Environment files, credentials, client records, uploads, exports, logs ya screenshots repository mein copy na karein.
