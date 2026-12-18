# BAZAROOO Rebuild Plan: Hono on Cloudflare Workers + Supabase + R2

Branch: `cloudflare-supabase-rebuild` (base: `main` @ `00cba53`). `main` is not modified.

## Approved decisions

1. Backend: Hono on Cloudflare Workers. No Express compatibility bridge.
2. Database: keep the existing Supabase project. Reconcile safely; never drop or recreate existing tables.
3. Auth: complete Supabase Auth, server-side role resolution, RLS on every public table.
4. Media: Cloudflare R2 for product images, store media, and private payment proofs. No Cloudflare Stream for now.
5. Work only on this branch. `main` stays untouched.
6. No import of legacy password hashes. A new secure SUPER_ADMIN bootstrap is required.
7. Preserve all BAZAROOO features, business logic, UI, and relationships.
8. Migrate the entire Express backend, not selected routes.
9. Small stages. Each stage runs tests, type checks, and production builds.
10. No completion claim until all features are implemented, tested, and verified. No production deploy before staging passes.

## Verified current state (read-only inspection, 6 Dec 2026)

Live Supabase project `BAZAROOO` (ACTIVE_HEALTHY, eu-west-1, Postgres 17):

- 53 public tables. All have RLS enabled and **zero policies**, so access is default-deny. No application access rules exist yet.
- All tables have **zero rows**. No user data is at risk from reconciliation today.
- Recorded migrations: `bazarooo_platform_settings_jsonb_fix`, `bazarooo_remaining_core_part1`, `bazarooo_relations_indexes_triggers_v2`. These do not match the repo filenames 001–014.
- Functions: only `bazarooo_set_updated_at` (SECURITY advisor WARN: mutable `search_path`).
- Missing: `is_admin`, `has_employee_permission`, the `auth.users` sync trigger, and any FK from `profiles` to `auth.users`.
- Extensions: `uuid-ossp`, `pgcrypto`, `pg_stat_statements`, `supabase_vault`. `pg_trgm` and `pg_cron` are not installed.
- Auth: `auth.users` has 0 rows.
- Security advisor: 53 tables flagged `rls_enabled_no_policy` (INFO).
- `credentials` (user_id, password_hash) exists in `public` with zero rows. It must not be used for auth or imported.

Schema lineage conflict (blocks reconciliation until you decide):

- Live schema uses **`text`** for every primary and foreign key (for example `profiles.id`, `products.id`). This matches the JSON store's string IDs such as `cur-mad`.
- Repo migrations 001–014 use **`uuid`** keys. Applying them locally on PostgreSQL 16 with Supabase-like stubs (`auth`, `storage`, roles) succeeds for 001–005. **006 fails**: `affiliate_commission_rules.plan_id` is `text` but references `subscription_plans.id` (`uuid`). Migrations 007–014 have not been executed yet, because 006 blocks them.
- Repo migrations 009 and 010 create Safe Deal, posts, and reels tables. Migration 012 drops the Safe Deal tables with `CASCADE`. The live database lacks posts, reels, likes, comments, affiliate referrals and payouts, and the Safe Deal tables, consistent with 012 having been applied in some form.
- Migration 001 creates Supabase Storage policies. Under decision 4 (R2), these become unused and should be left in place rather than dropped.

Cloudflare: R2 is **not enabled** on this account (`10042: Please enable R2 through the Cloudflare Dashboard`). This needs manual action.

## Required decisions and manual steps (blocking)

| # | Item | Owner | Why it blocks |
|---|------|-------|---------------|
| A | Choose the canonical schema lineage: live `text`-key schema (recommended: 0 rows, matches JSON IDs, already has R2 fields) or repo `uuid` schema. | You | Determines every migration and the data importer. |
| B | Enable R2 in the Cloudflare dashboard for the account. | You | Media stage cannot start without it. |
| C | Provide a GitHub write credential for this session, or push `cloudflare-supabase-rebuild` yourself. | You | Cannot push; the branch exists only in the sandbox. |
| D | Approve creating a Supabase development branch as staging (it incurs hourly compute cost). | You | Staging must exist before any migration runs. |
| E | Approve applying reconciliation migrations to the live project. | You | Explicit approval required for production database changes. |
| F | Provide the SUPER_ADMIN email address and approve the bootstrap procedure below. | You | Bootstrap runs once, server-side, with service credentials. |

## Staged execution plan

Each stage is complete only when: type check passes, unit tests pass, production build passes, and stage-specific verification passes. Each stage ends in a commit on this branch.

**Stage 0 — Plan and baseline (this commit).** Document the plan and confirm baseline `lint`, `test`, and `build`. Status: in progress.

**Stage 1 — Schema reconciliation (blocked on A, D).**
- Generate a baseline migration from the chosen lineage. Verify it on a local PostgreSQL that matches the live catalog.
- Migration 1 (additive): helper functions with `SECURITY DEFINER` and `SET search_path = public, pg_temp`; fix `bazarooo_set_updated_at` search_path; install `pg_trgm`.
- Migration 2 (additive): auth sync trigger. Role comes only from `raw_app_meta_data`, which only the service role can write. `raw_user_meta_data` is never trusted for roles.
- Migration 3 (additive): RLS policies per table, following the access rules in `rbac.ts`. Public read for active catalog rows only. Owner-scoped rows keyed on the authenticated user. Admin and employee access by permission. Server-only tables (`credentials`, `processed_paypal_events`, `admin_audit_logs` writes) get no client policies.
- Verify by role-switching tests (anon, authenticated as customer, seller, employee without permission, admin, and super admin) against the local copy.
- Apply to the Supabase staging branch, then to production only after approval E.

**Stage 2 — Hono on Workers skeleton (not blocked).** Add Hono and Wrangler. Add a Workers entry with `/api/health`. Keep Express running until parity. Verify with `wrangler deploy --dry-run` and unit tests.

**Stage 3 — Supabase Auth and server-side roles (blocked on A, D).** Replace the local scrypt and HMAC session system with Supabase Auth. Verify JWTs server-side. Remove `src/server/auth.ts` only after parity tests pass.

**Stage 4 — Express backend migration, module by module (not blocked by R2).** `store.ts` collections move to Postgres repositories. Route order: health, catalog, stores, products, customers, orders, subscriptions, affiliates, employees, admin, master, official store, listings, media. Each module keeps the same response shapes so the UI is unchanged.

**Stage 5 — R2 media (blocked on B).** Product images, store media, and payment proofs. Payment proofs go to a private bucket with signed reads restricted to owner, admin, and assigned employee.

**Stage 6 — Scheduled work and payments.** Replace the 60-second `setInterval` subscription sweep with `pg_cron` or a Workers Cron Trigger. Keep PayPal webhook verification. Move the processed-event ledger to `processed_paypal_events`.

**Stage 7 — Staging verification.** Run end-to-end tests for registration, login, every role dashboard, products, reels, stores, subscriptions, payments, uploads, admin, and employee permissions. Run security advisors again.

**Stage 8 — Production.** Only after Stage 7 passes and you approve.

## SUPER_ADMIN bootstrap (decision 6)

- No legacy password hashes are imported.
- A one-time server-side script, run by the operator with the service key from a secure secret store, creates the Supabase Auth user for the given email. It sets the role in `app_metadata` only.
- The user receives a password-setup email from Supabase Auth. The script does not generate or print a password.
- MFA enrollment is required before any admin action.
- The script refuses to run if a SUPER_ADMIN already exists.
- Secrets are never printed, committed, or placed in the repository.

## Not done in this stage

No application code was migrated. No database migrations were applied to any project. No Workers or R2 resources were created. No secrets were read or printed. Nothing has been deployed.
