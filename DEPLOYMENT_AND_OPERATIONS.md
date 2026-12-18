# BAZAROOO — Deployment & Operations (Preparation)

> This guide describes the intended independent deployment. It does not mean that production infrastructure is already configured or deployed.

## 1. Independent resources

BAZAROOO must use its own:
- GitHub repository and deployment pipeline.
- Custom domain (owner must confirm the exact domain before DNS changes).
- Supabase project, Auth users, database, RLS policies, and storage.
- Cloudflare Pages/Worker/R2 resources and environment secrets.
- OAuth callback configuration, payment credentials, and administrator roles.

The same Cloudflare account may host both products, but do not reuse or overwrite any 1xPLAYERR resource. Do not share any 1xPLAYERR Supabase project or credentials.

## 2. Current application architecture

- Frontend: React + Vite; build output: `dist`.
- Complete current API server: Express (`server.ts`).
- Partial edge API: Hono (`worker/`), currently only health and authenticated identity routes plus a catch-all API 404.
- Persistence: `src/server/store.ts` still uses local JSON. This is for local development only and is not production-safe.
- Media: some Express handlers still write to local disk; durable R2 integration is not complete for all flows.

**Do not deploy the frontend alone and assume the backend exists. Do not route production API traffic to the partial Worker.**

## 3. Supported deployment choices to complete

Claude Code must select and implement one of these after inspecting all API routes:

### Option A — Cloudflare Pages + complete Cloudflare Worker
- Pages hosts the Vite frontend.
- A BAZAROOO-only Worker implements all required API routes and durable storage integrations.
- The Worker must replace all production Express functionality before `/api/*` traffic is directed to it.

### Option B — Cloudflare Pages + separate Node/Express API host
- Pages hosts the Vite frontend.
- Express runs on a supported persistent Node host.
- Cloudflare routes `/api/*` to that backend.
- The backend uses a BAZAROOO-only Supabase project and durable media storage.

The current repository does not yet prove either option is production-complete.

## 4. Environment variables and secrets

- Keep staging and production values separate.
- Browser variables (`VITE_*`) are public. Never put service-role keys, PayPal secrets, OAuth client secrets, session secrets, database URLs, or R2 secret keys in them.
- Store Worker secrets using `wrangler secret put` and Node secrets in the selected host's secret manager.
- Do not commit `.env`, `.dev.vars`, or real credentials.
- Add only the confirmed BAZAROOO domain to `APP_URL`, `ALLOWED_ORIGINS`, OAuth redirect allowlists, and CORS configuration.

## 5. Database and media readiness

- Review migrations `001`–`018` in order.
- Apply only to a confirmed BAZAROOO staging Supabase project after explicit owner approval.
- Verify all RLS policies and role boundaries with tests.
- Replace JSON persistence with a database-backed repository before production.
- Use R2 or another durable object store for media. Payment proofs must remain private and access-controlled.

## 6. Release gates

Before staging deployment:
1. `npm ci`
2. `npm test`
3. `npm run lint`
4. `npm run typecheck:worker`
5. `npm run build`
6. `npx wrangler deploy --dry-run --env staging`
7. RLS, auth, API, media, and end-to-end integration tests.

Deploy staging only after owner approval. Verify login, account isolation, roles, products, stores, uploads, subscriptions, payments, and admin flows. Production deployment and DNS changes each require separate explicit owner approval.

## 7. Cloudflare Pages configuration (frontend only)

A separate `wrangler.pages.jsonc` now defines the Pages project and `dist` output. This is intentionally separate from `wrangler.jsonc`, which configures the API Worker.

- Build: `npm run build:pages`
- Staging Pages deploy: `npm run deploy:pages:staging` (requires an authenticated Cloudflare account and an existing Pages project named `bazarooo-web`).
- Worker staging deploy: `npm run deploy:worker:staging` (only after its API routes and bindings are complete and staging approval is given).

**Important:** Pages deployment publishes the frontend only. It does not make the current partial Worker a complete backend. Do not point production traffic at `/api/*` until every required route has been migrated and tested, or a separate persistent Node API host has been configured.


## 8. Verified staging status (18 December 2026)

A real Cloudflare staging deployment now exists and was tested from outside the sandbox. The frontend is available at `https://84815b35.bazarooo-web-staging.pages.dev`, and the API Worker is available at `https://bazarooo-api-staging.abdodfifi02.workers.dev`. Pages has `VITE_API_BASE_URL` configured for both preview and production build environments; no service-role key is exposed to the browser.

The verified Worker routes are `/api/health`, `/api/me`, `/api/products`, `/api/stores`, `/api/stores/:value`, and `/api/bootstrap`. The catalog routes read from Supabase server-side and returned HTTP 200 in staging. The current database has no application rows, so products, stores, categories, countries, and currencies currently return empty arrays. `/api/me` rejects unauthenticated requests. Unknown API routes still return JSON 404 by design.

The complete Express route surface has not yet been ported to Workers. Orders, inventory writes, payments, wallet, subscriptions, affiliate flows, media uploads, reels/stories, Safe Deal, seller dashboard, employee workflows, and administrator workflows remain release blockers. The application is therefore staging-verified for the frontend and initial read-only catalog slice, but it is not production-ready.

The latest verification results are: `npm test` passed with 114 tests and one skipped test; `npm run lint` passed; `npm run typecheck:worker` passed; `npm run build:worker` passed as a dry-run; and the Pages build/deploy stages all completed successfully. Production deployment and DNS changes remain separately gated and have not been performed.
