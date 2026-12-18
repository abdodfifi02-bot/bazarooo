#!/usr/bin/env bash
# Rebuilds a throwaway local PostgreSQL database from the repo migrations and runs
# the RLS access suite. Never targets a Supabase project. Requires a local
# PostgreSQL server reachable through PGHOST/PGPORT/PGUSER (superuser), e.g.
#   PGHOST=/tmp PGPORT=5433 PGUSER=postgres scripts/verify-supabase-local.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB="${VERIFY_DB:-bazarooo_verify}"
PSQL=(psql -v ON_ERROR_STOP=1 -q)
export PGHOST="${PGHOST:?set PGHOST}" PGPORT="${PGPORT:-5432}" PGUSER="${PGUSER:-postgres}"

echo "[1/4] recreating database $DB"
"${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"

echo "[2/4] loading test-only Supabase stubs"
"${PSQL[@]}" -d "$DB" -f "$ROOT/supabase/tests/local/supabase-stubs.sql"

echo "[3/4] applying migrations in order (each applied once; 015 and 016 re-applied to prove idempotency)"
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "      $(basename "$f")"
  "${PSQL[@]}" -d "$DB" -f "$f"
done
for f in 015_live_reconciliation.sql 016_auth_roles_rls.sql 017_updated_at_function.sql 018_legacy_reconciliation.sql; do
  "${PSQL[@]}" -d "$DB" -f "$ROOT/supabase/migrations/$f"
done

echo "[4/4] access suites"
for suite in rls_access legacy_reconciliation; do
  if "${PSQL[@]}" -d "$DB" -f "$ROOT/supabase/tests/$suite.test.sql" >/tmp/verify_$suite.log 2>&1; then
    echo "$suite: PASSED ($(grep -c 'NOTICE:  PASS' /tmp/verify_$suite.log) checks)"
  else
    echo "$suite: FAILED"; grep -E "FAIL|ERROR" /tmp/verify_$suite.log | head -5; exit 1
  fi
done
