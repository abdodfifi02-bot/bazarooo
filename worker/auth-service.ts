import type { WorkerEnv } from './app.ts';
import type { AuthenticatedUser } from './auth.ts';

type Row = Record<string, unknown>;

export class AuthServiceError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface RegistrationPendingConfirmation {
  ok: true;
  requires_email_confirmation: true;
  message: string;
}

function baseConfig(env: WorkerEnv) {
  const base = (env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const anon = (env.SUPABASE_ANON_KEY ?? '').trim();
  const service = (env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  if (!base || !anon || !service) throw new AuthServiceError(503, 'Authentication service is not configured');
  return { base, anon, service };
}

async function authRequest(env: WorkerEnv, path: string, init: RequestInit = {}) {
  const { base, anon } = baseConfig(env);
  const headers = new Headers(init.headers);
  headers.set('apikey', anon);
  headers.set('Content-Type', 'application/json');
  return fetch(`${base}/auth/v1/${path}`, { ...init, headers });
}

async function serviceRequest(env: WorkerEnv, table: string, init: RequestInit = {}) {
  const { base, service } = baseConfig(env);
  const headers = new Headers(init.headers);
  headers.set('apikey', service);
  headers.set('Authorization', `Bearer ${service}`);
  headers.set('Accept', 'application/json');
  if (init.body !== undefined) headers.set('Content-Type', 'application/json');
  return fetch(`${base}/rest/v1/${table}`, { ...init, headers });
}

async function responseError(response: Response, fallback: string) {
  let detail = fallback;
  try {
    const body = await response.json() as { msg?: string; message?: string; error_description?: string; error?: string };
    detail = body.msg || body.message || body.error_description || body.error || fallback;
  } catch { /* keep generic error */ }
  return detail;
}

function allowedRole(value: unknown): AuthenticatedUser['role'] {
  const role = String(value || 'CUSTOMER').trim().toUpperCase();
  if (role === 'SELLER' || role === 'MERCHANT' || role === 'AFFILIATE' || role === 'CREATOR') return role;
  return 'CUSTOMER';
}

function normalizeLang(value: unknown) {
  return ['ar', 'fr', 'en'].includes(String(value)) ? String(value) : 'ar';
}

async function profileById(env: WorkerEnv, id: string) {
  const response = await serviceRequest(env, `profiles?id=eq.${encodeURIComponent(id)}&select=*`);
  if (!response.ok) throw new AuthServiceError(503, await responseError(response, 'Profile lookup failed'));
  const rows = await response.json() as Row[];
  return rows[0] || null;
}

async function relatedContext(env: WorkerEnv, id: string) {
  const [affiliateResponse, storeResponse] = await Promise.all([
    serviceRequest(env, `affiliate_profiles?user_id=eq.${encodeURIComponent(id)}&select=*&limit=1`),
    serviceRequest(env, `stores?owner_id=eq.${encodeURIComponent(id)}&select=*&limit=1`),
  ]);
  const affiliateRows = affiliateResponse.ok ? await affiliateResponse.json() as Row[] : [];
  const storeRows = storeResponse.ok ? await storeResponse.json() as Row[] : [];
  return { affiliateProfile: affiliateRows[0] || null, myStore: storeRows[0] || null };
}

export async function buildAuthContext(env: WorkerEnv, id: string, email: string | null, accessToken?: string) {
  const profile = await profileById(env, id);
  if (!profile) throw new AuthServiceError(401, 'Authentication profile not found');
  if (profile.is_suspended === true) throw new AuthServiceError(403, 'Account is suspended');
  const role = allowedRole(profile.role);
  const roles = Array.isArray(profile.roles) ? profile.roles.map(String) : [];
  if (!roles.includes(role)) roles.unshift(role);
  const related = await relatedContext(env, id);
  return {
    user: { ...profile, id, email: email || profile.email || null, role, roles },
    employeeProfile: null,
    affiliateProfile: related.affiliateProfile,
    myStore: related.myStore,
    ...(accessToken ? { token: accessToken } : {}),
  };
}

export async function registerUser(env: WorkerEnv, input: Record<string, unknown>) {
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  const fullName = typeof input.full_name === 'string' ? input.full_name.trim() : '';
  if (!email || !email.includes('@')) throw new AuthServiceError(400, 'Valid email is required');
  if (password.length < 6) throw new AuthServiceError(400, 'Password must be at least 6 characters');
  if (fullName.length < 2) throw new AuthServiceError(400, 'Full name is required');
  const requestedRole = String(input.role || 'CUSTOMER').toUpperCase();
  if (['ADMIN', 'SUPER_ADMIN', 'EMPLOYEE'].includes(requestedRole)) throw new AuthServiceError(403, 'Restricted role cannot be created via public registration');
  const role = allowedRole(requestedRole);
  const authResponse = await authRequest(env, 'signup', {
    method: 'POST',
    body: JSON.stringify({ email, password, data: { full_name: fullName, preferred_lang: normalizeLang(input.preferred_lang) } }),
  });
  if (!authResponse.ok) {
    const detail = await responseError(authResponse, 'Unable to create account');
    const status = authResponse.status === 422 || authResponse.status === 400 ? 409 : authResponse.status >= 500 ? 503 : 400;
    throw new AuthServiceError(status, detail);
  }
  let auth: { user?: { id?: string; email?: string | null }; access_token?: string } = {};
  try {
    const text = await authResponse.text();
    if (text.trim()) auth = JSON.parse(text) as typeof auth;
  } catch {
    auth = {};
  }
  const id = auth.user?.id;
  if (!id) {
    return {
      ok: true,
      requires_email_confirmation: true,
      message: 'Account created. Check your email to confirm your address before signing in.',
    } satisfies RegistrationPendingConfirmation;
  }
  const profile = {
    id,
    email,
    full_name: fullName,
    phone: typeof input.phone === 'string' ? input.phone.trim() : '',
    role,
    roles: [role],
    is_merchant: role === 'MERCHANT' || role === 'SELLER',
    is_admin: false,
    country_code: typeof input.country_code === 'string' && input.country_code.trim() ? input.country_code.trim().toUpperCase() : 'MA',
    city: typeof input.city === 'string' ? input.city.trim() : '',
    preferred_lang: normalizeLang(input.preferred_lang),
    is_suspended: false,
    is_demo: false,
    auth_provider: 'email',
    email_verified: false,
  };
  const profileResponse = await serviceRequest(env, 'profiles', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify(profile),
  });
  if (!profileResponse.ok) throw new AuthServiceError(503, await responseError(profileResponse, 'Account profile could not be created'));
  return buildAuthContext(env, id, auth.user?.email || email, auth.access_token);
}

export async function loginUser(env: WorkerEnv, input: Record<string, unknown>) {
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  if (!email || !password) throw new AuthServiceError(400, 'Email and password are required');
  const response = await authRequest(env, 'token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password }) });
  if (!response.ok) {
    const status = response.status === 429 ? 429 : 401;
    throw new AuthServiceError(status, status === 429 ? 'Too many login attempts' : 'Invalid credentials');
  }
  const session = await response.json() as { access_token?: string; user?: { id?: string; email?: string | null } };
  if (!session.access_token || !session.user?.id) throw new AuthServiceError(503, 'Invalid authentication response');
  return buildAuthContext(env, session.user.id, session.user.email || email, session.access_token);
}

export async function requestPasswordReset(env: WorkerEnv, email: string, redirectTo?: string) {
  if (!email || !email.includes('@')) throw new AuthServiceError(400, 'Valid email is required');
  const response = await authRequest(env, 'recover', { method: 'POST', body: JSON.stringify({ email: email.trim().toLowerCase(), redirect_to: redirectTo }) });
  if (!response.ok && response.status !== 429) throw new AuthServiceError(503, 'Unable to process password recovery');
  return { ok: true, message: 'If the email is registered, password recovery instructions will be sent.' };
}

export async function updateProfile(env: WorkerEnv, id: string, input: Record<string, unknown>) {
  const patch: Row = {};
  if (typeof input.full_name === 'string' && input.full_name.trim().length >= 2) patch.full_name = input.full_name.trim();
  if (typeof input.phone === 'string') patch.phone = input.phone.trim();
  if (typeof input.country_code === 'string' && input.country_code.trim()) patch.country_code = input.country_code.trim().toUpperCase();
  if (typeof input.city === 'string') patch.city = input.city.trim();
  if (['ar', 'fr', 'en'].includes(String(input.preferred_lang))) patch.preferred_lang = input.preferred_lang;
  patch.updated_at = new Date().toISOString();
  const response = await serviceRequest(env, `profiles?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch) });
  if (!response.ok) throw new AuthServiceError(response.status >= 500 ? 503 : response.status, await responseError(response, 'Profile update failed'));
  const rows = await response.json() as Row[];
  if (!rows[0]) throw new AuthServiceError(404, 'Profile not found');
  return { user: rows[0] };
}
