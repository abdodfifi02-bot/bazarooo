import crypto from 'node:crypto';
import type { Request } from 'express';
import type { Language } from '../shared/types.ts';
import { getSessionSecret } from './auth.ts';
import type { VerifiedGoogleIdentity } from '../shared/authRules.ts';

export type GoogleOAuthMode = 'supabase' | 'google_oauth' | 'unconfigured';

export interface GoogleAuthConfigStatus {
  configured: boolean;
  mode: GoogleOAuthMode;
  callbackUrl: string;
  supabaseUrlConfigured: boolean;
  googleClientIdConfigured: boolean;
}

export interface SignedOAuthState {
  nonce: string;
  role: 'CUSTOMER' | 'SELLER' | 'MERCHANT' | 'AFFILIATE' | 'CREATOR';
  lang: Language;
  mode: 'supabase' | 'google_oauth';
  referral_code?: string;
  exp: number;
}

export function resolvePublicAppOrigin(req?: Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && envUrl !== 'MY_APP_URL' && /^https?:\/\//i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  if (req) {
    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
    const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || 'localhost:3000';
    return `${proto}://${host}`.replace(/\/+$/, '');
  }
  return 'http://localhost:3000';
}

export function normalizeSupabaseUrl(raw?: string | null): string {
  const val = (raw || '').trim().replace(/\/+$/, '');
  if (!val) return '';
  if (/^https?:\/\//i.test(val)) return val;
  if (/^[a-z0-9-]{12,40}$/i.test(val) && !val.includes('.')) {
    return `https://${val}.supabase.co`;
  }
  return val;
}

export function getGoogleAuthConfigStatus(req?: Request): GoogleAuthConfigStatus {
  const supabaseUrl = normalizeSupabaseUrl(process.env.SUPABASE_URL);
  const supabaseAnon = process.env.SUPABASE_ANON_KEY?.trim();
  const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();

  const origin = resolvePublicAppOrigin(req);
  const callbackUrl = `${origin}/auth/callback`;

  const supabaseReady = Boolean(supabaseUrl && supabaseAnon && /^https?:\/\//i.test(supabaseUrl));
  const googleReady = Boolean(googleClientId && googleClientSecret);

  const mode: GoogleOAuthMode = supabaseReady
    ? 'supabase'
    : googleReady
      ? 'google_oauth'
      : 'unconfigured';

  return {
    configured: mode !== 'unconfigured',
    mode,
    callbackUrl,
    supabaseUrlConfigured: Boolean(supabaseUrl),
    googleClientIdConfigured: Boolean(googleClientId),
  };
}

export function signOAuthState(payload: Omit<SignedOAuthState, 'exp' | 'nonce'>): string {
  const full: SignedOAuthState = {
    nonce: crypto.randomBytes(12).toString('hex'),
    role: payload.role,
    lang: payload.lang,
    mode: payload.mode,
    referral_code: payload.referral_code || undefined,
    exp: Date.now() + 10 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyOAuthState(rawState: string): SignedOAuthState | null {
  const parts = String(rawState || '').split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as SignedOAuthState;
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    if (!['CUSTOMER', 'SELLER', 'MERCHANT', 'AFFILIATE', 'CREATOR'].includes(parsed.role)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function buildProviderGoogleAuthUrl(params: {
  req: Request;
  role: 'CUSTOMER' | 'SELLER' | 'MERCHANT' | 'AFFILIATE';
  lang: Language;
  referralCode?: string;
}): { configured: boolean; mode: GoogleOAuthMode; url: string | null; callbackUrl: string } {
  const status = getGoogleAuthConfigStatus(params.req);
  if (!status.configured) {
    return {
      configured: false,
      mode: 'unconfigured',
      url: null,
      callbackUrl: status.callbackUrl,
    };
  }

  if (status.mode === 'supabase') {
    const supabaseUrl = normalizeSupabaseUrl(process.env.SUPABASE_URL);
    const state = signOAuthState({
      role: params.role,
      lang: params.lang,
      mode: 'supabase',
      referral_code: params.referralCode,
    });
    const redirectTo = `${status.callbackUrl}?bazarooo_state=${encodeURIComponent(state)}`;
    const authParams = new URLSearchParams({
      provider: 'google',
      redirect_to: redirectTo,
      prompt: 'select_account',
    });
    return {
      configured: true,
      mode: 'supabase',
      url: `${supabaseUrl}/auth/v1/authorize?${authParams.toString()}`,
      callbackUrl: status.callbackUrl,
    };
  }

  // Direct Google OAuth 2.0 Authorization Endpoint
  const state = signOAuthState({
    role: params.role,
    lang: params.lang,
    mode: 'google_oauth',
    referral_code: params.referralCode,
  });
  const authParams = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
    redirect_uri: status.callbackUrl,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
    access_type: 'online',
  });
  return {
    configured: true,
    mode: 'google_oauth',
    url: `https://accounts.google.com/o/oauth2/v2/auth?${authParams.toString()}`,
    callbackUrl: status.callbackUrl,
  };
}

export async function exchangeGoogleCodeForIdentity(params: {
  code: string;
  callbackUrl: string;
}): Promise<VerifiedGoogleIdentity> {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error('Google OAuth client credentials are not configured');
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: params.code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: params.callbackUrl,
      grant_type: 'authorization_code',
    }).toString(),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => '');
    throw new Error(`Failed to exchange Google OAuth code (${tokenRes.status}): ${errText.slice(0, 120)}`);
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string; id_token?: string };
  if (!tokenData.access_token) {
    throw new Error('Google OAuth did not return an access token');
  }

  const userInfoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  if (!userInfoRes.ok) {
    throw new Error('Failed to verify Google user profile');
  }

  const info = (await userInfoRes.json()) as {
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
    picture?: string;
  };

  if (!info.sub || !info.email) {
    throw new Error('Google profile missing required sub or email');
  }

  return {
    sub: info.sub,
    email: info.email,
    emailVerified: Boolean(info.email_verified),
    fullName: info.name || info.email.split('@')[0],
    avatarUrl: info.picture || null,
  };
}

export async function verifySupabaseTokenForGoogleIdentity(
  accessToken: string
): Promise<VerifiedGoogleIdentity> {
  const supabaseUrl = normalizeSupabaseUrl(process.env.SUPABASE_URL);
  const supabaseAnon = process.env.SUPABASE_ANON_KEY?.trim();
  if (!supabaseUrl || !supabaseAnon) {
    throw new Error('Supabase Auth is not configured on the server');
  }

  const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: {
      apikey: supabaseAnon,
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!res.ok) {
    throw new Error('Invalid or expired Supabase auth token');
  }

  const user = (await res.json()) as {
    id?: string;
    email?: string;
    email_confirmed_at?: string | null;
    app_metadata?: { provider?: string; providers?: string[] };
    user_metadata?: { full_name?: string; name?: string; avatar_url?: string; picture?: string; email_verified?: boolean };
  };

  const providers = user.app_metadata?.providers || [];
  const isGoogle = user.app_metadata?.provider === 'google' || providers.includes('google');
  if (!isGoogle) {
    throw new Error('Authenticated Supabase user is not a Google OAuth identity');
  }

  if (!user.id || !user.email) {
    throw new Error('Supabase Google user missing email or id');
  }

  const emailVerified = Boolean(user.email_confirmed_at || user.user_metadata?.email_verified);
  return {
    sub: user.id,
    email: user.email,
    emailVerified,
    fullName:
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      user.email.split('@')[0],
    avatarUrl: user.user_metadata?.avatar_url || user.user_metadata?.picture || null,
  };
}
