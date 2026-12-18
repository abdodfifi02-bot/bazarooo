import crypto from 'node:crypto';
import type { Router } from 'express';
import {
  calculateDiscountedPrice,
  computeOrderStockTransition,
  computeRatingStats,
  findDuplicateProduct,
  generateUniqueStoreSlug,
  isStoreSubscriptionActive,
  isStoryActive,
  normalizeCategoryId,
  parseNonNegativeInt,
  sanitizeSafeUrl,
  validateStoreSlug,
} from '../shared/rules.ts';
import {
  normalizeReferralCode,
  resolveAffiliateByReferralCode,
  roundMoney,
} from '../shared/affiliateRules.ts';
import {
  OFFICIAL_STORE_ID,
  applyProductStockUpdate,
  canActorModifyEmployee,
  EMPLOYEE_ROLE_PRESET_PERMISSIONS,
  hasRole,
  isFeaturedProductEligible,
  isProductPubliclyVisible,
  isSuperAdminRole,
  normalizeRole,
  resolveProductStatus,
  sanitizeEmployeePermissions,
} from '../shared/rbac.ts';
import type {
  EmployeeInvitation,
  EmployeeProfile,
  EmployeeRoleDefinition,
  EmployeeRolePreset,
  FeaturedProduct,
  Product,
  Profile,
  SellerDiscount,
} from '../shared/types.ts';
import {
  type AuthedRequest,
  hashPassword,
  recordActorAudit,
  requireAuth,
  requirePermission,
  requireRole,
  requireSuperAdmin,
  setSessionCookie,
  signSessionToken,
} from './auth.ts';
import { addNotification, ensureOfficialStoreSeeded, getDb, saveDb } from './store.ts';

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function attachProductRating(db: ReturnType<typeof getDb>, product: Product): Product {
  const stats = computeRatingStats((db.product_reviews || []).filter((r) => r.product_id === product.id));
  return {
    ...product,
    rating_avg: stats.rating_avg,
    rating_count: stats.rating_count,
  };
}

export function registerMasterPlatformRoutes(router: Router) {
  // ---------------- PUBLIC FEATURED PRODUCTS (اختيارات BAZAROOO) ----------------
  router.get('/featured-products', (req: AuthedRequest, res) => {
    const db = getDb();
    const country = typeof req.query.country === 'string' ? req.query.country.trim().toUpperCase() : 'ALL';
    const demoEnabled = false;
    const nowMs = Date.now();
    const productMap = new Map(db.products.map((p) => [p.id, p]));
    const storeMap = new Map(db.stores.map((s) => [s.id, s]));
    const favSet = new Set(
      req.authUser
        ? db.product_favorites.filter((f) => f.user_id === req.authUser!.id).map((f) => f.product_id)
        : []
    );

    const items = (db.featured_products || [])
      .filter((fp) => {
        if (!demoEnabled && fp.is_demo) return false;
        const product = productMap.get(fp.product_id);
        const store = storeMap.get(fp.store_id);
        if (!store || !isStoreSubscriptionActive(store, db.subscriptions, nowMs)) return false;
        return isFeaturedProductEligible(fp, product, store, country, nowMs);
      })
      .sort((a, b) => a.priority - b.priority)
      .map((fp) => {
        const product = productMap.get(fp.product_id)!;
        const store = storeMap.get(fp.store_id)!;
        const category = db.categories.find((c) => c.id === product.category_id) || null;
        return {
          ...fp,
          product: {
            ...attachProductRating(db, product),
            currency_code: product.currency_code || store.currency_code || 'MAD',
            final_price_mad: calculateDiscountedPrice(product.price_mad, product.discount_percent),
            category,
            store,
            is_favorited: favSet.has(product.id),
          },
          store,
          category,
        };
      });

    res.json({ featuredProducts: items });
  });

  // ---------------- PUBLIC OFFICIAL STORE DETAILS ----------------
  router.get('/official-store', (req: AuthedRequest, res) => {
    const db = getDb();
    ensureOfficialStoreSeeded(db);
    const country = typeof req.query.country === 'string' ? req.query.country.trim().toUpperCase() : 'ALL';
    const official = db.stores.find((s) => s.is_official || s.id === 'store-bazarooo-official');
    if (!official) {
      res.status(404).json({ error: 'Official store not available' });
      return;
    }
    const products = db.products
      .filter((p) => p.store_id === official.id && isProductPubliclyVisible(p, official, country))
      .map((p) => ({
        ...attachProductRating(db, p),
        currency_code: p.currency_code || official.currency_code || 'MAD',
        final_price_mad: calculateDiscountedPrice(p.price_mad, p.discount_percent),
        store: official,
        category: db.categories.find((c) => c.id === p.category_id) || null,
      }));
    res.json({
      store: official,
      settings: db.official_store_settings,
      products,
    });
  });

  // ---------------- PUBLIC AFFILIATE CLICK TRACKING (PLATFORM REFERRAL ONLY, NO PII EXPOSED) ----------------
  router.get('/affiliate/track-click', (req, res) => {
    const db = getDb();
    const rawRef =
      (typeof req.query.ref === 'string' && req.query.ref) ||
      (typeof req.query.aff === 'string' && req.query.aff) ||
      '';
    const landingPath = typeof req.query.path === 'string' ? req.query.path.slice(0, 120) : '/';
    const match = resolveAffiliateByReferralCode(
      db.profiles,
      db.creators,
      rawRef,
      db.affiliate_profiles
    );
    if (!match) {
      res.json({ tracked: false });
      return;
    }

    const ap = db.affiliate_profiles.find((a) => a.user_id === match.affiliateId);
    if (ap && ap.approval_status !== 'approved') {
      res.json({ tracked: false });
      return;
    }

    const ipHash = sha256Hex(String(req.ip || 'unknown')).slice(0, 16);
    const source =
      typeof req.query.source === 'string' && req.query.source.trim()
        ? req.query.source.trim().slice(0, 60)
        : typeof req.headers.referer === 'string' && req.headers.referer
          ? req.headers.referer.slice(0, 120)
          : 'direct';

    db.affiliate_referral_clicks.unshift({
      id: crypto.randomUUID(),
      affiliate_id: match.affiliateId,
      referral_code: match.referralCode,
      affiliate_link_id: null,
      product_id: null,
      campaign_code: null,
      source,
      ip_hash: ipHash,
      user_agent: String(req.headers['user-agent'] || '').slice(0, 160),
      landing_path: landingPath,
      created_at: new Date().toISOString(),
    });
    if (db.affiliate_referral_clicks.length > 5000) {
      db.affiliate_referral_clicks.length = 5000;
    }
    if (ap) {
      ap.clicks_count = (ap.clicks_count || 0) + 1;
      ap.updated_at = new Date().toISOString();
    }
    saveDb(db);
    res.json({
      tracked: true,
      referral_code: match.referralCode,
    });
  });

  // ---------------- EMPLOYEE INVITATION ACCEPTANCE ----------------
  router.get('/invites/:token', (req, res) => {
    const db = getDb();
    const rawToken = String(req.params.token || '').trim();
    if (!rawToken) {
      res.status(400).json({ error: 'Invitation token required' });
      return;
    }
    const tokenHash = sha256Hex(rawToken);
    const invite = (db.employee_invitations || []).find((i) => i.token_hash === tokenHash);
    if (!invite) {
      res.status(404).json({ error: 'Invitation not found or invalid' });
      return;
    }
    if (invite.revoked_at) {
      res.status(410).json({ error: 'Invitation has been revoked' });
      return;
    }
    if (invite.accepted_at) {
      res.status(409).json({ error: 'Invitation has already been accepted' });
      return;
    }
    if (Date.parse(invite.expires_at) <= Date.now()) {
      res.status(410).json({ error: 'Invitation has expired' });
      return;
    }
    const employee = db.employees.find((e) => e.id === invite.employee_id);
    if (!employee || employee.status === 'suspended') {
      res.status(403).json({ error: 'Employee account is suspended or missing' });
      return;
    }
    res.json({
      invitation: {
        id: invite.id,
        email: invite.email,
        full_name: employee.full_name,
        department: employee.department,
        job_title: employee.job_title,
        preset_role: invite.preset_role,
        permissions: invite.permissions,
        expires_at: invite.expires_at,
      },
    });
  });

  router.post('/invites/:token/accept', (req, res) => {
    const db = getDb();
    const rawToken = String(req.params.token || '').trim();
    const { password, full_name, phone } = req.body || {};
    if (!password || typeof password !== 'string' || password.length < 8) {
      res.status(400).json({ error: 'Password of at least 8 characters is required' });
      return;
    }
    const tokenHash = sha256Hex(rawToken);
    const invite = (db.employee_invitations || []).find((i) => i.token_hash === tokenHash);
    if (!invite || invite.revoked_at || invite.accepted_at || Date.parse(invite.expires_at) <= Date.now()) {
      res.status(400).json({ error: 'Invitation is invalid, accepted, revoked, or expired' });
      return;
    }
    const employee = db.employees.find((e) => e.id === invite.employee_id);
    if (!employee || employee.status === 'suspended') {
      res.status(403).json({ error: 'Employee account is suspended or missing' });
      return;
    }

    const email = invite.email.trim().toLowerCase();
    const ts = new Date().toISOString();
    let user = db.profiles.find((p) => p.email.toLowerCase() === email);
    if (user && isSuperAdminRole(user.role)) {
      res.status(409).json({ error: 'Cannot overwrite a Super Admin profile with an employee invite' });
      return;
    }

    if (!user) {
      user = {
        id: crypto.randomUUID(),
        email,
        full_name: typeof full_name === 'string' && full_name.trim() ? full_name.trim() : employee.full_name,
        phone: typeof phone === 'string' ? phone.trim() : employee.phone,
        role: 'EMPLOYEE',
        avatar_url: employee.avatar_url,
        country_code: db.platform_settings.default_country_code || 'MA',
        city: '',
        preferred_lang: db.platform_settings.default_language || 'ar',
        is_suspended: false,
        is_demo: false,
        created_at: ts,
        updated_at: ts,
      };
      db.profiles.push(user);
    } else {
      user.role = 'EMPLOYEE';
      user.is_suspended = false;
      if (typeof full_name === 'string' && full_name.trim()) user.full_name = full_name.trim();
      if (typeof phone === 'string' && phone.trim()) user.phone = phone.trim();
      user.updated_at = ts;
    }

    const credIdx = db.credentials.findIndex((c) => c.user_id === user!.id);
    const pwdHash = hashPassword(password);
    if (credIdx >= 0) {
      db.credentials[credIdx].password_hash = pwdHash;
    } else {
      db.credentials.push({ user_id: user.id, password_hash: pwdHash });
    }

    employee.user_id = user.id;
    employee.full_name = user.full_name;
    employee.phone = user.phone;
    employee.status = 'active';
    employee.last_active_at = ts;
    employee.updated_at = ts;
    invite.accepted_at = ts;

    db.employee_activity_logs.unshift({
      id: crypto.randomUUID(),
      employee_id: employee.id,
      user_id: user.id,
      employee_email: user.email,
      action: 'ACCEPT_EMPLOYEE_INVITE',
      target_type: 'employee',
      target_id: employee.id,
      details: { preset_role: employee.preset_role },
      created_at: ts,
    });

    saveDb(db);
    const token = signSessionToken(user.id, user.role);
    setSessionCookie(res, token, req);
    res.json({ user, employeeProfile: employee, token });
  });

  // ---------------- AFFILIATE PRIVATE PAYOUT SETTINGS ----------------
  router.put('/affiliate/payout-settings', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const uid = req.authUser!.id;
    const { payout_method, payout_details, phone, country_code } = req.body || {};
    const ap = db.affiliate_profiles.find((a) => a.user_id === uid);
    if (!ap) {
      res.status(404).json({ error: 'Join the affiliate program first before configuring payout settings' });
      return;
    }
    if (ap.approval_status === 'suspended' || ap.approval_status === 'rejected') {
      res.status(403).json({ error: 'Affiliate account is suspended or rejected' });
      return;
    }
    const ts = new Date().toISOString();
    if (typeof payout_method === 'string' && payout_method.trim()) ap.payout_method = payout_method.trim();
    if (typeof payout_details === 'string') ap.payout_details = payout_details.trim();
    if (typeof phone === 'string') ap.phone = phone.trim();
    if (typeof country_code === 'string' && country_code.trim()) ap.country_code = country_code.trim().toUpperCase();
    ap.updated_at = ts;
    saveDb(db);
    res.json({ affiliateProfile: ap });
  });

  // ---------------- EMPLOYEE DASHBOARD (SCOPED TO OFFICIAL BAZAROOO STORE) ----------------
  router.get('/employee/dashboard', requireRole('EMPLOYEE', 'SUPER_ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    ensureOfficialStoreSeeded(db);
    const officialStore = db.stores.find((s) => s.id === OFFICIAL_STORE_ID || s.is_official) || null;
    const isSA = isSuperAdminRole(req.authUser!.role);
    const emp = req.employeeProfile || db.employees.find((e) => e.user_id === req.authUser!.id) || null;
    const perms = new Set(emp?.permissions || []);
    const can = (p: string) => isSA || perms.has(p as any);

    const data: Record<string, unknown> = {
      employee: emp,
      user: req.authUser,
      officialStore,
      permissions: isSA ? ['ALL'] : emp?.permissions || [],
      recentActivity: emp
        ? db.employee_activity_logs.filter((l) => l.employee_id === emp.id).slice(0, 40)
        : [],
    };

    if (officialStore && (can('view_stores') || can('manage_official_store'))) {
      data.stores = [
        {
          ...officialStore,
          products_count: db.products.filter((p) => p.store_id === officialStore.id && !p.is_archived).length,
        },
      ];
    }
    if (officialStore && (can('view_products') || can('manage_products') || can('manage_official_store'))) {
      data.products = db.products
        .filter((p) => p.store_id === officialStore.id)
        .map((p) => ({
          ...p,
          store: officialStore,
        }));
    }
    if (officialStore && (can('view_orders') || can('update_orders') || can('manage_official_store'))) {
      data.orders = db.orders
        .filter((o) => o.store_id === officialStore.id || o.is_official_store_order)
        .map((o) => ({
          ...o,
          store: officialStore,
        }));
    }
    if (can('view_reports')) {
      data.reports = db.reports;
    }

    res.json(data);
  });

  // ---------------- SELLER EXTENDED ENDPOINTS (CUSTOMERS, DISCOUNTS, DELIVERY, PAYMENTS) ----------------
  router.get('/seller/customers', requireRole('SELLER', 'SUPER_ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const store = db.stores.find((s) => s.owner_id === req.authUser!.id);
    if (!store) {
      res.json({ customers: [] });
      return;
    }
    const storeOrders = db.orders.filter((o) => o.store_id === store.id);
    const map = new Map<
      string,
      {
        key: string;
        customer_id: string | null;
        customer_name: string;
        customer_phone: string;
        country: string;
        city: string;
        orders_count: number;
        total_spent: number;
        currency_code: string;
        last_order_at: string;
      }
    >();

    for (const o of storeOrders) {
      const key = o.customer_id || `${o.customer_phone}:${o.customer_name}`;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          key,
          customer_id: o.customer_id,
          customer_name: o.customer_name,
          customer_phone: o.customer_phone,
          country: o.shipping_country,
          city: o.shipping_city,
          orders_count: 1,
          total_spent: o.status === 'cancelled' ? 0 : roundMoney(o.total_mad),
          currency_code: o.currency_code || store.currency_code || 'MAD',
          last_order_at: o.created_at,
        });
      } else {
        existing.orders_count += 1;
        if (o.status !== 'cancelled') {
          existing.total_spent = roundMoney(existing.total_spent + o.total_mad);
        }
        if (o.created_at > existing.last_order_at) existing.last_order_at = o.created_at;
      }
    }

    const customers = Array.from(map.values()).sort((a, b) => b.last_order_at.localeCompare(a.last_order_at));
    res.json({ customers });
  });

  router.get('/seller/discounts', requireRole('SELLER', 'SUPER_ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const store = db.stores.find((s) => s.owner_id === req.authUser!.id);
    if (!store) {
      res.json({ discounts: [] });
      return;
    }
    const discounts = (db.seller_discounts || [])
      .filter((d) => d.store_id === store.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    res.json({ discounts });
  });

  router.post('/seller/discounts', requireRole('SELLER', 'SUPER_ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const store = db.stores.find((s) => s.owner_id === req.authUser!.id);
    if (!store) {
      res.status(400).json({ error: 'Create your store first' });
      return;
    }
    const { code, discount_type, discount_value, min_order_amount, max_uses, expires_at } = req.body || {};
    const cleanCode = normalizeReferralCode(code);
    if (!cleanCode || cleanCode.length < 3) {
      res.status(400).json({ error: 'Valid coupon code (min 3 characters) is required' });
      return;
    }
    if ((db.seller_discounts || []).some((d) => d.store_id === store.id && d.code === cleanCode)) {
      res.status(409).json({ error: 'Discount code already exists for your store' });
      return;
    }
    const val = roundMoney(Number(discount_value));
    const type = discount_type === 'fixed' ? 'fixed' : 'percentage';
    if (!Number.isFinite(val) || val <= 0 || (type === 'percentage' && val > 90)) {
      res.status(400).json({ error: 'Invalid discount value' });
      return;
    }
    const ts = new Date().toISOString();
    const discount: SellerDiscount = {
      id: crypto.randomUUID(),
      store_id: store.id,
      seller_id: req.authUser!.id,
      code: cleanCode,
      discount_type: type,
      discount_value: val,
      min_order_amount: Math.max(0, roundMoney(Number(min_order_amount) || 0)),
      max_uses: max_uses ? Math.max(1, Math.floor(Number(max_uses))) : null,
      uses_count: 0,
      expires_at: typeof expires_at === 'string' && expires_at.trim() ? expires_at.trim() : null,
      is_active: true,
      created_at: ts,
      updated_at: ts,
    };
    db.seller_discounts.unshift(discount);
    saveDb(db);
    res.status(201).json({ discount });
  });

  router.patch('/seller/discounts/:id', requireRole('SELLER', 'SUPER_ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const discount = (db.seller_discounts || []).find((d) => d.id === req.params.id);
    if (!discount) {
      res.status(404).json({ error: 'Discount not found' });
      return;
    }
    if (!isSuperAdminRole(req.authUser!.role) && discount.seller_id !== req.authUser!.id) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    if (req.body?.is_active !== undefined) discount.is_active = Boolean(req.body.is_active);
    if (req.body?.discount_value !== undefined && Number(req.body.discount_value) > 0) {
      discount.discount_value = roundMoney(Number(req.body.discount_value));
    }
    discount.updated_at = new Date().toISOString();
    saveDb(db);
    res.json({ discount });
  });

  router.delete('/seller/discounts/:id', requireRole('SELLER', 'SUPER_ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const idx = (db.seller_discounts || []).findIndex((d) => d.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Discount not found' });
      return;
    }
    const discount = db.seller_discounts[idx];
    if (!isSuperAdminRole(req.authUser!.role) && discount.seller_id !== req.authUser!.id) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    db.seller_discounts.splice(idx, 1);
    saveDb(db);
    res.json({ ok: true });
  });

  router.put('/seller/delivery-settings', requireRole('SELLER', 'SUPER_ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const store = db.stores.find((s) => s.owner_id === req.authUser!.id);
    if (!store) {
      res.status(400).json({ error: 'Create your store first' });
      return;
    }
    const { free_shipping_threshold, flat_fee, estimated_days, cod_enabled, zones, notes } = req.body || {};
    store.delivery_settings = {
      free_shipping_threshold: Math.max(0, roundMoney(Number(free_shipping_threshold) || 0)),
      flat_fee: Math.max(0, roundMoney(Number(flat_fee) || 0)),
      estimated_days: typeof estimated_days === 'string' && estimated_days.trim() ? estimated_days.trim() : '2-5',
      cod_enabled: cod_enabled !== undefined ? Boolean(cod_enabled) : true,
      zones: Array.isArray(zones)
        ? zones
            .filter((z) => z && typeof z.zone === 'string' && z.zone.trim())
            .map((z) => ({
              zone: String(z.zone).trim(),
              fee: Math.max(0, roundMoney(Number(z.fee) || 0)),
              days: String(z.days || '2-5').trim(),
            }))
        : store.delivery_settings?.zones || [],
      notes: typeof notes === 'string' ? notes.trim().slice(0, 400) : '',
    };
    store.updated_at = new Date().toISOString();
    saveDb(db);
    res.json({ store, delivery_settings: store.delivery_settings });
  });

  router.put('/seller/payment-settings', requireRole('SELLER', 'SUPER_ADMIN'), (req: AuthedRequest, res) => {
    const db = getDb();
    const store = db.stores.find((s) => s.owner_id === req.authUser!.id);
    if (!store) {
      res.status(400).json({ error: 'Create your store first' });
      return;
    }
    const { accept_cod, accept_bank_transfer, accept_paypal, payout_bank_details, payout_paypal_email } = req.body || {};
    store.payment_settings = {
      accept_cod: accept_cod !== undefined ? Boolean(accept_cod) : true,
      accept_bank_transfer: accept_bank_transfer !== undefined ? Boolean(accept_bank_transfer) : true,
      accept_paypal: accept_paypal !== undefined ? Boolean(accept_paypal) : false,
      payout_bank_details: typeof payout_bank_details === 'string' ? payout_bank_details.trim().slice(0, 240) : '',
      payout_paypal_email: typeof payout_paypal_email === 'string' ? payout_paypal_email.trim().slice(0, 120) : '',
    };
    store.updated_at = new Date().toISOString();
    saveDb(db);
    res.json({ store, payment_settings: store.payment_settings });
  });

  // ---------------- ADMIN: EMPLOYEES, ROLES & INVITATIONS (SUPER_ADMIN ONLY) ----------------
  router.get('/admin/employees', requireSuperAdmin, (_req, res) => {
    const db = getDb();
    ensureOfficialStoreSeeded(db);
    const officialStore = db.stores.find((s) => s.id === OFFICIAL_STORE_ID || s.is_official) || null;
    const employees = (db.employees || []).map((e) => {
      const empTasks = (db.employee_tasks || []).filter((t) => t.employee_id === e.id);
      const empLogs = (db.employee_activity_logs || []).filter((l) => l.employee_id === e.id);
      return {
        ...e,
        store_id: e.store_id || OFFICIAL_STORE_ID,
        invitations: (db.employee_invitations || [])
          .filter((inv) => inv.employee_id === e.id)
          .sort((a, b) => b.created_at.localeCompare(a.created_at)),
        tasksCount: empTasks.length,
        openTasksCount: empTasks.filter((t) => t.status === 'pending' || t.status === 'in_progress').length,
        recentActionsCount: empLogs.length,
        lastAction: empLogs[0] || null,
      };
    });
    const pendingContentCount =
      db.product_videos.filter(
        (v) => v.store_id === OFFICIAL_STORE_ID && v.approval_status === 'pending_approval'
      ).length +
      (db.stories || []).filter(
        (s) => s.store_id === OFFICIAL_STORE_ID && s.approval_status === 'pending_approval'
      ).length;
    res.json({
      employees,
      roles: db.employee_roles || [],
      activityLogs: (db.employee_activity_logs || []).slice(0, 200),
      officialStore,
      summary: {
        total: employees.length,
        active: employees.filter((e) => e.status === 'active').length,
        invited: employees.filter((e) => e.status === 'invited').length,
        suspended: employees.filter((e) => e.status === 'suspended').length,
        openTasks: (db.employee_tasks || []).filter(
          (t) => t.status === 'pending' || t.status === 'in_progress'
        ).length,
        pendingApprovals: pendingContentCount,
        escalatedInquiries: (db.store_inquiries || []).filter((iq) => iq.status === 'escalated').length,
      },
    });
  });

  router.post('/admin/employee-roles', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const { code, name_ar, name_fr, name_en, description_ar, description_en, permissions } = req.body || {};
    const slugCheck = validateStoreSlug(String(code || name_en || name_ar || ''));
    const cleanCode = slugCheck.normalized.replace(/-/g, '_');
    if (!cleanCode || !name_en) {
      res.status(400).json({ error: 'Role code and name are required' });
      return;
    }
    if (db.employee_roles.some((r) => r.code === cleanCode)) {
      res.status(409).json({ error: 'Employee role code already exists' });
      return;
    }
    const ts = new Date().toISOString();
    const roleDef: EmployeeRoleDefinition = {
      id: `role-${cleanCode}`,
      code: cleanCode,
      name_ar: String(name_ar || name_en).trim(),
      name_fr: String(name_fr || name_en).trim(),
      name_en: String(name_en).trim(),
      description_ar: String(description_ar || '').trim(),
      description_en: String(description_en || '').trim(),
      permissions: sanitizeEmployeePermissions(permissions),
      is_system: false,
      created_at: ts,
      updated_at: ts,
    };
    db.employee_roles.push(roleDef);
    recordActorAudit(db, req, 'CREATE_EMPLOYEE_ROLE', 'employee_role', roleDef.id, { code: roleDef.code });
    saveDb(db);
    res.status(201).json({ role: roleDef });
  });

  router.post('/admin/employees', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const {
      full_name,
      email,
      phone,
      avatar_url,
      department,
      job_title,
      preset_role,
      permissions,
      assigned_tasks,
      requires_content_approval,
      notes,
      activation_mode,
    } = req.body || {};

    if (!full_name || typeof full_name !== 'string' || full_name.trim().length < 2) {
      res.status(400).json({ error: 'Employee full name is required' });
      return;
    }
    if (!email || typeof email !== 'string' || !email.includes('@')) {
      res.status(400).json({ error: 'Valid employee email is required' });
      return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (db.employees.some((e) => e.email.toLowerCase() === normalizedEmail)) {
      res.status(409).json({ error: 'An employee with this email already exists' });
      return;
    }
    const existingProfile = db.profiles.find((p) => p.email.toLowerCase() === normalizedEmail);
    if (existingProfile && isSuperAdminRole(existingProfile.role)) {
      res.status(409).json({ error: 'Cannot create an employee record for a Super Admin account' });
      return;
    }

    const validPresets: EmployeeRolePreset[] = [
      'store_manager',
      'content_manager',
      'product_manager',
      'order_manager',
      'affiliate_manager',
      'finance_manager',
      'customer_support',
      'custom',
    ];
    const preset: EmployeeRolePreset = validPresets.includes(preset_role) ? preset_role : 'custom';
    const sanitizedPerms = sanitizeEmployeePermissions(permissions);
    const effectivePerms =
      sanitizedPerms.length > 0
        ? sanitizedPerms
        : EMPLOYEE_ROLE_PRESET_PERMISSIONS[preset]?.permissions || [];

    const ts = new Date().toISOString();
    const shouldActivateDirect = activation_mode === 'direct_existing' && Boolean(existingProfile);

    const employee: EmployeeProfile = {
      id: crypto.randomUUID(),
      user_id: shouldActivateDirect ? existingProfile!.id : null,
      store_id: OFFICIAL_STORE_ID,
      full_name: full_name.trim(),
      email: normalizedEmail,
      phone: typeof phone === 'string' ? phone.trim() : existingProfile?.phone || '',
      avatar_url: sanitizeSafeUrl(avatar_url) || existingProfile?.avatar_url || null,
      department: typeof department === 'string' ? department.trim() : 'BAZAROOO Official',
      job_title: typeof job_title === 'string' ? job_title.trim() : '',
      preset_role: preset,
      permissions: effectivePerms,
      assigned_tasks: Array.isArray(assigned_tasks)
        ? assigned_tasks.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        : [],
      requires_content_approval: Boolean(requires_content_approval),
      notes: typeof notes === 'string' ? notes.trim().slice(0, 600) : '',
      status: shouldActivateDirect ? 'active' : 'invited',
      created_by: req.authUser!.id,
      last_active_at: shouldActivateDirect ? ts : null,
      created_at: ts,
      updated_at: ts,
    };

    db.employees.unshift(employee);

    if (employee.assigned_tasks.length > 0) {
      if (!Array.isArray(db.employee_tasks)) db.employee_tasks = [];
      for (const taskTitle of employee.assigned_tasks) {
        db.employee_tasks.unshift({
          id: crypto.randomUUID(),
          employee_id: employee.id,
          store_id: OFFICIAL_STORE_ID,
          title: taskTitle.slice(0, 140),
          description: '',
          priority: 'medium',
          status: 'pending',
          due_date: null,
          assigned_by: req.authUser!.id,
          created_at: ts,
          updated_at: ts,
        });
      }
    }

    if (shouldActivateDirect && existingProfile) {
      existingProfile.role = 'EMPLOYEE';
      const nextRoles = Array.isArray(existingProfile.roles) ? [...existingProfile.roles] : [];
      if (!nextRoles.includes('EMPLOYEE')) nextRoles.push('EMPLOYEE');
      existingProfile.roles = nextRoles;
      existingProfile.is_suspended = false;
      existingProfile.updated_at = ts;

      addNotification(db, {
        userId: existingProfile.id,
        title_ar: 'تمت إضافتك إلى فريق متجر BAZAROOO الرسمي',
        title_fr: 'Vous avez rejoint l’équipe BAZAROOO Official',
        title_en: 'Added to BAZAROOO Official Store Team',
        body_ar: `تم تفعيل صلاحياتك كـ ${EMPLOYEE_ROLE_PRESET_PERMISSIONS[preset]?.name_ar || preset}.`,
        body_fr: `Votre accès employé (${EMPLOYEE_ROLE_PRESET_PERMISSIONS[preset]?.name_fr || preset}) est actif.`,
        body_en: `Your Official Store team access (${EMPLOYEE_ROLE_PRESET_PERMISSIONS[preset]?.name_en || preset}) is now active.`,
        type: 'employee_welcome',
        is_demo: false,
      });

      recordActorAudit(db, req, 'ADD_EXISTING_EMPLOYEE', 'employee', employee.id, {
        email: employee.email,
        preset_role: preset,
        permissions: effectivePerms,
      });
      saveDb(db);
      res.status(201).json({ employee, invitation: null });
      return;
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const invite: EmployeeInvitation = {
      id: crypto.randomUUID(),
      employee_id: employee.id,
      email: normalizedEmail,
      token_hash: sha256Hex(rawToken),
      preset_role: preset,
      permissions: effectivePerms,
      expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      accepted_at: null,
      revoked_at: null,
      created_by: req.authUser!.id,
      created_at: ts,
    };

    db.employee_invitations.unshift(invite);
    recordActorAudit(db, req, 'CREATE_EMPLOYEE_INVITE', 'employee', employee.id, {
      email: employee.email,
      preset_role: preset,
      permissions: effectivePerms,
    });
    saveDb(db);

    res.status(201).json({
      employee,
      invitation: {
        id: invite.id,
        expires_at: invite.expires_at,
        invite_token: rawToken,
        invite_path: `/invite/${rawToken}`,
      },
    });
  });

  router.post('/admin/employees/:id/invite', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const employee = db.employees.find((e) => e.id === req.params.id);
    if (!employee) {
      res.status(404).json({ error: 'Employee not found' });
      return;
    }
    const guard = canActorModifyEmployee({
      actor: req.authUser,
      targetEmployee: employee,
    });
    if (!guard.allowed) {
      res.status(403).json({ error: guard.reason });
      return;
    }

    const ts = new Date().toISOString();
    for (const inv of db.employee_invitations) {
      if (inv.employee_id === employee.id && !inv.accepted_at && !inv.revoked_at) {
        inv.revoked_at = ts;
      }
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const invite: EmployeeInvitation = {
      id: crypto.randomUUID(),
      employee_id: employee.id,
      email: employee.email,
      token_hash: sha256Hex(rawToken),
      preset_role: employee.preset_role,
      permissions: [...employee.permissions],
      expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      accepted_at: null,
      revoked_at: null,
      created_by: req.authUser!.id,
      created_at: ts,
    };
    db.employee_invitations.unshift(invite);
    recordActorAudit(db, req, 'REGENERATE_EMPLOYEE_INVITE', 'employee', employee.id, { email: employee.email });
    saveDb(db);
    res.json({
      invitation: {
        id: invite.id,
        expires_at: invite.expires_at,
        invite_token: rawToken,
        invite_path: `/invite/${rawToken}`,
      },
    });
  });

  router.patch('/admin/employees/:id', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const employee = db.employees.find((e) => e.id === req.params.id);
    if (!employee) {
      res.status(404).json({ error: 'Employee not found' });
      return;
    }
    const guard = canActorModifyEmployee({
      actor: req.authUser,
      targetEmployee: employee,
      requestedRolePromotion: req.body?.role,
    });
    if (!guard.allowed) {
      res.status(403).json({ error: guard.reason });
      return;
    }

    const {
      full_name,
      phone,
      avatar_url,
      department,
      job_title,
      preset_role,
      permissions,
      assigned_tasks,
      requires_content_approval,
      notes,
      status,
    } = req.body || {};
    if (typeof full_name === 'string' && full_name.trim()) employee.full_name = full_name.trim();
    if (typeof phone === 'string') employee.phone = phone.trim();
    if (avatar_url !== undefined) employee.avatar_url = sanitizeSafeUrl(avatar_url);
    if (typeof department === 'string') employee.department = department.trim();
    if (typeof job_title === 'string') employee.job_title = job_title.trim();
    if (typeof notes === 'string') employee.notes = notes.trim().slice(0, 600);
    if (requires_content_approval !== undefined) {
      employee.requires_content_approval = Boolean(requires_content_approval);
    }
    if (typeof preset_role === 'string' && preset_role in EMPLOYEE_ROLE_PRESET_PERMISSIONS) {
      employee.preset_role = preset_role as EmployeeRolePreset;
    }
    if (Array.isArray(permissions)) {
      employee.permissions = sanitizeEmployeePermissions(permissions);
    }
    if (Array.isArray(assigned_tasks)) {
      employee.assigned_tasks = assigned_tasks.filter((t): t is string => typeof t === 'string' && t.trim().length > 0);
    }
    if (status === 'active' || status === 'suspended' || status === 'invited') {
      employee.status = status;
      if (employee.user_id) {
        const prof = db.profiles.find((p) => p.id === employee.user_id);
        if (prof && normalizeRole(prof.role) === 'EMPLOYEE') {
          prof.is_suspended = status === 'suspended';
          prof.updated_at = new Date().toISOString();
        }
      }
    }
    employee.store_id = OFFICIAL_STORE_ID;
    employee.updated_at = new Date().toISOString();
    recordActorAudit(db, req, 'UPDATE_EMPLOYEE', 'employee', employee.id, {
      status: employee.status,
      preset_role: employee.preset_role,
      permissions: employee.permissions,
      requires_content_approval: employee.requires_content_approval,
    });
    saveDb(db);
    res.json({ employee });
  });

  router.delete('/admin/employees/:id', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const idx = db.employees.findIndex((e) => e.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Employee not found' });
      return;
    }
    const employee = db.employees[idx];
    const guard = canActorModifyEmployee({ actor: req.authUser, targetEmployee: employee });
    if (!guard.allowed) {
      res.status(403).json({ error: guard.reason });
      return;
    }
    const ts = new Date().toISOString();
    db.employees.splice(idx, 1);
    for (const inv of db.employee_invitations || []) {
      if (inv.employee_id === employee.id && !inv.accepted_at && !inv.revoked_at) {
        inv.revoked_at = ts;
      }
    }
    // Revoke team role access cleanly while NEVER deleting any Official Store products, Reels, Stories, orders, or activity logs
    if (employee.user_id) {
      const prof = db.profiles.find((p) => p.id === employee.user_id);
      if (prof && hasRole(prof, 'EMPLOYEE') && !isSuperAdminRole(prof.role)) {
        const remainingRoles = (prof.roles || []).filter((r) => normalizeRole(r) !== 'EMPLOYEE');
        prof.roles = remainingRoles.length > 0 ? remainingRoles : ['CUSTOMER'];
        if (normalizeRole(prof.role) === 'EMPLOYEE') {
          prof.role = remainingRoles.includes('MERCHANT') ? 'MERCHANT' : 'CUSTOMER';
        }
        prof.is_suspended = false;
        prof.updated_at = ts;
      }
    }
    recordActorAudit(db, req, 'REMOVE_EMPLOYEE_FROM_TEAM', 'employee', employee.id, {
      email: employee.email,
      content_preserved: true,
    });
    saveDb(db);
    res.json({ ok: true, contentPreserved: true });
  });

  // ---------------- ADMIN: FEATURED PRODUCTS (المنتجات المختارة) ----------------
  router.get('/admin/featured-products', requirePermission('manage_featured', 'view_products'), (_req, res) => {
    const db = getDb();
    const items = (db.featured_products || [])
      .map((fp) => {
        const product = db.products.find((p) => p.id === fp.product_id) || null;
        const store = db.stores.find((s) => s.id === fp.store_id) || null;
        return { ...fp, product, store };
      })
      .sort((a, b) => a.priority - b.priority);
    res.json({ featuredProducts: items });
  });

  router.post('/admin/featured-products', requirePermission('manage_featured'), (req: AuthedRequest, res) => {
    const db = getDb();
    const {
      product_id,
      promo_image_url,
      promo_title_ar,
      promo_title_fr,
      promo_title_en,
      promo_desc_ar,
      promo_desc_fr,
      promo_desc_en,
      priority,
      target_countries,
      starts_at,
      ends_at,
      is_active,
    } = req.body || {};

    const product = db.products.find((p) => p.id === product_id);
    if (!product) {
      res.status(404).json({ error: 'Original product not found' });
      return;
    }
    const store = db.stores.find((s) => s.id === product.store_id);
    if (!store || !store.is_active || resolveProductStatus(product) !== 'ACTIVE') {
      res.status(400).json({ error: 'Only active in-stock products from active stores can be featured' });
      return;
    }
    if (db.featured_products.some((fp) => fp.product_id === product.id)) {
      res.status(409).json({ error: 'This product is already in Featured Products' });
      return;
    }

    const ts = new Date().toISOString();
    const fp: FeaturedProduct = {
      id: crypto.randomUUID(),
      product_id: product.id,
      store_id: store.id,
      seller_id: store.owner_id,
      promo_image_url: sanitizeSafeUrl(promo_image_url),
      promo_title_ar: String(promo_title_ar || '').trim(),
      promo_title_fr: String(promo_title_fr || '').trim(),
      promo_title_en: String(promo_title_en || '').trim(),
      promo_desc_ar: String(promo_desc_ar || '').trim(),
      promo_desc_fr: String(promo_desc_fr || '').trim(),
      promo_desc_en: String(promo_desc_en || '').trim(),
      priority: Number.isFinite(Number(priority)) ? Math.max(1, Math.floor(Number(priority))) : db.featured_products.length + 1,
      target_countries: Array.isArray(target_countries) && target_countries.length > 0
        ? target_countries.map((c: unknown) => String(c || '').trim().toUpperCase()).filter(Boolean)
        : ['ALL'],
      starts_at: typeof starts_at === 'string' && starts_at.trim() ? starts_at.trim() : null,
      ends_at: typeof ends_at === 'string' && ends_at.trim() ? ends_at.trim() : null,
      is_active: is_active !== undefined ? Boolean(is_active) : true,
      is_demo: false,
      created_at: ts,
      updated_at: ts,
    };
    db.featured_products.push(fp);
    recordActorAudit(db, req, 'CREATE_FEATURED_PRODUCT', 'featured_product', fp.id, { product_id: product.id });
    saveDb(db);
    res.status(201).json({ featuredProduct: fp });
  });

  router.patch('/admin/featured-products/:id', requirePermission('manage_featured'), (req: AuthedRequest, res) => {
    const db = getDb();
    const fp = db.featured_products.find((f) => f.id === req.params.id);
    if (!fp) {
      res.status(404).json({ error: 'Featured item not found' });
      return;
    }
    const strFields = [
      'promo_title_ar',
      'promo_title_fr',
      'promo_title_en',
      'promo_desc_ar',
      'promo_desc_fr',
      'promo_desc_en',
    ] as const;
    for (const f of strFields) {
      if (typeof req.body?.[f] === 'string') fp[f] = req.body[f].trim();
    }
    if (req.body?.promo_image_url !== undefined) fp.promo_image_url = sanitizeSafeUrl(req.body.promo_image_url);
    if (req.body?.priority !== undefined && Number.isFinite(Number(req.body.priority))) {
      fp.priority = Math.max(1, Math.floor(Number(req.body.priority)));
    }
    if (Array.isArray(req.body?.target_countries)) {
      fp.target_countries = req.body.target_countries.map((c: unknown) => String(c || '').trim().toUpperCase()).filter(Boolean);
    }
    if (req.body?.starts_at !== undefined) fp.starts_at = req.body.starts_at || null;
    if (req.body?.ends_at !== undefined) fp.ends_at = req.body.ends_at || null;
    if (req.body?.is_active !== undefined) fp.is_active = Boolean(req.body.is_active);
    fp.updated_at = new Date().toISOString();
    recordActorAudit(db, req, 'UPDATE_FEATURED_PRODUCT', 'featured_product', fp.id);
    saveDb(db);
    res.json({ featuredProduct: fp });
  });

  router.delete('/admin/featured-products/:id', requirePermission('manage_featured'), (req: AuthedRequest, res) => {
    const db = getDb();
    const idx = db.featured_products.findIndex((f) => f.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Featured item not found' });
      return;
    }
    const [removed] = db.featured_products.splice(idx, 1);
    recordActorAudit(db, req, 'DELETE_FEATURED_PRODUCT', 'featured_product', removed.id);
    saveDb(db);
    res.json({ ok: true });
  });

  // ---------------- ADMIN: BAZAROOO OFFICIAL STORE ----------------
  router.get('/admin/official-store', requirePermission('manage_official_store'), (_req, res) => {
    const db = getDb();
    ensureOfficialStoreSeeded(db);
    const store = db.stores.find((s) => s.is_official || s.id === 'store-bazarooo-official')!;
    const products = db.products
      .filter((p) => p.store_id === store.id)
      .map((p) => attachProductRating(db, p));
    const orders = db.orders
      .filter((o) => o.store_id === store.id || o.is_official_store_order)
      .map((o) => ({
        ...o,
        items: o.items.map((it) => ({
          ...it,
          product: db.products.find((p) => p.id === it.product_id) || null,
        })),
      }));
    const salesByCurrency: Record<string, number> = {};
    for (const o of orders) {
      if (o.status !== 'cancelled') {
        const cur = (o.currency_code || store.currency_code || 'MAD').toUpperCase();
        salesByCurrency[cur] = roundMoney((salesByCurrency[cur] || 0) + o.total_mad);
      }
    }
    res.json({
      store,
      settings: db.official_store_settings,
      products,
      orders,
      salesByCurrency,
    });
  });

  router.put('/admin/official-store', requirePermission('manage_official_store'), (req: AuthedRequest, res) => {
    const db = getDb();
    ensureOfficialStoreSeeded(db);
    const store = db.stores.find((s) => s.is_official || s.id === 'store-bazarooo-official')!;
    const {
      name,
      description,
      logo_url,
      banner_url,
      whatsapp_phone,
      contact_email,
      shipping_policy_ar,
      shipping_policy_en,
      return_policy_ar,
      return_policy_en,
      dispatch_sla_hours,
    } = req.body || {};

    if (typeof name === 'string' && name.trim()) store.name = name.trim();
    if (typeof description === 'string') store.description = description.trim();
    if (logo_url !== undefined) store.logo_url = sanitizeSafeUrl(logo_url);
    if (banner_url !== undefined) store.banner_url = sanitizeSafeUrl(banner_url);
    if (typeof whatsapp_phone === 'string' && whatsapp_phone.trim()) store.whatsapp_phone = whatsapp_phone.trim();
    if (typeof contact_email === 'string') store.contact_email = contact_email.trim();
    store.is_official = true;
    store.is_verified = true;
    store.updated_at = new Date().toISOString();

    if (db.official_store_settings) {
      if (typeof shipping_policy_ar === 'string') db.official_store_settings.shipping_policy_ar = shipping_policy_ar.trim();
      if (typeof shipping_policy_en === 'string') db.official_store_settings.shipping_policy_en = shipping_policy_en.trim();
      if (typeof return_policy_ar === 'string') db.official_store_settings.return_policy_ar = return_policy_ar.trim();
      if (typeof return_policy_en === 'string') db.official_store_settings.return_policy_en = return_policy_en.trim();
      if (Number(dispatch_sla_hours) >= 1) db.official_store_settings.dispatch_sla_hours = Math.floor(Number(dispatch_sla_hours));
      db.official_store_settings.updated_at = new Date().toISOString();
    }

    recordActorAudit(db, req, 'UPDATE_OFFICIAL_STORE', 'store', store.id);
    saveDb(db);
    res.json({ store, settings: db.official_store_settings });
  });

  router.post('/admin/official-store/products', requirePermission('manage_official_store'), (req: AuthedRequest, res) => {
    const db = getDb();
    ensureOfficialStoreSeeded(db);
    const store = db.stores.find((s) => s.is_official || s.id === 'store-bazarooo-official')!;
    const {
      category_id,
      sku,
      title_ar,
      title_fr,
      title_en,
      description_ar,
      description_fr,
      description_en,
      price_mad,
      compare_at_price,
      currency_code,
      discount_percent,
      stock,
      auto_republish_on_restock,
      available_countries,
      images,
      video_url,
      attributes,
    } = req.body || {};

    if (!title_ar || Number(price_mad) <= 0) {
      res.status(400).json({ error: 'Product title and valid price are required' });
      return;
    }
    const duplicate = findDuplicateProduct(db.products, {
      store_id: store.id,
      title_ar: String(title_ar).trim(),
      sku: typeof sku === 'string' ? sku.trim() : '',
    });
    if (duplicate) {
      res.status(409).json({
        error: 'A product with the same title or SKU already exists in the official store',
        code: 'DUPLICATE_PRODUCT',
      });
      return;
    }

    const ts = new Date().toISOString();
    const numericStock = parseNonNegativeInt(stock, 1);
    const resolvedCategoryId = normalizeCategoryId(category_id, db.categories, 'cat-electronics');
    const parsedPrice = roundMoney(Number(price_mad));
    const parsedCompareAt = Number(compare_at_price) > parsedPrice ? roundMoney(Number(compare_at_price)) : null;
    const cleanVideoUrl = sanitizeSafeUrl(video_url);
    const cleanOfficialImages = Array.isArray(images)
      ? images.map((u) => sanitizeSafeUrl(u)).filter((u): u is string => Boolean(u))
      : [];
    const product: Product = {
      id: crypto.randomUUID(),
      store_id: store.id,
      category_id: resolvedCategoryId,
      sku: typeof sku === 'string' ? sku.trim() : '',
      country_code: store.country_code,
      available_countries: Array.isArray(available_countries)
        ? available_countries.map((c: unknown) => String(c || '').trim().toUpperCase()).filter(Boolean)
        : [],
      title_ar: String(title_ar).trim(),
      title_fr: String(title_fr || title_ar).trim(),
      title_en: String(title_en || title_ar).trim(),
      description_ar: String(description_ar || '').trim(),
      description_fr: String(description_fr || description_ar || '').trim(),
      description_en: String(description_en || description_ar || '').trim(),
      price_mad: parsedPrice,
      compare_at_price: parsedCompareAt,
      currency_code: typeof currency_code === 'string' && currency_code.trim() ? currency_code.trim().toUpperCase() : store.currency_code,
      discount_percent: Math.min(90, Math.max(0, Math.floor(Number(discount_percent) || 0))),
      stock: numericStock,
      status: numericStock > 0 ? 'ACTIVE' : 'OUT_OF_STOCK',
      auto_republish_on_restock: auto_republish_on_restock === undefined ? true : Boolean(auto_republish_on_restock),
      attributes: attributes && typeof attributes === 'object' ? attributes : {},
      images: cleanOfficialImages.length > 0 ? cleanOfficialImages : ['/src/assets/images/product_smart_watch_1795556958576.jpg'],
      video_url: cleanVideoUrl,
      is_active: numericStock > 0,
      favorites_count: 0,
      views_count: 0,
      is_demo: false,
      created_at: ts,
      updated_at: ts,
    };
    db.products.unshift(product);

    if (cleanVideoUrl) {
      db.product_videos.unshift({
        id: crypto.randomUUID(),
        product_id: product.id,
        store_id: store.id,
        creator_id: null,
        title_ar: product.title_ar,
        title_fr: product.title_fr,
        title_en: product.title_en,
        video_url: cleanVideoUrl,
        poster_url: product.images[0],
        duration_seconds: 15,
        likes_count: 0,
        comments_count: 0,
        saves_count: 0,
        views_count: 0,
        affiliate_code: null,
        is_active: true,
        is_demo: false,
        created_at: ts,
        updated_at: ts,
      });
    }

    recordActorAudit(db, req, 'CREATE_OFFICIAL_PRODUCT', 'product', product.id, { title: product.title_ar });
    saveDb(db);
    res.status(201).json({ product });
  });

  router.put('/admin/official-store/products/:id', requirePermission('manage_official_store'), (req: AuthedRequest, res) => {
    const db = getDb();
    const store = db.stores.find((s) => s.is_official || s.id === 'store-bazarooo-official');
    const product = db.products.find((p) => p.id === req.params.id && p.store_id === store?.id);
    if (!product) {
      res.status(404).json({ error: 'Official store product not found' });
      return;
    }
    const {
      title_ar,
      title_fr,
      title_en,
      description_ar,
      price_mad,
      compare_at_price,
      discount_percent,
      stock,
      is_active,
      status,
      auto_republish_on_restock,
      available_countries,
      category_id,
      sku,
      images,
    } = req.body || {};

    const nextTitleAr = typeof title_ar === 'string' && title_ar.trim() ? title_ar.trim() : product.title_ar;
    const nextSku = typeof sku === 'string' ? sku.trim() : product.sku || '';
    const duplicate = findDuplicateProduct(db.products, {
      excludeProductId: product.id,
      store_id: product.store_id,
      title_ar: nextTitleAr,
      sku: nextSku,
    });
    if (duplicate) {
      res.status(409).json({
        error: 'Another official store product with the same title or SKU already exists',
        code: 'DUPLICATE_PRODUCT',
      });
      return;
    }

    if (typeof title_ar === 'string' && title_ar.trim()) product.title_ar = title_ar.trim();
    if (typeof title_fr === 'string' && title_fr.trim()) product.title_fr = title_fr.trim();
    if (typeof title_en === 'string' && title_en.trim()) product.title_en = title_en.trim();
    if (typeof description_ar === 'string') product.description_ar = description_ar.trim();
    if (Number(price_mad) > 0) product.price_mad = roundMoney(Number(price_mad));
    if (compare_at_price !== undefined) {
      product.compare_at_price =
        Number(compare_at_price) > product.price_mad ? roundMoney(Number(compare_at_price)) : null;
    }
    if (discount_percent !== undefined) product.discount_percent = Math.min(90, Math.max(0, Math.floor(Number(discount_percent) || 0)));
    if (auto_republish_on_restock !== undefined) product.auto_republish_on_restock = Boolean(auto_republish_on_restock);
    if (stock !== undefined || status !== undefined || is_active !== undefined) {
      const nextStock = stock !== undefined ? parseNonNegativeInt(stock, product.stock) : product.stock;
      const explicitStatus = status === 'DRAFT' || status === 'HIDDEN' || status === 'ACTIVE' ? status : undefined;
      const stockUpdate = applyProductStockUpdate(product, nextStock, {
        forceActive: explicitStatus === 'ACTIVE' || is_active === true,
        explicitStatus: explicitStatus || (is_active === false ? 'HIDDEN' : undefined),
      });
      product.stock = stockUpdate.stock;
      product.is_active = stockUpdate.is_active;
      product.status = stockUpdate.status;
    } else {
      product.status = resolveProductStatus(product);
    }
    if (Array.isArray(available_countries)) {
      product.available_countries = available_countries.map((c: unknown) => String(c || '').trim().toUpperCase()).filter(Boolean);
    }
    if (typeof category_id === 'string' && category_id.trim()) {
      product.category_id = normalizeCategoryId(category_id, db.categories, product.category_id || 'cat-electronics');
    }
    if (typeof sku === 'string') product.sku = sku.trim();
    if (Array.isArray(images)) {
      const cleanImages = images.map((u) => sanitizeSafeUrl(u)).filter((u): u is string => Boolean(u));
      if (cleanImages.length > 0) product.images = cleanImages;
    }
    product.status = resolveProductStatus(product);
    product.updated_at = new Date().toISOString();
    recordActorAudit(db, req, 'UPDATE_OFFICIAL_PRODUCT', 'product', product.id);
    saveDb(db);
    res.json({ product });
  });

  router.delete('/admin/official-store/products/:id', requirePermission('manage_official_store'), (req: AuthedRequest, res) => {
    const db = getDb();
    const store = db.stores.find((s) => s.is_official || s.id === 'store-bazarooo-official');
    const idx = db.products.findIndex((p) => p.id === req.params.id && p.store_id === store?.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Official store product not found' });
      return;
    }
    const [removed] = db.products.splice(idx, 1);
    db.product_videos = db.product_videos.filter((v) => v.product_id !== removed.id);
    db.featured_products = (db.featured_products || []).filter((f) => f.product_id !== removed.id);
    db.product_favorites = (db.product_favorites || []).filter((fav) => fav.product_id !== removed.id);
    recordActorAudit(db, req, 'DELETE_OFFICIAL_PRODUCT', 'product', removed.id);
    saveDb(db);
    res.json({ ok: true });
  });

  router.patch('/admin/official-store/orders/:id', requirePermission('manage_official_store', 'update_orders'), (req: AuthedRequest, res) => {
    const db = getDb();
    const store = db.stores.find((s) => s.is_official || s.id === 'store-bazarooo-official');
    const order = db.orders.find((o) => o.id === req.params.id && (o.store_id === store?.id || o.is_official_store_order));
    if (!order) {
      res.status(404).json({ error: 'Official store order not found' });
      return;
    }
    const nextStatus = req.body?.status;
    if (['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'].includes(nextStatus)) {
      const wasDeducted = Boolean(order.stock_deducted);
      for (const item of order.items || []) {
        const { delta } = computeOrderStockTransition({
          nextStatus,
          stockDeducted: wasDeducted,
          quantity: item.quantity,
        });
        if (delta < 0) {
          const prod = db.products.find((p) => p.id === item.product_id);
          if (!prod || prod.stock + delta < 0) {
            res.status(400).json({ error: 'Insufficient stock to confirm or reactivate order', code: 'INSUFFICIENT_STOCK' });
            return;
          }
        }
      }
      const ts = new Date().toISOString();
      let nextDeducted = wasDeducted;
      for (const item of order.items || []) {
        const trans = computeOrderStockTransition({
          nextStatus,
          stockDeducted: wasDeducted,
          quantity: item.quantity,
        });
        nextDeducted = trans.nextStockDeducted;
        if (trans.delta !== 0) {
          const prod = db.products.find((p) => p.id === item.product_id);
          if (prod) {
            const stockUpdate = applyProductStockUpdate(prod, prod.stock + trans.delta);
            prod.stock = stockUpdate.stock;
            prod.is_active = stockUpdate.is_active;
            prod.status = stockUpdate.status;
            prod.updated_at = ts;
          }
        }
      }
      order.stock_deducted = nextDeducted;
      order.status = nextStatus;
      order.updated_at = ts;

      recordActorAudit(db, req, 'UPDATE_OFFICIAL_ORDER', 'order', order.id, { status: order.status });
      saveDb(db);
    }
    res.json({ order });
  });

  // ---------------- ADMIN: AFFILIATE APPROVALS, CUSTOMERS, CATEGORIES CRUD, NOTIFICATIONS ----------------
  router.get('/admin/affiliate/affiliates', requirePermission('view_affiliates', 'manage_affiliates'), (_req, res) => {
    const db = getDb();
    const apByUserId = new Map(db.affiliate_profiles.map((a) => [a.user_id, a]));
    const affiliates = db.profiles
      .filter((p) => normalizeRole(p.role) === 'AFFILIATE' || apByUserId.has(p.id))
      .map((p) => {
        const ap = apByUserId.get(p.id) || null;
        const attrs = db.seller_affiliate_attributions.filter((a) => a.affiliate_id === p.id);
        const comms = db.affiliate_commissions.filter(
          (c) => c.affiliate_id === p.id && !c.reversal_of_commission_id && c.status !== 'rejected' && c.status !== 'reversed'
        );
        return {
          ...p,
          affiliateProfile: ap,
          clicks_count: Math.max(
            ap?.clicks_count || 0,
            (db.affiliate_referral_clicks || []).filter((cl) => cl.affiliate_id === p.id).length
          ),
          referred_sellers_count: attrs.length,
          total_commissions: roundMoney(comms.reduce((s, c) => s + c.commission_amount, 0)),
        };
      });
    res.json({ affiliates });
  });

  router.patch('/admin/affiliate/affiliates/:id', requirePermission('manage_affiliates'), (req: AuthedRequest, res) => {
    const db = getDb();
    const user = db.profiles.find((p) => p.id === req.params.id);
    if (!user) {
      res.status(404).json({ error: 'Affiliate account not found' });
      return;
    }
    const { approval_status, rejection_reason, referral_code } = req.body || {};
    if (approval_status !== undefined && !['pending', 'approved', 'rejected', 'suspended'].includes(approval_status)) {
      res.status(400).json({ error: 'Invalid approval status' });
      return;
    }
    const ts = new Date().toISOString();
    let ap = db.affiliate_profiles.find((a) => a.user_id === user.id);
    if (!ap) {
      ap = {
        id: crypto.randomUUID(),
        user_id: user.id,
        approval_status: approval_status || 'approved',
        payout_method: 'bank_transfer',
        payout_details: '',
        country_code: user.country_code || 'MA',
        phone: user.phone || '',
        clicks_count: 0,
        rejection_reason: null,
        approved_by: null,
        approved_at: null,
        is_demo: user.is_demo,
        created_at: ts,
        updated_at: ts,
      };
      db.affiliate_profiles.push(ap);
    }
    if (typeof referral_code === 'string' && referral_code.trim()) {
      const cleanCode = normalizeReferralCode(referral_code);
      if (cleanCode.length < 3) {
        res.status(400).json({ error: 'Referral code must be at least 3 alphanumeric characters' });
        return;
      }
      const conflict = db.profiles.some(
        (p) => p.id !== user.id && normalizeReferralCode(p.referral_code) === cleanCode
      );
      if (conflict) {
        res.status(409).json({ error: 'Referral code already belongs to another participant' });
        return;
      }
      user.referral_code = cleanCode;
      user.updated_at = ts;
    }
    if (approval_status) {
      ap.approval_status = approval_status;
      ap.rejection_reason = approval_status === 'rejected' && typeof rejection_reason === 'string' ? rejection_reason.trim() : null;
      if (approval_status === 'approved') {
        ap.approved_by = req.authUser!.id;
        ap.approved_at = ts;
      }
      // Scoped suspension: keep merchant stores and customer accounts active; affiliate suspension only pauses affiliate earnings/referrals
      if (normalizeRole(user.role) === 'AFFILIATE') {
        if (approval_status === 'suspended') user.is_suspended = true;
        else if (approval_status === 'approved') user.is_suspended = false;
      }
    }
    ap.updated_at = ts;

    addNotification(db, {
      userId: user.id,
      title_ar: ap.approval_status === 'approved' ? 'تمت الموافقة على حسابك في برنامج المسوقين' : 'تحديث حالة برنامج الإحالة',
      title_fr: ap.approval_status === 'approved' ? 'Compte affilié approuvé' : 'Mise à jour du compte affilié',
      title_en: ap.approval_status === 'approved' ? 'Affiliate access active' : 'Affiliate program status updated',
      body_ar: `حالتك الحالية في برنامج الإحالة: ${ap.approval_status}${ap.rejection_reason ? ` — ${ap.rejection_reason}` : ''}.`,
      body_fr: `Statut actuel : ${ap.approval_status}`,
      body_en: `Your affiliate program status is now: ${ap.approval_status}.`,
      type: 'affiliate_status',
      is_demo: user.is_demo,
    });
    recordActorAudit(db, req, 'UPDATE_AFFILIATE_STATUS', 'affiliate', user.id, {
      approval_status: ap.approval_status,
      referral_code: user.referral_code,
    });
    saveDb(db);
    res.json({ user, affiliateProfile: ap });
  });

  router.get('/admin/customers', requirePermission('view_orders', 'view_stores'), (_req, res) => {
    const db = getDb();
    const customers = db.profiles
      .filter((p) => normalizeRole(p.role) === 'CUSTOMER')
      .map((c) => {
        const myOrders = db.orders.filter((o) => o.customer_id === c.id);
        return {
          ...c,
          orders_count: myOrders.length,
          total_spent: roundMoney(myOrders.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.total_mad, 0)),
        };
      });
    res.json({ customers });
  });

  router.post('/admin/categories', requirePermission('manage_categories'), (req: AuthedRequest, res) => {
    const db = getDb();
    const { name_ar, name_fr, name_en, slug, sort_order, section, attributes_schema } = req.body || {};
    if (!name_ar || !name_en) {
      res.status(400).json({ error: 'Arabic and English category names are required' });
      return;
    }
    const cleanSlug = validateStoreSlug(String(slug || name_en)).normalized || `cat-${crypto.randomUUID().slice(0, 6)}`;
    if (db.categories.some((c) => c.slug === cleanSlug)) {
      res.status(409).json({ error: 'Category slug already exists' });
      return;
    }
    const validSection = section === 'immobilier' || section === 'auto' ? section : 'market';
    const category = {
      id: `cat-${cleanSlug}`,
      slug: cleanSlug,
      section: validSection as 'market' | 'immobilier' | 'auto',
      name_ar: String(name_ar).trim(),
      name_fr: String(name_fr || name_en).trim(),
      name_en: String(name_en).trim(),
      attributes_schema: Array.isArray(attributes_schema) ? attributes_schema : [],
      sort_order: Number(sort_order) || db.categories.length + 1,
      is_active: true,
    };
    db.categories.push(category);
    recordActorAudit(db, req, 'CREATE_CATEGORY', 'category', category.id, { slug: category.slug, section: category.section });
    saveDb(db);
    res.status(201).json({ category });
  });

  router.delete('/admin/categories/:id', requirePermission('manage_categories'), (req: AuthedRequest, res) => {
    const db = getDb();
    const idx = db.categories.findIndex((c) => c.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Category not found' });
      return;
    }
    const cat = db.categories[idx];
    if (db.products.some((p) => p.category_id === cat.id)) {
      res.status(409).json({ error: 'Category is used by existing products; deactivate it instead.' });
      return;
    }
    db.categories.splice(idx, 1);
    recordActorAudit(db, req, 'DELETE_CATEGORY', 'category', cat.id);
    saveDb(db);
    res.json({ ok: true });
  });

  router.get('/admin/notifications', requirePermission('manage_notifications'), (_req, res) => {
    const db = getDb();
    res.json({ notifications: db.notifications.slice(0, 100) });
  });

  router.post('/admin/notifications', requirePermission('manage_notifications'), (req: AuthedRequest, res) => {
    const db = getDb();
    const { target_role, target_user_id, title_ar, title_en, body_ar, body_en } = req.body || {};
    if (!title_ar || !body_ar) {
      res.status(400).json({ error: 'Notification title and message body are required' });
      return;
    }
    let recipients: Profile[] = [];
    if (typeof target_user_id === 'string' && target_user_id.trim()) {
      const found = db.profiles.find((p) => p.id === target_user_id.trim());
      if (found) recipients = [found];
    } else if (typeof target_role === 'string' && target_role !== 'ALL') {
      const norm = normalizeRole(target_role);
      recipients = db.profiles.filter((p) => normalizeRole(p.role) === norm && !p.is_suspended);
    } else {
      recipients = db.profiles.filter((p) => !p.is_suspended);
    }

    for (const r of recipients) {
      addNotification(db, {
        userId: r.id,
        title_ar: String(title_ar).trim(),
        title_fr: String(title_en || title_ar).trim(),
        title_en: String(title_en || title_ar).trim(),
        body_ar: String(body_ar).trim(),
        body_fr: String(body_en || body_ar).trim(),
        body_en: String(body_en || body_ar).trim(),
        type: 'admin_broadcast',
        is_demo: false,
      });
    }
    recordActorAudit(db, req, 'BROADCAST_NOTIFICATION', 'notification', null, {
      target_role: target_role || 'ALL',
      recipients: recipients.length,
    });
    saveDb(db);
    res.status(201).json({ sentCount: recipients.length });
  });

  router.get('/admin/activity-logs', requireSuperAdmin, (_req, res) => {
    const db = getDb();
    res.json({
      adminLogs: db.admin_audit_logs.slice(0, 200),
      employeeLogs: (db.employee_activity_logs || []).slice(0, 200),
    });
  });

  // Ensure generateUniqueStoreSlug imported cleanly if needed later
  void generateUniqueStoreSlug;
}
