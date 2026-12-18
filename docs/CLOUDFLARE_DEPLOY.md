# Cloudflare Deployment Preparation (not deployed)

Status: **prepared, not deployed.** Nothing has been published to Cloudflare.

## Account state (read-only check)
- One existing Worker named `bazarooo` (created 4 Dec 2026). Its code was not inspected.
- This project deploys as `bazarooo-api-staging` (staging) and `bazarooo-api` (production).
  Neither name overwrites the existing `bazarooo` Worker.
- R2 is **not enabled**. Media and payment-proof storage cannot be deployed until it is.

## What the Worker serves today
- `GET /api/health`, `GET /api/me` (Supabase Auth), unknown `/api/*` returns JSON 404.
- It does **not** serve the application yet. The Express backend is still the working
  application, and it is not yet migrated to Hono. Deploying the Worker now would expose
  only these routes, so the application would not run on Cloudflare.

## Checks that must pass before any deploy
```bash
npm test                         # 108 unit tests
npm run lint                     # type check
npm run typecheck:worker         # Worker type check
npm run build                    # frontend production build
npx wrangler deploy --dry-run --env staging      # bundle check, no upload
npx wrangler deploy --dry-run --env production   # bundle check, no upload
```
Last run: all pass. Dry runs upload 66.36 KiB (17.24 KiB gzipped) for both environments.

## Secrets (names only; values are set with `wrangler secret put --env <env>`)
| Name | Purpose |
|---|---|
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_ANON_KEY` | Public key, used to verify user tokens |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only, bypasses RLS. Never sent to clients |
| `SESSION_SECRET` | Session signing (legacy Express path) |
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID` | Payments |

Local development values go in `.dev.vars` (gitignored). Never commit them.

## Blockers before deployment
1. **Staging database**: apply migrations 001–018 to `bazarooo-staging` using
   `scripts/apply-to-supabase.sh` on your machine. Not yet done.
2. **Express to Hono migration**: incomplete. Without it the Worker does not run the app.
3. **R2**: enable it in the Cloudflare dashboard.
4. **Wrangler login**: `npx wrangler login` on your machine, or a scoped API token.
   The sandbox has no deploy credentials.
5. **Git push**: the rebuild branch is committed locally but has not reached GitHub
   (no write credentials in this environment).

## Deploy order (after the blockers above are cleared)
1. Staging: `npx wrangler deploy --env staging`, then run the RLS and auth checks against it.
2. Verify `/api/health` and `/api/me` on the staging URL.
3. Production: only after your explicit approval.

## Not touched
- The production Supabase project (`aicicctzhvlvkfcgfgtm`) has no table with rows. Its data
  was not modified or deleted.
- The existing Cloudflare Worker `bazarooo` was not modified.
