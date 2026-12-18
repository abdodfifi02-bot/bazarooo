/**
 * One-time server-side bootstrap for the first SUPER_ADMIN.
 *
 * Security properties (enforced in code and covered by tests):
 * - No password is generated, accepted, printed, or stored. The user sets their
 *   own password through Supabase's recovery email (first-login setup).
 * - The role is written to `app_metadata` only. `user_metadata` is client-writable
 *   and is never trusted for roles.
 * - Refuses to run if any SUPER_ADMIN already exists.
 * - Requires the service-role key from the environment. Keys are never printed.
 * - Refuses non-HTTPS Supabase URLs (except localhost for local development).
 *
 * Usage (secrets come from the environment, never from chat or the repo):
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... SUPABASE_ANON_KEY=... \
 *   SUPER_ADMIN_EMAIL=... APP_URL=https://app.example \
 *   npx tsx scripts/super-admin-bootstrap.ts
 */
import { pathToFileURL } from 'node:url';

export interface BootstrapEnv {
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_ANON_KEY?: string;
  SUPER_ADMIN_EMAIL?: string;
  APP_URL?: string;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface BootstrapResult {
  ok: boolean;
  message: string;
  userId?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PAGE_SIZE = 1000;
const MAX_PAGES = 50;

export function validateBootstrapEnv(env: BootstrapEnv): { ok: true; config: Required<Omit<BootstrapEnv, never>> } | { ok: false; message: string } {
  const url = (env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const serviceKey = (env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  const anonKey = (env.SUPABASE_ANON_KEY ?? '').trim();
  const email = (env.SUPER_ADMIN_EMAIL ?? '').trim().toLowerCase();
  const appUrl = (env.APP_URL ?? '').trim().replace(/\/+$/, '');

  if (!url) return { ok: false, message: 'SUPABASE_URL is not set.' };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, message: 'SUPABASE_URL is not a valid URL.' };
  }
  const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(isLocal && parsed.protocol === 'http:')) {
    return { ok: false, message: 'SUPABASE_URL must use https (http is allowed only for localhost).' };
  }
  if (!serviceKey) return { ok: false, message: 'SUPABASE_SERVICE_ROLE_KEY is not set.' };
  if (!anonKey) return { ok: false, message: 'SUPABASE_ANON_KEY is not set.' };
  if (!EMAIL_RE.test(email)) return { ok: false, message: 'SUPER_ADMIN_EMAIL is missing or invalid.' };
  if (!appUrl) return { ok: false, message: 'APP_URL is not set.' };
  let appParsed: URL;
  try {
    appParsed = new URL(appUrl);
  } catch {
    return { ok: false, message: 'APP_URL is not a valid URL.' };
  }
  const appLocal = appParsed.hostname === 'localhost' || appParsed.hostname === '127.0.0.1';
  if (appParsed.protocol !== 'https:' && !(appLocal && appParsed.protocol === 'http:')) {
    return { ok: false, message: 'APP_URL must use https (http is allowed only for localhost).' };
  }
  return { ok: true, config: { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: serviceKey, SUPABASE_ANON_KEY: anonKey, SUPER_ADMIN_EMAIL: email, APP_URL: appUrl } };
}

interface AdminUser {
  id: string;
  email?: string | null;
  app_metadata?: Record<string, unknown> | null;
}

/** Returns true if any Auth user already has app_metadata.role === SUPER_ADMIN. */
async function superAdminExists(baseUrl: string, serviceKey: string, fetchImpl: FetchLike): Promise<boolean> {
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
  for (let page = 1; page <= MAX_PAGES; page++) {
    const res = await fetchImpl(`${baseUrl}/auth/v1/admin/users?page=${page}&per_page=${PAGE_SIZE}`, { headers });
    if (!res.ok) throw new Error(`Listing Auth users failed with HTTP ${res.status}.`);
    const body = (await res.json()) as { users?: AdminUser[] };
    const users = body.users ?? [];
    if (users.some((u) => u.app_metadata?.role === 'SUPER_ADMIN')) return true;
    if (users.length < PAGE_SIZE) return false;
  }
  throw new Error('Too many Auth users to verify safely; aborting.');
}

/**
 * Creates the first SUPER_ADMIN and triggers the password-setup email.
 * Pure orchestration over an injected fetch so it can be tested without network access.
 */
export async function bootstrapSuperAdmin(env: BootstrapEnv, fetchImpl: FetchLike = fetch): Promise<BootstrapResult> {
  const validated = validateBootstrapEnv(env);
  if (!validated.ok) return { ok: false, message: validated.message };
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY, SUPER_ADMIN_EMAIL, APP_URL } = validated.config;

  try {
    if (await superAdminExists(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, fetchImpl)) {
      return { ok: false, message: 'A SUPER_ADMIN already exists. Bootstrap refused.' };
    }

    // Create the user WITHOUT a password. The role goes only into app_metadata.
    const createRes = await fetchImpl(`${SUPABASE_URL}/auth/v1/admin/users`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: SUPER_ADMIN_EMAIL,
        email_confirm: false,
        app_metadata: { role: 'SUPER_ADMIN', roles: ['SUPER_ADMIN'], provider: 'email', providers: ['email'] },
        user_metadata: {},
      }),
    });
    if (!createRes.ok) {
      return { ok: false, message: `Creating the SUPER_ADMIN account failed with HTTP ${createRes.status}.` };
    }
    const created = (await createRes.json()) as { id?: string };
    if (!created.id) return { ok: false, message: 'Auth did not return a user id.' };

    // Send the first-login password setup link through Supabase's recovery flow.
    const recoverRes = await fetchImpl(`${SUPABASE_URL}/auth/v1/recover`, {
      method: 'POST',
      headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: SUPER_ADMIN_EMAIL, redirect_to: `${APP_URL}/auth/set-password` }),
    });
    if (!recoverRes.ok) {
      return {
        ok: false,
        userId: created.id,
        message: `SUPER_ADMIN created (id ${created.id}) but the password setup email failed with HTTP ${recoverRes.status}. Re-run the password reset from the Supabase dashboard; do not re-run bootstrap.`,
      };
    }

    return {
      ok: true,
      userId: created.id,
      message: 'SUPER_ADMIN created. A password setup email was sent. The password is chosen by the user and is never shown here. Enable MFA on first login.',
    };
  } catch (err) {
    return { ok: false, message: `Bootstrap aborted: ${err instanceof Error ? err.message : 'unknown error'}` };
  }
}

// CLI entry. Reads only from the environment and prints no secret values.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  bootstrapSuperAdmin(process.env as BootstrapEnv).then((result) => {
    console.log(result.message);
    process.exitCode = result.ok ? 0 : 1;
  });
}
