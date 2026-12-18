/**
 * Admin-run import of LEGACY profiles into Supabase (dry run by default).
 *
 * Security rules, enforced in code and covered by tests:
 * - Only the `profiles` collection is read. The `credentials` collection is
 *   never referenced, so no password hash can reach a request body.
 * - Profile ids are preserved exactly, so store ownership and relationships hold.
 * - Admin privilege flags and legacy ADMIN/SUPER_ADMIN roles are never imported.
 *   They are mapped to CUSTOMER and listed for manual review. Privileges are granted
 *   only by a SUPER_ADMIN.
 * - Rows with a missing or invalid email, duplicate emails, or an email already held
 *   by a different profile are skipped and reported, never overwritten.
 * - Existing profile ids are never overwritten (ignore-duplicates).
 * - --apply is required to write. Each applied run writes one audit row.
 *
 * Usage (service credentials come from the environment only):
 *   LEGACY_DB_PATH=/secure/path/sellora-db.json SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *   npx tsx scripts/legacy-profile-import.ts          # dry run (no writes)
 *   npx tsx scripts/legacy-profile-import.ts --apply  # writes, one audit row
 */
import { createHash, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface ImportRow {
  id: string;
  email: string;
  full_name: string;
  phone: string;
  role: string;
  roles: string[];
  is_merchant: boolean;
  avatar_url: string | null;
  country_code: string;
  city: string;
  preferred_lang: 'ar' | 'fr' | 'en';
  auth_provider: 'email';
  email_verified: false;
  is_suspended: boolean;
  created_at: string;
  updated_at: string;
}

export interface ImportReport {
  dryRun: boolean;
  sourceSha256: string;
  totalSourceProfiles: number;
  toInsert: number;
  skipped: Array<{ id: string; reason: string }>;
  manualReview: Array<{ id: string; reason: string }>;
  inserted: number;
  auditId?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SAFE_ROLES = ['CUSTOMER', 'SELLER', 'CREATOR', 'MERCHANT', 'AFFILIATE', 'EMPLOYEE'] as const;
const PRIVILEGED_LEGACY = ['ADMIN', 'SUPER_ADMIN'];

interface LegacyProfile {
  id?: unknown;
  email?: unknown;
  full_name?: unknown;
  phone?: unknown;
  role?: unknown;
  roles?: unknown;
  is_merchant?: unknown;
  /** Legacy privilege flag. Declared so it can be recognised and deliberately never mapped. */
  is_admin?: unknown;
  avatar_url?: unknown;
  country_code?: unknown;
  city?: unknown;
  preferred_lang?: unknown;
  is_suspended?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
}

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v.trim() : fallback);

/** Maps one legacy profile to a database row, or explains why it cannot be imported. */
export function mapLegacyProfile(p: LegacyProfile, nowIso: string): { row?: ImportRow; skip?: string; review?: string } {
  const id = str(p.id);
  if (!id) return { skip: 'missing id' };
  const email = str(p.email).toLowerCase();
  if (!EMAIL_RE.test(email)) return { skip: 'missing or invalid email' };

  const rawRole = str(p.role).toUpperCase();
  let role = (SAFE_ROLES as readonly string[]).includes(rawRole) ? rawRole : 'CUSTOMER';
  let review: string | undefined;
  if (PRIVILEGED_LEGACY.includes(rawRole)) {
    review = `legacy role ${rawRole} not imported; granted CUSTOMER pending SUPER_ADMIN assignment`;
    role = 'CUSTOMER';
  }
  const legacyRoles = Array.isArray(p.roles) ? p.roles.map((r) => str(r).toUpperCase()) : [];
  if (legacyRoles.some((r) => PRIVILEGED_LEGACY.includes(r))) {
    review = review ?? 'legacy roles[] contained a privileged role; not imported';
  }
  const roles = Array.from(new Set([role, ...legacyRoles.filter((r) => (SAFE_ROLES as readonly string[]).includes(r))]));

  const lang = str(p.preferred_lang).toLowerCase();
  const row: ImportRow = {
    id,
    email,
    full_name: str(p.full_name) || email.split('@')[0],
    phone: str(p.phone),
    role,
    roles,
    is_merchant: p.is_merchant === true,
    avatar_url: typeof p.avatar_url === 'string' && p.avatar_url ? p.avatar_url : null,
    country_code: str(p.country_code),
    city: str(p.city),
    preferred_lang: lang === 'fr' || lang === 'en' ? lang : 'ar',
    auth_provider: 'email',
    email_verified: false,
    is_suspended: p.is_suspended === true,
    created_at: typeof p.created_at === 'string' ? p.created_at : nowIso,
    updated_at: typeof p.updated_at === 'string' ? p.updated_at : nowIso,
  };
  return review ? { row, review } : { row };
}

export function parseLegacyProfiles(raw: string): { profiles: LegacyProfile[]; sha256: string } {
  const sha256 = createHash('sha256').update(raw).digest('hex');
  const parsed = JSON.parse(raw) as { profiles?: unknown };
  // Only the profiles collection is extracted. `credentials` is never read.
  const profiles = Array.isArray(parsed.profiles) ? (parsed.profiles as LegacyProfile[]) : [];
  return { profiles, sha256 };
}

export interface ImportOptions {
  supabaseUrl: string;
  serviceKey: string;
  apply: boolean;
  fetchImpl?: FetchLike;
  now?: string;
}

export async function runLegacyImport(raw: string, opts: ImportOptions): Promise<ImportReport> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const base = opts.supabaseUrl.replace(/\/+$/, '');
  const headers = { apikey: opts.serviceKey, Authorization: `Bearer ${opts.serviceKey}`, 'Content-Type': 'application/json' };
  const nowIso = opts.now ?? new Date().toISOString();

  const { profiles, sha256 } = parseLegacyProfiles(raw);
  const report: ImportReport = { dryRun: !opts.apply, sourceSha256: sha256, totalSourceProfiles: profiles.length, toInsert: 0, skipped: [], manualReview: [], inserted: 0 };

  // Map and detect duplicate emails inside the source.
  const mapped: ImportRow[] = [];
  const emailCount = new Map<string, number>();
  for (const p of profiles) {
    const e = str(p.email).toLowerCase();
    if (e) emailCount.set(e, (emailCount.get(e) ?? 0) + 1);
  }
  for (const p of profiles) {
    const m = mapLegacyProfile(p, nowIso);
    const id = str(p.id) || '(no id)';
    if (m.skip) { report.skipped.push({ id, reason: m.skip }); continue; }
    if (m.row && (emailCount.get(m.row.email) ?? 0) > 1) {
      report.skipped.push({ id, reason: 'duplicate email in source' });
      continue;
    }
    if (m.row) mapped.push(m.row);
    if (m.review) report.manualReview.push({ id, reason: m.review });
  }

  // Check against the live database: never overwrite ids, never take an email held by another profile.
  const emails = mapped.map((r) => r.email);
  const ids = mapped.map((r) => r.id);
  const existing: Array<{ id: string; email: string }> = [];
  for (let i = 0; i < emails.length; i += 100) {
    const batch = emails.slice(i, i + 100).map((e) => `"${e.replace(/"/g, '')}"`).join(',');
    const res = await fetchImpl(`${base}/rest/v1/profiles?select=id,email&email=in.(${encodeURIComponent(batch)})`, { headers });
    if (!res.ok) throw new Error(`profile lookup failed with HTTP ${res.status}`);
    existing.push(...((await res.json()) as Array<{ id: string; email: string }>));
  }
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100).map((x) => `"${x.replace(/"/g, '')}"`).join(',');
    const res = await fetchImpl(`${base}/rest/v1/profiles?select=id&id=in.(${encodeURIComponent(batch)})`, { headers });
    if (!res.ok) throw new Error(`id lookup failed with HTTP ${res.status}`);
    existing.push(...((await res.json()) as Array<{ id: string; email: string }>));
  }
  const takenIds = new Set(existing.map((e) => e.id));
  const takenEmails = new Map(existing.filter((e) => e.email).map((e) => [e.email.toLowerCase(), e.id]));

  const toInsert: ImportRow[] = [];
  for (const row of mapped) {
    if (takenIds.has(row.id)) { report.skipped.push({ id: row.id, reason: 'id already exists (never overwritten)' }); continue; }
    const owner = takenEmails.get(row.email);
    if (owner && owner !== row.id) {
      report.skipped.push({ id: row.id, reason: 'email already held by another profile; manual reconciliation required' });
      continue;
    }
    toInsert.push(row);
  }
  report.toInsert = toInsert.length;

  if (!opts.apply) return report;

  // Insert in batches. ignore-duplicates means a concurrent insert cannot overwrite.
  for (let i = 0; i < toInsert.length; i += 100) {
    const res = await fetchImpl(`${base}/rest/v1/profiles?on_conflict=id`, {
      method: 'POST',
      headers: { ...headers, Prefer: 'resolution=ignore-duplicates,return=representation' },
      body: JSON.stringify(toInsert.slice(i, i + 100)),
    });
    if (!res.ok) throw new Error(`profile insert failed with HTTP ${res.status}`);
    report.inserted += ((await res.json()) as unknown[]).length;
  }

  // One audit row per applied run. Records counts and the source hash, never contents.
  const auditId = randomUUID();
  const audit = await fetchImpl(`${base}/rest/v1/admin_audit_logs`, {
    method: 'POST',
    headers: { ...headers, Prefer: 'return=minimal' },
    body: JSON.stringify({
      id: auditId,
      admin_id: 'system:legacy-import',
      admin_email: 'system',
      action: 'legacy_import.apply',
      target_type: 'legacy_import',
      target_id: sha256.slice(0, 16),
      details: { source_sha256: sha256, inserted: report.inserted, skipped: report.skipped.length, manual_review: report.manualReview.length },
      created_at: nowIso,
    }),
  });
  if (!audit.ok) throw new Error(`audit write failed with HTTP ${audit.status}; import completed but must be recorded manually`);
  report.auditId = auditId;
  return report;
}

// CLI entry point. Reads secrets from the environment only.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  (async () => {
    const path = process.env.LEGACY_DB_PATH;
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!path || !url || !key) {
      console.error('LEGACY_DB_PATH, SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in the environment.');
      process.exitCode = 1;
      return;
    }
    const { readFileSync } = await import('node:fs');
    const raw = readFileSync(path, 'utf8');
    const report = await runLegacyImport(raw, { supabaseUrl: url, serviceKey: key, apply: process.argv.includes('--apply') });
    console.log(JSON.stringify({ ...report, skipped: report.skipped.length, manualReview: report.manualReview.length }, null, 2));
  })().catch((err) => {
    console.error(err instanceof Error ? err.message : 'import failed');
    process.exitCode = 1;
  });
}
