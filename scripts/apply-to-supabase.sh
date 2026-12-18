#!/usr/bin/env bash
# Applies migrations 001–018 to a Supabase project, then runs the RLS and legacy
# reconciliation suites. Run it on YOUR machine; the connection string stays in your shell.
#
#   export DATABASE_URL='postgresql://postgres.<ref>:<password>@aws-0-eu-west-3.pooler.supabase.com:5432/postgres'
#   export TARGET_PROJECT_REF=zswsuzytrefxbthbhlex
#   scripts/apply-to-supabase.sh
#
# Safety:
# - Refuses to run unless TARGET_PROJECT_REF is set and appears in DATABASE_URL.
# - Refuses to run against the production project (aicicctzhvlvkfcgfgtm).
# - Stops at the first failing migration. Nothing is dropped; migrations are idempotent.
# - Never prints the connection string.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROD_REF="aicicctzhvlvkfcgfgtm"

: "${DATABASE_URL:?set DATABASE_URL (from the Supabase dashboard, Connect > Session pooler)}"
: "${TARGET_PROJECT_REF:?set TARGET_PROJECT_REF to the project ref you are targeting}"

if [[ "$TARGET_PROJECT_REF" == "$PROD_REF" ]]; then
  echo "REFUSED: $PROD_REF is the production project. Staging only." >&2; exit 2
fi
if [[ "$DATABASE_URL" != *"$TARGET_PROJECT_REF"* ]]; then
  echo "REFUSED: DATABASE_URL does not belong to TARGET_PROJECT_REF." >&2; exit 2
fi
if [[ "$DATABASE_URL" == *"$PROD_REF"* ]]; then
  echo "REFUSED: DATABASE_URL points at the production project." >&2; exit 2
fi

echo "Target: $TARGET_PROJECT_REF (staging)"
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "  applying $(basename "$f")"
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$f" >/dev/null
done

for suite in rls_access legacy_reconciliation; do
  out="$(psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/$suite.test.sql" 2>&1)" \
    && echo "$suite: PASSED ($(grep -c 'NOTICE:  PASS' <<<"$out") checks)" \
    || { echo "$suite: FAILED"; grep -E 'FAIL|ERROR' <<<"$out" | head -5; exit 1; }
done
echo "Schema applied and verified on $TARGET_PROJECT_REF."
