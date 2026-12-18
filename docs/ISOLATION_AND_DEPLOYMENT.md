# BAZAROOO — Independent Project Setup

## Isolation contract
BAZAROOO is a separate product and deployment. It must not share application users, Supabase Auth, database tables, storage, API secrets, or deployment resources with 1xPLAYERR.

| Resource | BAZAROOO requirement |
|---|---|
| GitHub | Its own repository and branches |
| Supabase | Its own project, Auth users, database, RLS, and storage |
| Cloudflare | Same owner account may be used, but create BAZAROOO-only Pages/Workers/R2 resources |
| Domain | A separate domain, to be supplied by the owner |
| Runtime secrets | Separate staging and production secrets |
| Admin roles | BAZAROOO-only role assignments |

## Current runtime reality
The current frontend builds with Vite. The complete backend is Express (`server.ts`). The Hono Worker under `worker/` is only a partial API shell and is not a replacement for Express. The local JSON database in `src/server/store.ts` is not production persistence. Some upload handlers use local disk.

Do not connect the production domain to the partial Worker. First either:
1. migrate and test all required API routes to a complete Cloudflare Worker, or
2. keep the Express backend on a supported Node host and use Cloudflare Pages for the frontend, routing `/api/*` to that backend.

## Environment separation
Use different Supabase projects and Cloudflare secrets for staging and production. Never use 1xPLAYERR values. Keep server-only keys out of browser variables. `VITE_*` values are public by design.

## Safe release sequence
1. Confirm the exact BAZAROOO staging Supabase project reference.
2. Review and apply migrations to staging only after owner approval.
3. Complete database-backed repositories, Auth/RLS, and media storage.
4. Complete the chosen backend hosting architecture.
5. Run tests and staging end-to-end verification.
6. Ask for explicit approval before production deployment or DNS changes.
