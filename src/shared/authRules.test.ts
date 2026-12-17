import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAdminAllowlist,
  resolveGoogleIdentityAction,
  sanitizeGoogleSignupRole,
} from './authRules';
import type { Profile } from './types';

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'u-1',
    email: 'user@example.com',
    full_name: 'Existing User',
    phone: '',
    role: 'CUSTOMER',
    avatar_url: null,
    country_code: 'MA',
    city: '',
    preferred_lang: 'ar',
    auth_provider: 'email',
    google_sub: null,
    email_verified: false,
    is_suspended: false,
    is_demo: false,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('sanitizeGoogleSignupRole permits CUSTOMER, MERCHANT, SELLER, AFFILIATE/CREATOR and rejects ADMIN/SUPER_ADMIN/EMPLOYEE', () => {
  assert.equal(sanitizeGoogleSignupRole('CUSTOMER'), 'CUSTOMER');
  assert.equal(sanitizeGoogleSignupRole('MERCHANT'), 'MERCHANT');
  assert.equal(sanitizeGoogleSignupRole('SELLER'), 'SELLER');
  assert.equal(sanitizeGoogleSignupRole('AFFILIATE'), 'AFFILIATE');
  assert.equal(sanitizeGoogleSignupRole('CREATOR'), 'AFFILIATE');
  assert.equal(sanitizeGoogleSignupRole('ADMIN'), 'CUSTOMER');
  assert.equal(sanitizeGoogleSignupRole('SUPER_ADMIN'), 'CUSTOMER');
  assert.equal(sanitizeGoogleSignupRole('EMPLOYEE'), 'CUSTOMER');
  assert.equal(sanitizeGoogleSignupRole(undefined), 'CUSTOMER');
});

test('parseAdminAllowlist normalizes and filters emails', () => {
  assert.deepEqual(parseAdminAllowlist(' Admin@Bazarooo.com , invalid , ops@bazarooo.com '), [
    'admin@bazarooo.com',
    'ops@bazarooo.com',
  ]);
  assert.deepEqual(parseAdminAllowlist(''), []);
});

test('resolveGoogleIdentityAction creates new CUSTOMER, SELLER, and AFFILIATE profiles without allowing client SUPER_ADMIN/EMPLOYEE', () => {
  const resCreator = resolveGoogleIdentityAction({
    profiles: [],
    hasPasswordForUser: () => false,
    identity: {
      sub: 'google-sub-1',
      email: 'Creator@Example.com',
      emailVerified: true,
      fullName: 'Lina Affiliate',
      avatarUrl: 'https://img.example/a.png',
    },
    requestedRole: 'AFFILIATE',
    defaultCountryCode: 'AE',
    preferredLang: 'fr',
    generateId: () => 'u-new-1',
    nowIso: '2026-11-26T12:00:00.000Z',
  });

  assert.equal(resCreator.ok, true);
  if (resCreator.ok) {
    assert.equal(resCreator.action, 'created');
    assert.equal(resCreator.isNewAffiliate, true);
    assert.equal(resCreator.user.email, 'creator@example.com');
    assert.equal(resCreator.user.role, 'AFFILIATE');
    assert.equal(resCreator.user.country_code, 'AE');
    assert.equal(resCreator.user.auth_provider, 'google');
  }

  for (const blockedRole of ['ADMIN', 'SUPER_ADMIN', 'EMPLOYEE']) {
    const resAttempted = resolveGoogleIdentityAction({
      profiles: [],
      hasPasswordForUser: () => false,
      identity: {
        sub: `google-sub-${blockedRole}`,
        email: `${blockedRole.toLowerCase()}@example.com`,
        emailVerified: true,
        fullName: 'Attacker',
        avatarUrl: null,
      },
      requestedRole: blockedRole,
      generateId: () => `u-new-${blockedRole}`,
      nowIso: '2026-11-26T12:00:00.000Z',
    });
    assert.equal(resAttempted.ok, true);
    if (resAttempted.ok) {
      assert.equal(resAttempted.user.role, 'CUSTOMER');
    }
  }
});

test('resolveGoogleIdentityAction links existing email without duplicate account and preserves SELLER/AFFILIATE/SUPER_ADMIN roles', () => {
  const sellerProfile = makeProfile({
    id: 'u-seller',
    email: 'seller@bazarooo.com',
    role: 'SELLER',
    full_name: 'Atlas Seller',
  });
  const adminProfile = makeProfile({
    id: 'u-admin',
    email: 'boss@bazarooo.com',
    role: 'ADMIN',
    is_demo: false,
  });
  const demoAdmin = makeProfile({
    id: 'u-demo-admin',
    email: 'demo-admin@bazarooo.com',
    role: 'SUPER_ADMIN',
    is_demo: true,
  });

  const linkedSeller = resolveGoogleIdentityAction({
    profiles: [sellerProfile, adminProfile, demoAdmin],
    hasPasswordForUser: (id) => id === 'u-seller',
    identity: {
      sub: 'sub-seller-1',
      email: 'SELLER@BAZAROOO.COM',
      emailVerified: true,
      fullName: 'Google Name',
      avatarUrl: 'https://img.example/avatar.jpg',
    },
    requestedRole: 'CUSTOMER',
    generateId: () => 'unused',
    nowIso: '2026-11-26T12:00:00.000Z',
  });

  assert.equal(linkedSeller.ok, true);
  if (linkedSeller.ok) {
    assert.equal(linkedSeller.action, 'linked');
    assert.equal(linkedSeller.isNewAffiliate, false);
    assert.equal(linkedSeller.user.id, 'u-seller');
    assert.equal(linkedSeller.user.role, 'SELLER');
    assert.equal(linkedSeller.user.auth_provider, 'both');
    assert.equal(linkedSeller.user.full_name, 'Atlas Seller');
    assert.equal(linkedSeller.user.google_sub, 'sub-seller-1');
  }

  const linkedAdmin = resolveGoogleIdentityAction({
    profiles: [sellerProfile, adminProfile, demoAdmin],
    hasPasswordForUser: () => true,
    identity: {
      sub: 'sub-admin-1',
      email: 'boss@bazarooo.com',
      emailVerified: true,
      fullName: 'Boss',
      avatarUrl: null,
    },
    generateId: () => 'unused',
    nowIso: '2026-11-26T12:00:00.000Z',
  });
  assert.equal(linkedAdmin.ok, true);
  if (linkedAdmin.ok) {
    assert.equal(linkedAdmin.user.role, 'SUPER_ADMIN');
  }

  // Demo ADMIN is downgraded to CUSTOMER when linked via Google
  const linkedDemoAdmin = resolveGoogleIdentityAction({
    profiles: [demoAdmin],
    hasPasswordForUser: () => true,
    identity: {
      sub: 'sub-demo',
      email: 'demo-admin@bazarooo.com',
      emailVerified: true,
      fullName: 'Demo',
      avatarUrl: null,
    },
    generateId: () => 'unused',
    nowIso: '2026-11-26T12:00:00.000Z',
  });
  assert.equal(linkedDemoAdmin.ok, true);
  if (linkedDemoAdmin.ok) {
    assert.equal(linkedDemoAdmin.user.role, 'CUSTOMER');
  }
});

test('resolveGoogleIdentityAction promotes allowlisted SUPER_ADMIN emails and rejects unverified or conflicting sub', () => {
  const unverified = resolveGoogleIdentityAction({
    profiles: [],
    hasPasswordForUser: () => false,
    identity: {
      sub: 'sub-x',
      email: 'test@example.com',
      emailVerified: false,
      fullName: 'Test',
      avatarUrl: null,
    },
    generateId: () => 'u-x',
    nowIso: '2026-11-26T12:00:00.000Z',
  });
  assert.equal(unverified.ok, false);
  if (!unverified.ok) assert.equal(unverified.status, 403);

  const allowlisted = resolveGoogleIdentityAction({
    profiles: [],
    hasPasswordForUser: () => false,
    identity: {
      sub: 'sub-root-admin',
      email: 'founder@bazarooo.com',
      emailVerified: true,
      fullName: 'Founder',
      avatarUrl: null,
    },
    authorizedAdminEmails: ['founder@bazarooo.com'],
    generateId: () => 'u-admin-new',
    nowIso: '2026-11-26T12:00:00.000Z',
  });
  assert.equal(allowlisted.ok, true);
  if (allowlisted.ok) {
    assert.equal(allowlisted.user.role, 'SUPER_ADMIN');
  }

  const conflict = resolveGoogleIdentityAction({
    profiles: [makeProfile({ id: 'u-c', email: 'c@example.com', google_sub: 'sub-original' })],
    hasPasswordForUser: () => false,
    identity: {
      sub: 'sub-other',
      email: 'c@example.com',
      emailVerified: true,
      fullName: 'Other',
      avatarUrl: null,
    },
    generateId: () => 'unused',
    nowIso: '2026-11-26T12:00:00.000Z',
  });
  assert.equal(conflict.ok, false);
  if (!conflict.ok) assert.equal(conflict.status, 409);
});
