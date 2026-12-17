import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyProductStockUpdate,
  canActorModifyEmployee,
  hasEmployeePermission,
  hasRole,
  isAdminUser,
  isCustomerOnlyUser,
  isFeaturedProductEligible,
  isMerchantUser,
  isProductPubliclyVisible,
  normalizeRole,
  resolveProductStatus,
  sanitizeEmployeePermissions,
} from './rbac';
import type { EmployeeProfile, FeaturedProduct, Product, Store } from './types';

test('normalizeRole and multi-role helpers handle ADMIN, MERCHANT, SELLER, and dual roles', () => {
  assert.equal(normalizeRole('ADMIN'), 'SUPER_ADMIN');
  assert.equal(normalizeRole('SUPER_ADMIN'), 'SUPER_ADMIN');
  assert.equal(normalizeRole('CREATOR'), 'AFFILIATE');
  assert.equal(normalizeRole('AFFILIATE'), 'AFFILIATE');
  assert.equal(normalizeRole('EMPLOYEE'), 'EMPLOYEE');
  assert.equal(normalizeRole('MERCHANT'), 'MERCHANT');
  assert.equal(normalizeRole('SELLER'), 'SELLER');
  assert.equal(normalizeRole('CUSTOMER'), 'CUSTOMER');
  assert.equal(normalizeRole('unknown'), 'CUSTOMER');

  const dualUser = { role: 'ADMIN' as const, roles: ['ADMIN' as const, 'MERCHANT' as const], is_merchant: true, is_admin: true };
  assert.equal(isAdminUser(dualUser), true);
  assert.equal(isMerchantUser(dualUser), true);
  assert.equal(hasRole(dualUser, 'SELLER'), true);
  assert.equal(hasRole(dualUser, 'MERCHANT'), true);
  assert.equal(hasRole(dualUser, 'ADMIN'), true);
  assert.equal(isCustomerOnlyUser(dualUser), false);
  assert.equal(isCustomerOnlyUser({ role: 'CUSTOMER' }), true);
});

test('hasEmployeePermission checks SUPER_ADMIN, active EMPLOYEE permissions, and suspended state', () => {
  const emp: Pick<EmployeeProfile, 'status' | 'permissions'> = {
    status: 'active',
    permissions: ['view_orders', 'update_orders'],
  };

  assert.equal(
    hasEmployeePermission({ role: 'SUPER_ADMIN', is_suspended: false }, null, ['approve_withdrawals']),
    true
  );
  assert.equal(
    hasEmployeePermission({ role: 'EMPLOYEE', is_suspended: false }, emp, ['view_orders']),
    true
  );
  assert.equal(
    hasEmployeePermission({ role: 'EMPLOYEE', is_suspended: false }, emp, ['approve_withdrawals']),
    false
  );
  assert.equal(
    hasEmployeePermission(
      { role: 'EMPLOYEE', is_suspended: false },
      { ...emp, status: 'suspended' },
      ['view_orders']
    ),
    false
  );
  assert.equal(
    hasEmployeePermission({ role: 'SELLER', is_suspended: false }, emp, ['view_orders']),
    false
  );
});

test('canActorModifyEmployee blocks non-super-admins, self-modification, and super-admin escalation', () => {
  const superAdmin = { id: 'u-sa', role: 'SUPER_ADMIN' as const, is_suspended: false };
  const employee = { id: 'u-emp', role: 'EMPLOYEE' as const, is_suspended: false };

  assert.equal(
    canActorModifyEmployee({
      actor: employee,
      targetEmployee: { id: 'emp-1', user_id: 'u-other' },
    }).allowed,
    false
  );
  assert.equal(
    canActorModifyEmployee({
      actor: superAdmin,
      targetEmployee: { id: 'emp-1', user_id: 'u-sa' },
    }).allowed,
    false
  );
  assert.equal(
    canActorModifyEmployee({
      actor: superAdmin,
      targetEmployee: { id: 'emp-1', user_id: 'u-emp' },
      requestedRolePromotion: 'SUPER_ADMIN',
    }).allowed,
    false
  );
  assert.equal(
    canActorModifyEmployee({
      actor: superAdmin,
      targetEmployee: { id: 'emp-1', user_id: 'u-emp' },
    }).allowed,
    true
  );
});

test('sanitizeEmployeePermissions drops unknown values', () => {
  assert.deepEqual(
    sanitizeEmployeePermissions(['view_stores', 'hack_everything', 'view_stores', 'manage_featured']),
    ['view_stores', 'manage_featured']
  );
});

test('Product lifecycle status and Featured Product eligibility enforce stock and date windows', () => {
  const store: Store = {
    id: 's-1',
    owner_id: 'u-1',
    name: 'Atlas',
    slug: 'atlas',
    username: 'atlas',
    description: '',
    country_code: 'MA',
    region: '',
    city: 'Casablanca',
    currency_code: 'MAD',
    whatsapp_phone: '',
    social_links: {},
    logo_url: null,
    banner_url: null,
    is_verified: true,
    is_active: true,
    followers_count: 0,
    visits_count: 0,
    rating_avg: 5,
    rating_count: 1,
    is_demo: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
  const product: Product = {
    id: 'p-1',
    store_id: 's-1',
    category_id: 'cat-1',
    country_code: 'MA',
    available_countries: ['MA', 'AE'],
    title_ar: 'منتج',
    title_fr: 'Produit',
    title_en: 'Product',
    description_ar: '',
    description_fr: '',
    description_en: '',
    price_mad: 100,
    currency_code: 'MAD',
    discount_percent: 0,
    stock: 3,
    status: 'ACTIVE',
    images: [],
    is_active: true,
    favorites_count: 0,
    views_count: 0,
    is_demo: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  assert.equal(resolveProductStatus(product), 'ACTIVE');
  assert.equal(isProductPubliclyVisible(product, store, 'MA'), true);
  assert.equal(isProductPubliclyVisible(product, store, 'FR'), false);

  const outOfStock = { ...product, stock: 0 };
  assert.equal(resolveProductStatus(outOfStock), 'OUT_OF_STOCK');
  assert.equal(isProductPubliclyVisible(outOfStock, store, 'MA'), false);

  const featured: FeaturedProduct = {
    id: 'fp-1',
    product_id: 'p-1',
    store_id: 's-1',
    seller_id: 'u-1',
    promo_image_url: null,
    promo_title_ar: '',
    promo_title_fr: '',
    promo_title_en: '',
    promo_desc_ar: '',
    promo_desc_fr: '',
    promo_desc_en: '',
    priority: 1,
    target_countries: ['MA'],
    starts_at: '2026-11-01T00:00:00Z',
    ends_at: '2026-12-01T00:00:00Z',
    is_active: true,
    is_demo: false,
    created_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-01T00:00:00Z',
  };

  const insideWindow = Date.parse('2026-11-15T00:00:00Z');
  const outsideWindow = Date.parse('2026-12-05T00:00:00Z');

  assert.equal(isFeaturedProductEligible(featured, product, store, 'MA', insideWindow), true);
  assert.equal(isFeaturedProductEligible(featured, product, store, 'AE', insideWindow), false);
  assert.equal(isFeaturedProductEligible(featured, outOfStock, store, 'MA', insideWindow), false);
  assert.equal(isFeaturedProductEligible(featured, product, store, 'MA', outsideWindow), false);

  // Restock behavior: auto_republish_on_restock = true vs false
  assert.deepEqual(
    applyProductStockUpdate({ stock: 3, is_active: true, status: 'ACTIVE', auto_republish_on_restock: true }, 0),
    { stock: 0, is_active: false, status: 'OUT_OF_STOCK' }
  );
  assert.deepEqual(
    applyProductStockUpdate({ stock: 0, is_active: false, status: 'OUT_OF_STOCK', auto_republish_on_restock: true }, 10),
    { stock: 10, is_active: true, status: 'ACTIVE' }
  );
  assert.deepEqual(
    applyProductStockUpdate({ stock: 0, is_active: false, status: 'OUT_OF_STOCK', auto_republish_on_restock: false }, 10),
    { stock: 10, is_active: false, status: 'DRAFT' }
  );
  assert.deepEqual(
    applyProductStockUpdate(
      { stock: 0, is_active: false, status: 'OUT_OF_STOCK', auto_republish_on_restock: false },
      10,
      { forceActive: true }
    ),
    { stock: 10, is_active: true, status: 'ACTIVE' }
  );
});

