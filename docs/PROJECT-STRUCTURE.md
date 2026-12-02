# Live hosted system: request hierarchy

```text
LIVE USER'S BROWSER
└── Vercel-hosted portal UI
    ├── web/index.html                     HTML shell
    ├── web/portal.mjs                     one browser controller
    │   ├── web/portal-model.mjs            client screen model
    │   ├── web/internal-model.mjs           staff/supervisor/admin route + model
    │   ├── web/client-surfaces.mjs           client screen rendering
    │   ├── web/internal-workspace.mjs        staff/supervisor/admin rendering
    │   └── web/*.css                       shared styling and responsive layout
    └── fetch('/api/...')                   same-origin Vercel API requests
        └── VERCEL SERVERLESS API
            ├── api/index.mjs               Vercel function entry
            ├── staging-hosted/runtime.mjs   verifies target and starts runtime
            ├── staging-hosted/composition.mjs wires hosted providers/adapters
            └── staging/handler.mjs          one API route dispatcher
                ├── /api/client-data/*
                │   └── staging-hosted/client-data.mjs
                │       └── Supabase REST / PostgREST
                │           (HTTPS fetch + signed-in user's JWT + RLS)
                ├── /api/workspace, /api/staff-data/*
                │   └── staging-hosted/staff-data.mjs
                │       └── Supabase REST / PostgREST
                │           (HTTPS fetch + signed-in user's JWT + RLS)
                ├── /api/command, /api/recovery, /api/session
                │   └── staging/postgres-store.mjs
                │       └── staging-hosted/pg-provider.mjs
                │           └── Supabase PostgreSQL pool (TLS)
                ├── /api/auth/*
                │   └── staging-hosted/auth-provider.mjs
                │       └── Supabase Auth
                └── /api/storage/*
                    └── staging-hosted/upload-broker.mjs + object-provider.mjs
                        └── private Supabase Storage
```

## Single owners

- **Browser route and API-call owner:** `web/portal.mjs`. UI views/models are split into the files shown above, but there is one browser controller.
- **Vercel API entry:** `api/index.mjs`.
- **API route owner:** `staging/handler.mjs`. Routes are declared once and dispatched to injected providers.
- **Hosted client data owner:** `staging-hosted/client-data.mjs`.
- **Hosted staff, supervisor, and admin data owner:** `staging-hosted/staff-data.mjs`.
- **Hosted relational command-store owner:** `staging/postgres-store.mjs`, using the TLS-protected pool in `staging-hosted/pg-provider.mjs`.
- **Hosted auth and private files:** `staging-hosted/auth-provider.mjs` and `staging-hosted/upload-broker.mjs` / `object-provider.mjs`.

The client/staff/admin table reads use Supabase REST with the user's JWT. The domain command store uses the PostgreSQL pool. These are two deliberate database access paths under the same Vercel API and auth boundary; they are not duplicate browser routes or screen logic. Keep role-specific UI in the shared screen modules, and do not add another API handler for a role.

## Checked-in deployment state

This source tree's `staging-hosted/verified-target.mjs` currently has `enabled: false`. The live hierarchy above describes the hosted code path when the approved deployment target is enabled; this checkout alone does not prove that a separate live Vercel deployment is active or using this exact revision.
