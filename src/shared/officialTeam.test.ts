import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccessEmployeeWorkspace,
  canEmployeePublishDirectly,
  canTransitionEmployeeTaskStatus,
  EMPLOYEE_ROLE_PRESET_PERMISSIONS,
  hasEmployeePermission,
  isOfficialMediaPubliclyVisible,
  isProductPubliclyVisible,
  normalizeHashtags,
  OFFICIAL_STORE_ID,
  resolveProductEffectiveStock,
  resolveProductStatus,
  sanitizeEmployeePermissions,
  sanitizePublicReelPayload,
} from './rbac';
import type { EmployeeProfile, Product, ProductVideo, Store } from './types';

function makeOfficialStore(): Store {
  return {
    id: OFFICIAL_STORE_ID,
    owner_id: 'user-admin',
    name: 'BAZAROOO Official',
    slug: 'bazarooo-official',
    username: 'bazarooo_official',
    description: 'Official flagship store',
    country_code: 'MA',
    region: '',
    city: 'Casablanca',
    currency_code: 'MAD',
    whatsapp_phone: '+212600000000',
    social_links: {},
    logo_url: '/assets/aistudio/file_0000000002e0821080235386b25ad42b_3dfcc1af.png',
    banner_url: null,
    is_official: true,
    is_verified: true,
    is_active: true,
    followers_count: 10,
    visits_count: 100,
    rating_avg: 5,
    rating_count: 1,
    is_demo: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
}

test('Official Store preset roles cover Store, Content, Product, Orders, and Customer Support', () => {
  assert.ok(EMPLOYEE_ROLE_PRESET_PERMISSIONS.content_manager);
  assert.ok(EMPLOYEE_ROLE_PRESET_PERMISSIONS.content_manager.permissions.includes('publish_reels'));
  assert.ok(EMPLOYEE_ROLE_PRESET_PERMISSIONS.content_manager.permissions.includes('publish_stories'));
  assert.ok(EMPLOYEE_ROLE_PRESET_PERMISSIONS.content_manager.permissions.includes('manage_reels'));
  assert.equal(EMPLOYEE_ROLE_PRESET_PERMISSIONS.content_manager.permissions.includes('update_orders'), false);

  assert.ok(EMPLOYEE_ROLE_PRESET_PERMISSIONS.store_manager.permissions.includes('manage_store_info'));
  assert.ok(EMPLOYEE_ROLE_PRESET_PERMISSIONS.product_manager.permissions.includes('manage_products'));
  assert.ok(EMPLOYEE_ROLE_PRESET_PERMISSIONS.order_manager.permissions.includes('update_orders'));
  assert.ok(EMPLOYEE_ROLE_PRESET_PERMISSIONS.customer_support.permissions.includes('manage_support'));

  assert.deepEqual(
    sanitizeEmployeePermissions(['publish_reels', 'manage_support', 'unknown_perm']),
    ['publish_reels', 'manage_support']
  );
});

test('canAccessEmployeeWorkspace requires active status, EMPLOYEE role, and Official Store assignment', () => {
  const emp: EmployeeProfile = {
    id: 'emp-1',
    user_id: 'u-emp-1',
    store_id: OFFICIAL_STORE_ID,
    full_name: 'Salma Content',
    email: 'salma@bazarooo.com',
    phone: '',
    avatar_url: null,
    department: 'Content',
    job_title: 'Content Manager',
    preset_role: 'content_manager',
    permissions: ['publish_reels', 'manage_reels'],
    assigned_tasks: [],
    requires_content_approval: false,
    status: 'active',
    created_by: 'user-admin',
    last_active_at: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  assert.equal(canAccessEmployeeWorkspace({ role: 'EMPLOYEE', is_suspended: false }, emp), true);
  assert.equal(
    canAccessEmployeeWorkspace({ role: 'EMPLOYEE', is_suspended: false }, { ...emp, status: 'suspended' }),
    false
  );
  assert.equal(canAccessEmployeeWorkspace({ role: 'CUSTOMER', is_suspended: false }, emp), false);
  assert.equal(
    canAccessEmployeeWorkspace({ role: 'EMPLOYEE', is_suspended: false }, { ...emp, store_id: 'other-store' }),
    false
  );
  assert.equal(hasEmployeePermission({ role: 'EMPLOYEE', is_suspended: false }, emp, ['publish_reels']), true);
  assert.equal(hasEmployeePermission({ role: 'EMPLOYEE', is_suspended: false }, emp, ['manage_products']), false);
});

test('canEmployeePublishDirectly respects draft mode, requires_content_approval, and publish permissions', () => {
  const contentEmp = {
    status: 'active' as const,
    permissions: ['publish_reels' as const, 'manage_reels' as const],
    requires_content_approval: false,
  };

  assert.deepEqual(
    canEmployeePublishDirectly({
      user: { role: 'EMPLOYEE', is_suspended: false },
      employeeRecord: contentEmp,
      mediaKind: 'reel',
    }),
    { approvalStatus: 'published', isActive: true }
  );

  assert.deepEqual(
    canEmployeePublishDirectly({
      user: { role: 'EMPLOYEE', is_suspended: false },
      employeeRecord: contentEmp,
      mediaKind: 'reel',
      saveAsDraft: true,
    }),
    { approvalStatus: 'draft', isActive: false }
  );

  assert.deepEqual(
    canEmployeePublishDirectly({
      user: { role: 'EMPLOYEE', is_suspended: false },
      employeeRecord: { ...contentEmp, requires_content_approval: true },
      mediaKind: 'reel',
    }),
    { approvalStatus: 'pending_approval', isActive: false }
  );

  assert.deepEqual(
    canEmployeePublishDirectly({
      user: { role: 'SUPER_ADMIN', is_suspended: false },
      employeeRecord: { ...contentEmp, requires_content_approval: true },
      mediaKind: 'reel',
    }),
    { approvalStatus: 'published', isActive: true }
  );
});

test('sanitizePublicReelPayload attributes Official Store reels to BAZAROOO Official and strips employee_id', () => {
  const store = makeOfficialStore();
  const rawVideo: ProductVideo = {
    id: 'vid-official-1',
    product_id: 'prod-1',
    store_id: OFFICIAL_STORE_ID,
    seller_id: 'user-admin',
    author_name: 'Salma Personal',
    creator_id: null,
    employee_id: 'emp-1',
    updated_by_employee_id: 'emp-1',
    approval_status: 'published',
    hashtags: ['#Bazarooo', '#Promo'],
    video_url: '/uploads/demo.mp4',
    poster_url: '/uploads/demo.jpg',
    title_ar: 'عرض رسمي',
    title_fr: 'Offre officielle',
    title_en: 'Official Offer',
    duration_seconds: 15,
    likes_count: 0,
    comments_count: 0,
    saves_count: 0,
    views_count: 0,
    affiliate_code: null,
    is_active: true,
    is_demo: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  const sanitized = sanitizePublicReelPayload(rawVideo, store);
  assert.equal(sanitized.author_name, 'BAZAROOO Official');
  assert.equal((sanitized as unknown as Record<string, unknown>).employee_id, undefined);
  assert.equal((sanitized as unknown as Record<string, unknown>).updated_by_employee_id, undefined);
  assert.equal(isOfficialMediaPubliclyVisible(rawVideo), true);
  assert.equal(isOfficialMediaPubliclyVisible({ ...rawVideo, approval_status: 'draft' }), false);
  assert.equal(isOfficialMediaPubliclyVisible({ ...rawVideo, approval_status: 'pending_approval' }), false);
});

test('Archived products are hidden publicly and variant stock sums cleanly', () => {
  const store = makeOfficialStore();
  const product: Product = {
    id: 'p-official-1',
    store_id: OFFICIAL_STORE_ID,
    category_id: 'cat-1',
    country_code: 'MA',
    available_countries: ['ALL'],
    title_ar: 'حذاء رياضي',
    title_fr: 'Baskets',
    title_en: 'Sneakers',
    description_ar: '',
    description_fr: '',
    description_en: '',
    price_mad: 450,
    currency_code: 'MAD',
    discount_percent: 10,
    stock: 8,
    sizes: ['40', '41', '42'],
    colors: ['Black', 'Orange'],
    variants: [
      { id: 'v1', size: '40', color: 'Black', stock: 3 },
      { id: 'v2', size: '41', color: 'Orange', stock: 5 },
    ],
    is_archived: false,
    images: [],
    is_active: true,
    favorites_count: 0,
    views_count: 0,
    is_demo: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  assert.equal(resolveProductEffectiveStock(product), 8);
  assert.equal(isProductPubliclyVisible(product, store, 'MA'), true);
  const archived = { ...product, is_archived: true };
  assert.equal(resolveProductStatus(archived), 'HIDDEN');
  assert.equal(isProductPubliclyVisible(archived, store, 'MA'), false);
});

test('Hashtag normalization and task status transitions work deterministically', () => {
  assert.deepEqual(normalizeHashtags('#Bazarooo, promo,  #flash #Bazarooo'), [
    '#Bazarooo',
    '#promo',
    '#flash',
  ]);
  assert.equal(canTransitionEmployeeTaskStatus('pending', 'in_progress', false), true);
  assert.equal(canTransitionEmployeeTaskStatus('pending', 'cancelled', false), false);
  assert.equal(canTransitionEmployeeTaskStatus('pending', 'cancelled', true), true);
  assert.equal(canTransitionEmployeeTaskStatus('cancelled', 'in_progress', false), false);
});
