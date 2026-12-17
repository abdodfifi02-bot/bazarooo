# BAZAROOO

Arabic/French/English social-commerce marketplace built with React, Vite, TypeScript, Tailwind CSS, and an Express API.

## Project boundary

BAZAROOO is an independent application. It has its own GitHub repository, custom domain, Supabase project, Auth users, database, storage, administrator roles, and deployment. It does not share accounts, data, credentials, or runtime resources with 1xPLAYERR.

See [`CLAUDE.md`](./CLAUDE.md) for the mandatory Claude Code rules and [`docs/ISOLATION_AND_DEPLOYMENT.md`](./docs/ISOLATION_AND_DEPLOYMENT.md) for deployment boundaries.

## Run locally

1. Install Node.js 22+.
2. Run `npm ci`.
3. Copy `.env.example` to `.env` and configure local development values.
4. Run `npm run dev` and open the configured local port.

## Important production status

This repository is prepared for continued work, **not certified production-ready**. The current Express application still uses a local JSON persistence path in `src/server/store.ts`. The Hono Worker under `worker/` is a partial API shell and does not yet serve the complete application. Some media handlers still write to local disk. Do not direct production traffic to the partial Worker or treat JSON files as a production database.

Before production, complete and verify:
- Supabase migrations and a typed database-backed repository layer.
- Independent Supabase Auth and RLS policies for BAZAROOO.
- Durable media storage (e.g. R2) and private payment-proof handling.
- A complete backend hosting architecture (full Worker migration or a separate supported Node/Express host).
- End-to-end tests for authentication, roles, stores, products, media, subscriptions, payments, and admin operations.

## Commands

- `npm run dev` — local Express + Vite development server.
- `npm test` — unit tests.
- `npm run lint` — TypeScript check.
- `npm run typecheck:worker` — Cloudflare Worker type check.
- `npm run build` — frontend production build.
- `npm run build:worker` — Worker bundle dry-run build.

Never commit `.env`, `.dev.vars`, service-role keys, OAuth/PayPal secrets, database URLs, local user records, password hashes, or payment proofs.
