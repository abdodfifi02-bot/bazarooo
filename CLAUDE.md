# Claude Code Instructions — BAZAROOO

## Mission
Prepare and complete **BAZAROOO as a standalone application**. It is not a route, module, subfolder, tenant, or shared deployment of 1xPLAYERR.

## Non-negotiable isolation rules
- Do not open, edit, deploy, or change any 1xPLAYERR repository, domain, Cloudflare Worker, Pages project, DNS record, or Supabase project.
- BAZAROOO has its own GitHub repository, deployment, custom domain, environment variables, Supabase project/database, Auth users, storage buckets, and admin roles.
- Never reuse 1xPLAYERR Supabase credentials, tables, Auth users, storage buckets, secrets, or wallet/payment data.
- Keep all BAZAROOO changes inside this repository. Do not add BAZAROOO routes to 1xPLAYERR.
- Never commit `.env`, `.dev.vars`, service-role keys, PayPal secrets, OAuth secrets, database URLs, user records, password hashes, or payment proofs.

## User decisions
- Account model: **separate**. A BAZAROOO user is not automatically a 1xPLAYERR user; no cross-app SSO or shared identity.
- Development workflow: **Claude Code**.
- Hosting target: Cloudflare, with a BAZAROOO-only Worker/Pages deployment and a separate custom domain selected by the owner.
- Preserve the current BAZAROOO product/UI and existing repository history where possible. Do not redesign or rebuild without a concrete technical need.

## Verified starting architecture (from this repository)
- Frontend: React 19, Vite 8, TypeScript, Tailwind CSS v4, PWA.
- Current application server: Express in `server.ts`, run with `tsx server.ts`.
- A Hono Cloudflare Worker exists in `worker/`, but it currently exposes only `/api/health`, `/api/me`, and a JSON 404 for other `/api/*` routes. It does **not** run the full Express application.
- `src/server/store.ts` still reads/writes `data/sellora-db.json`; this local JSON persistence is not production-ready or suitable for a stateless Worker.
- `supabase/migrations/` contains migrations `001`–`018`; their presence does not prove they have been applied to any Supabase project.
- Express media routes still write files to local disk in some paths. Cloudflare R2 integration is partial and must be verified before relying on it.

## Required execution order
1. Inventory the app, routes, data model, roles, migrations, tests, upload flows, OAuth, and payment flows. Write a short findings report before broad changes.
2. Establish a dedicated BAZAROOO staging Supabase project. Verify its project reference in the dashboard. Do not use 1xPLAYERR credentials or database. Do not apply migrations to any project until the owner confirms the exact target reference.
3. Review migrations `001`–`018` in order for idempotency, foreign keys, RLS coverage, privilege escalation, storage policies, and compatibility with the actual TypeScript data model. Add tests for gaps before applying.
4. Replace production use of local JSON persistence with a typed Supabase repository layer. Keep JSON only as an explicitly local-development/test adapter if needed. Fail closed in production when required database configuration is missing; never silently fall back to JSON.
5. Implement and test Auth with independent BAZAROOO Supabase Auth users. Verify role assignment server-side; never trust client-provided roles or email alone for admin access. Preserve least privilege and RLS.
6. Move persistent uploads to private/public R2 buckets as appropriate. Use short-lived signed upload/download URLs, validate MIME type and size, and never expose payment proofs publicly. Do not assume local filesystem persistence on Workers.
7. Choose and implement one complete production architecture. Preferred target if feasible: Cloudflare Pages for the Vite frontend plus a BAZAROOO-only Worker API. Migrate every required Express route to Worker-compatible handlers before directing production traffic to that Worker. If full migration is not yet feasible, explicitly document and configure a separate supported Node/Express host; do not pretend the partial Worker is the backend.
8. Add independent staging and production configuration, custom-domain instructions, CORS allowlists, OAuth callback URLs, and secret setup. Use placeholders in docs only.
9. Add CI checks and run the full test suite, type checks, production build, Worker dry-run, RLS tests, and browser/integration tests. Report each result accurately.
10. Deploy staging only after explicit owner approval. Verify login, roles, product/store CRUD, media, subscriptions, payments, and admin functions. Production deployment requires a separate explicit approval.

## Cloudflare safety
- Keep Worker names unique to BAZAROOO, e.g. `bazarooo-api-staging` and `bazarooo-api`; never reuse or overwrite `1xplayerr`, `ghazaaa`, or any 1xPLAYERR resource.
- Do not change DNS until the owner supplies and confirms the exact BAZAROOO domain.
- Use `wrangler secret put` for secrets. Do not print secret values in logs or reports.
- Run `wrangler deploy --dry-run` before any deployment. Do not deploy production without explicit approval.

## GitHub safety
- Work only in this BAZAROOO repository and a dedicated feature branch / pull request.
- Do not force-push, rewrite history, delete branches, or merge without approval.
- CI must run on pull requests and pushes. Do not commit generated build output or secrets.

## Required final report
List changed files, tests run and their real results, unresolved blockers, exact external resources that still need owner setup, and whether anything was deployed. Never describe the app as production-ready unless all critical flows have been verified against staging.
