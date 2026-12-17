import type { Language, Profile, UserRole } from './types';
import { isSuperAdminRole, normalizeRole } from './rbac';

export interface VerifiedGoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  fullName: string;
  avatarUrl: string | null;
}

export function sanitizeGoogleSignupRole(
  rawRole?: string | null
): 'CUSTOMER' | 'SELLER' | 'MERCHANT' | 'AFFILIATE' {
  const upper = String(rawRole || '').trim().toUpperCase();
  if (upper === 'MERCHANT') return 'MERCHANT';
  if (upper === 'SELLER') return 'SELLER';
  if (upper === 'AFFILIATE' || upper === 'CREATOR') return 'AFFILIATE';
  return 'CUSTOMER';
}

export function parseAdminAllowlist(rawEnv?: string | null): string[] {
  if (!rawEnv) return [];
  return rawEnv
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.length > 3 && e.includes('@'));
}

export type GoogleIdentityResolution =
  | {
      ok: true;
      action: 'linked';
      existingUserId: string;
      user: Profile;
      isNewCreator: false;
      isNewAffiliate: false;
    }
  | {
      ok: true;
      action: 'created';
      user: Profile;
      isNewCreator: boolean;
      isNewAffiliate: boolean;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

/**
 * Pure identity resolution & account-linking logic for Google Sign-In.
 * - Never creates duplicate profiles for the same verified email.
 * - Preserves existing roles (CUSTOMER, SELLER, AFFILIATE, EMPLOYEE, SUPER_ADMIN).
 * - Never grants SUPER_ADMIN or EMPLOYEE role on public signup unless the account
 *   already holds non-demo privileges or verified email is in ADMIN_GOOGLE_EMAILS.
 */
export function resolveGoogleIdentityAction(params: {
  profiles: Profile[];
  hasPasswordForUser: (userId: string) => boolean;
  identity: VerifiedGoogleIdentity;
  requestedRole?: string | null;
  authorizedAdminEmails?: string[];
  defaultCountryCode?: string;
  preferredLang?: Language;
  generateId: () => string;
  nowIso: string;
}): GoogleIdentityResolution {
  const {
    profiles,
    hasPasswordForUser,
    identity,
    requestedRole,
    authorizedAdminEmails = [],
    defaultCountryCode = 'MA',
    preferredLang = 'ar',
    generateId,
    nowIso,
  } = params;

  if (!identity.emailVerified) {
    return {
      ok: false,
      status: 403,
      error: 'Google account email must be verified',
    };
  }

  const sub = String(identity.sub || '').trim();
  const normalizedEmail = String(identity.email || '').trim().toLowerCase();
  if (!sub || !normalizedEmail || !normalizedEmail.includes('@')) {
    return {
      ok: false,
      status: 400,
      error: 'Valid verified Google identity is required',
    };
  }

  const normalizedAllowlist = new Set(
    authorizedAdminEmails.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean)
  );
  const isServerAuthorizedAdmin = normalizedAllowlist.has(normalizedEmail);

  const bySub = profiles.find((p) => p.google_sub && p.google_sub === sub);
  const byEmail = profiles.find((p) => p.email.toLowerCase() === normalizedEmail);
  const existing = bySub || byEmail;

  if (existing) {
    if (existing.is_suspended) {
      return {
        ok: false,
        status: 403,
        error: 'Account is suspended',
      };
    }

    if (existing.google_sub && existing.google_sub !== sub) {
      return {
        ok: false,
        status: 409,
        error: 'This account is already linked to a different Google identity',
      };
    }

    let preservedRole: UserRole = normalizeRole(existing.role);
    if (isSuperAdminRole(existing.role) && existing.is_demo) {
      preservedRole = 'CUSTOMER';
    } else if (isServerAuthorizedAdmin && !existing.is_demo && !isSuperAdminRole(existing.role)) {
      preservedRole = 'SUPER_ADMIN';
    }

    const hasPwd = hasPasswordForUser(existing.id);
    const updated: Profile = {
      ...existing,
      role: preservedRole,
      google_sub: sub,
      email_verified: true,
      auth_provider: hasPwd ? 'both' : 'google',
      avatar_url: existing.avatar_url || identity.avatarUrl || null,
      full_name:
        existing.full_name && existing.full_name.trim().length > 0
          ? existing.full_name
          : identity.fullName.trim() || normalizedEmail.split('@')[0],
      updated_at: nowIso,
    };

    return {
      ok: true,
      action: 'linked',
      existingUserId: existing.id,
      user: updated,
      isNewCreator: false,
      isNewAffiliate: false,
    };
  }

  const assignedRole: UserRole = isServerAuthorizedAdmin
    ? 'SUPER_ADMIN'
    : sanitizeGoogleSignupRole(requestedRole);

  const newUser: Profile = {
    id: generateId(),
    email: normalizedEmail,
    full_name: (identity.fullName || '').trim() || normalizedEmail.split('@')[0],
    phone: '',
    role: assignedRole,
    avatar_url: identity.avatarUrl || null,
    country_code: defaultCountryCode || 'MA',
    city: '',
    preferred_lang: preferredLang,
    auth_provider: 'google',
    google_sub: sub,
    email_verified: true,
    is_suspended: false,
    is_demo: false,
    created_at: nowIso,
    updated_at: nowIso,
  };

  return {
    ok: true,
    action: 'created',
    user: newUser,
    isNewCreator: assignedRole === 'AFFILIATE',
    isNewAffiliate: assignedRole === 'AFFILIATE',
  };
}
