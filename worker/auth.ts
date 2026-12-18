import type { MiddlewareHandler } from 'hono';
import type { WorkerEnv } from './app.ts';

/**
 * Supabase Auth verification for the Worker.
 *
 * Rules (mirror migrations 015/016):
 * - The bearer token is verified by Supabase Auth (GET /auth/v1/user).
 * - The role comes from public.profiles, never from token claims or
 *   user_metadata, because the client controls those.
 * - Missing, invalid, unknown, or suspended accounts fail closed.
 * - A profile lookup failure is 503, never a silent grant.
 */

export type AppRole = 'SUPER_ADMIN' | 'ADMIN' | 'EMPLOYEE' | 'SELLER' | 'MERCHANT' | 'AFFILIATE' | 'CREATOR' | 'CUSTOMER';

export interface AuthenticatedUser {
  id: string;
  email: string | null;
  role: AppRole;
  roles: AppRole[];
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type ResolveResult =
  | { status: 'ok'; user: AuthenticatedUser }
  | { status: 'invalid' }
  | { status: 'suspended' }
  | { status: 'unavailable' };

export type AuthEnv = Pick<WorkerEnv, 'SUPABASE_URL' | 'SUPABASE_ANON_KEY' | 'SUPABASE_SERVICE_ROLE_KEY'>;

const TOKEN_RE = /^[A-Za-z0-9._~+/=-]{8,4096}$/;
const KNOWN_ROLES: readonly AppRole[] = ['SUPER_ADMIN', 'ADMIN', 'EMPLOYEE', 'SELLER', 'MERCHANT', 'AFFILIATE', 'CREATOR', 'CUSTOMER'];

export function bearerToken(header: string | undefined | null): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header.trim());
  if (!match || !TOKEN_RE.test(match[1])) return null;
  return match[1];
}

function asAppRole(value: unknown): AppRole | null {
  return typeof value === 'string' && (KNOWN_ROLES as readonly string[]).includes(value) ? (value as AppRole) : null;
}

export async function resolveUser(env: AuthEnv, token: string, fetchImpl: FetchLike = fetch): Promise<ResolveResult> {
  const base = (env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const anon = (env.SUPABASE_ANON_KEY ?? '').trim();
  const service = (env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  if (!base || !anon || !service) return { status: 'unavailable' };

  let authRes: Response;
  let profileRes: Response;
  try {
    authRes = await fetchImpl(`${base}/auth/v1/user`, {
      headers: { apikey: anon, Authorization: `Bearer ${token}` },
    });
    if (authRes.status === 401 || authRes.status === 403) return { status: 'invalid' };
    if (!authRes.ok) return { status: 'unavailable' };
    const authUser = (await authRes.json()) as { id?: unknown; email?: unknown };
    if (typeof authUser.id !== 'string' || authUser.id.length === 0) return { status: 'invalid' };

    profileRes = await fetchImpl(
      `${base}/rest/v1/profiles?id=eq.${encodeURIComponent(authUser.id)}&select=id,email,role,roles,is_suspended`,
      { headers: { apikey: service, Authorization: `Bearer ${service}`, Accept: 'application/json' } },
    );
    if (!profileRes.ok) return { status: 'unavailable' };

    const rows = (await profileRes.json()) as Array<{
      email?: string | null;
      role?: unknown;
      roles?: unknown;
      is_suspended?: boolean | null;
    }>;
    const profile = rows[0];
    if (!profile) return { status: 'invalid' };
    if (profile.is_suspended === true) return { status: 'suspended' };

    const role = asAppRole(profile.role);
    if (!role) return { status: 'invalid' };
    const roles = Array.isArray(profile.roles)
      ? profile.roles.map(asAppRole).filter((r): r is AppRole => r !== null)
      : [];
    if (!roles.includes(role)) roles.unshift(role);

    return {
      status: 'ok',
      user: {
        id: authUser.id,
        email: typeof authUser.email === 'string' ? authUser.email : (profile.email ?? null),
        role,
        roles,
      },
    };
  } catch {
    return { status: 'unavailable' };
  }
}

export type AuthVariables = { user: AuthenticatedUser };

export function requireAuth(fetchImpl: FetchLike = fetch): MiddlewareHandler<{ Bindings: WorkerEnv; Variables: AuthVariables }> {
  return async (c, next) => {
    const token = bearerToken(c.req.header('Authorization'));
    if (!token) return c.json({ error: 'Authentication required' }, 401);

    const result = await resolveUser(c.env ?? {}, token, fetchImpl);
    switch (result.status) {
      case 'ok':
        c.set('user', result.user);
        return next();
      case 'invalid':
        return c.json({ error: 'Authentication required' }, 401);
      case 'suspended':
        return c.json({ error: 'Account suspended' }, 403);
      default:
        return c.json({ error: 'Authentication service unavailable' }, 503);
    }
  };
}

/**
 * Requires one of the listed roles. ADMIN also admits SUPER_ADMIN, mirroring
 * public.is_admin() in the database.
 */
export function requireRole(...allowed: AppRole[]): MiddlewareHandler<{ Variables: AuthVariables }> {
  const accepted = new Set<AppRole>(allowed);
  if (accepted.has('ADMIN')) accepted.add('SUPER_ADMIN');
  return async (c, next) => {
    const user = c.get('user');
    const ok = user && (accepted.has(user.role) || user.roles.some((r) => accepted.has(r)));
    if (!ok) return c.json({ error: 'Forbidden' }, 403);
    return next();
  };
}
