import crypto from 'node:crypto';
import type { NextFunction, Response, Router } from 'express';
import {
  calculateDiscountedPrice,
  computeOrderStockTransition,
  computeRatingStats,
  computeStoryExpiry,
  findDuplicateProduct,
  normalizeCategoryId,
  parseNonNegativeInt,
  sanitizeSafeUrl,
} from '../shared/rules.ts';
import { roundMoney } from '../shared/affiliateRules.ts';
import {
  OFFICIAL_STORE_ID,
  applyProductStockUpdate,
  canAccessEmployeeWorkspace,
  canEmployeePublishDirectly,
  canTransitionEmployeeTaskStatus,
  hasEmployeePermission,
  isAdminUser,
  normalizeHashtags,
  resolveProductStatus,
} from '../shared/rbac.ts';
import type {
  CustomerInquiry,
  EmployeePermission,
  EmployeeTask,
  EmployeeTaskPriority,
  EmployeeTaskStatus,
  Product,
  ProductVariant,
  ProductVideo,
  Story,
} from '../shared/types.ts';
import {
  type AuthedRequest,
  recordActorAudit,
  requireAuth,
  requireSuperAdmin,
} from './auth.ts';
import { addNotification, ensureOfficialStoreSeeded, getDb, saveDb } from './store.ts';

function notifyOfficialStockLevel(
  db: ReturnType<typeof getDb>,
  store: { owner_id: string },
  prod: { stock: number; title_ar: string; title_fr: string; title_en: string }
) {
  const threshold = db.platform_settings.low_stock_threshold ?? 5;
  if (prod.stock === 0) {
    addNotification(db, {
      userId: store.owner_id,
      title_ar: 'نفاد مخزون منتج',
      title_fr: 'Rupture de stock',
      title_en: 'Product out of stock',
      body_ar: `نفدت الكمية المتوفرة من ${prod.title_ar} وتم إخفاؤه تلقائياً عن القوائم العامة.`,
      body_fr: `${prod.title_fr} est en rupture de stock et masqué automatiquement.`,
      body_en: `${prod.title_en} is out of stock and hidden from public browse lists.`,
      type: 'stock_alert',
      is_demo: false,
    });
  } else if (prod.stock <= threshold) {
    addNotification(db, {
      userId: store.owner_id,
      title_ar: 'تنبيه: مخزون منخفض',
      title_fr: 'Alerte : stock faible',
      title_en: 'Low stock alert',
      body_ar: `تبقى ${prod.stock} فقط من ${prod.title_ar}.`,
      body_fr: `Il ne reste que ${prod.stock} unités de ${prod.title_fr}.`,
      body_en: `Only ${prod.stock} units left for ${prod.title_en}.`,
      type: 'stock_alert',
      is_demo: false,
    });
  }
}

function sanitizeStringArray(input: unknown, maxLen = 24): string[] {
  const arr = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(',')
      : [];
  const out = new Set<string>();
  for (const item of arr) {
    const val = String(item || '').trim().slice(0, 48);
    if (val) out.add(val);
  }
  return Array.from(out).slice(0, maxLen);
}

function sanitizeVariants(input: unknown): ProductVariant[] {
  if (!Array.isArray(input)) return [];
  const out: ProductVariant[] = [];
  for (const row of input.slice(0, 40)) {
    if (!row || typeof row !== 'object') continue;
    const raw = row as Record<string, unknown>;
    const size = typeof raw.size === 'string' ? raw.size.trim().slice(0, 24) : undefined;
    const color = typeof raw.color === 'string' ? raw.color.trim().slice(0, 32) : undefined;
    const sku = typeof raw.sku === 'string' ? raw.sku.trim().slice(0, 40) : undefined;
    const stock = parseNonNegativeInt(raw.stock, 0);
    const priceOverride =
      raw.price_override !== undefined && raw.price_override !== null && Number(raw.price_override) > 0
        ? roundMoney(Number(raw.price_override))
        : null;
    if (!size && !color && !sku) continue;
    out.push({
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : crypto.randomUUID(),
      size: size || undefined,
      color: color || undefined,
      sku: sku || undefined,
      stock,
      price_override: priceOverride,
    });
  }
  return out;
}

function requireOfficialTeam(...requiredPermissions: EmployeePermission[]) {
  return [
    requireAuth,
    (req: AuthedRequest, res: Response, next: NextFunction) => {
      const user = req.authUser;
      if (!user) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }
      if (isAdminUser(user)) {
        next();
        return;
      }
      if (!canAccessEmployeeWorkspace(user, req.employeeProfile)) {
        res.status(403).json({ error: 'Active Official Store employee access is required' });
        return;
      }
      if (
        requiredPermissions.length > 0 &&
        !hasEmployeePermission(user, req.employeeProfile, requiredPermissions)
      ) {
        res.status(403).json({
          error: 'Missing required permission for this Official Store action',
          requiredPermissions,
        });
        return;
      }
      if (req.employeeProfile) {
        req.employeeProfile.last_active_at = new Date().toISOString();
      }
      next();
    },
  ];
}

function getOfficialStore(db: ReturnType<typeof getDb>) {
  ensureOfficialStoreSeeded(db);
  return db.stores.find((s) => s.id === OFFICIAL_STORE_ID || s.is_official)!;
}

export function registerOfficialTeamRoutes(router: Router) {
  // ---------------- EMPLOYEE WORKSPACE (OFFICIAL BAZAROOO STORE ONLY) ----------------
  router.get('/employee/workspace', ...requireOfficialTeam(), (req: AuthedRequest, res) => {
    const db = getDb();
    const store = getOfficialStore(db);
    const isAdmin = isAdminUser(req.authUser);
    const emp = req.employeeProfile || db.employees.find((e) => e.user_id === req.authUser!.id) || null;
    const perms = new Set<string>(emp?.permissions || []);
    const can = (...list: EmployeePermission[]) =>
      isAdmin || list.some((p) => perms.has(p));

    const allOfficialProducts = db.products.filter((p) => p.store_id === store.id);
    const allOfficialOrders = db.orders.filter(
      (o) => o.store_id === store.id || o.is_official_store_order
    );
    const allOfficialReels = db.product_videos.filter((v) => v.store_id === store.id);
    const allOfficialStories = (db.stories || []).filter((st) => st.store_id === store.id);
    const allInquiries = (db.store_inquiries || []).filter((iq) => iq.store_id === store.id);
    const myTasks = (db.employee_tasks || [])
      .filter((t) => (emp ? t.employee_id === emp.id : true))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const recentActivity = emp
      ? (db.employee_activity_logs || []).filter((l) => l.employee_id === emp.id).slice(0, 60)
      : [];

    const payload: Record<string, unknown> = {
      employee: emp,
      user: req.authUser,
      permissions: isAdmin ? ['ALL'] : emp?.permissions || [],
      officialStore: store,
      officialSettings: db.official_store_settings,
      categories: db.categories.filter((c) => c.is_active && (!c.section || c.section === 'market')),
      countries: db.countries.filter((c) => c.is_active),
      tasks: myTasks,
      recentActivity,
      kpis: {
        productsCount: allOfficialProducts.filter((p) => !p.is_archived).length,
        archivedProductsCount: allOfficialProducts.filter((p) => Boolean(p.is_archived)).length,
        publishedReelsCount: allOfficialReels.filter((r) => r.is_active && (!r.approval_status || r.approval_status === 'published')).length,
        draftReelsCount: allOfficialReels.filter((r) => r.approval_status === 'draft').length,
        pendingReelsCount: allOfficialReels.filter((r) => r.approval_status === 'pending_approval').length,
        activeStoriesCount: allOfficialStories.filter((s) => s.is_active && (!s.approval_status || s.approval_status === 'published')).length,
        ordersCount: allOfficialOrders.length,
        pendingOrdersCount: allOfficialOrders.filter((o) => o.status === 'pending').length,
        openInquiriesCount: allInquiries.filter((iq) => iq.status === 'open' || iq.status === 'escalated').length,
        openTasksCount: myTasks.filter((t) => t.status === 'pending' || t.status === 'in_progress').length,
      },
    };

    if (can('view_products', 'manage_products', 'manage_official_store', 'publish_reels', 'manage_reels', 'publish_stories')) {
      payload.products = allOfficialProducts.map((p) => ({
        ...p,
        final_price_mad: calculateDiscountedPrice(p.price_mad, p.discount_percent),
        category: db.categories.find((c) => c.id === p.category_id) || null,
      }));
    }
    if (can('publish_reels', 'manage_reels', 'manage_official_store')) {
      payload.reels = allOfficialReels
        .map((v) => ({
          ...v,
          product: v.product_id ? db.products.find((p) => p.id === v.product_id) || null : null,
          employee_author: v.employee_id
            ? db.employees.find((e) => e.id === v.employee_id)?.full_name || null
            : null,
        }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    }
    if (can('publish_stories', 'manage_official_store')) {
      payload.stories = allOfficialStories
        .map((st) => ({
          ...st,
          product: st.product_id ? db.products.find((p) => p.id === st.product_id) || null : null,
        }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    }
    if (can('view_orders', 'update_orders', 'manage_official_store', 'manage_support')) {
      payload.orders = allOfficialOrders
        .map((o) => ({
          ...o,
          items: o.items.map((it) => ({
            ...it,
            product: db.products.find((p) => p.id === it.product_id) || null,
          })),
        }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    }
    if (can('manage_support', 'manage_official_store')) {
      payload.inquiries = allInquiries
        .map((iq) => ({
          ...iq,
          product: iq.product_id ? db.products.find((p) => p.id === iq.product_id) || null : null,
        }))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    }

    res.json(payload);
  });

  // Update Official Store info & policies (never transfers ownership)
  router.put(
    '/employee/official-store',
    ...requireOfficialTeam('manage_official_store', 'manage_store_info'),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const store = getOfficialStore(db);
      const {
        name,
        description,
        whatsapp_phone,
        contact_email,
        logo_url,
        banner_url,
        shipping_policy_ar,
        shipping_policy_en,
        return_policy_ar,
        return_policy_en,
        dispatch_sla_hours,
      } = req.body || {};

      if (typeof name === 'string' && name.trim()) store.name = name.trim().slice(0, 80);
      if (typeof description === 'string') store.description = description.trim().slice(0, 1000);
      if (typeof whatsapp_phone === 'string' && whatsapp_phone.trim()) store.whatsapp_phone = whatsapp_phone.trim();
      if (typeof contact_email === 'string') store.contact_email = contact_email.trim();
      if (logo_url !== undefined) store.logo_url = logo_url || null;
      if (banner_url !== undefined) store.banner_url = banner_url || null;
      store.is_official = true;
      store.is_verified = true;
      store.updated_at = new Date().toISOString();

      if (db.official_store_settings) {
        if (typeof shipping_policy_ar === 'string') db.official_store_settings.shipping_policy_ar = shipping_policy_ar.trim();
        if (typeof shipping_policy_en === 'string') db.official_store_settings.shipping_policy_en = shipping_policy_en.trim();
        if (typeof return_policy_ar === 'string') db.official_store_settings.return_policy_ar = return_policy_ar.trim();
        if (typeof return_policy_en === 'string') db.official_store_settings.return_policy_en = return_policy_en.trim();
        if (Number(dispatch_sla_hours) >= 1) {
          db.official_store_settings.dispatch_sla_hours = Math.floor(Number(dispatch_sla_hours));
        }
        db.official_store_settings.updated_at = new Date().toISOString();
      }

      recordActorAudit(db, req, 'UPDATE_OFFICIAL_STORE_INFO', 'store', store.id, {
        employee_id: req.employeeProfile?.id || null,
      });
      saveDb(db);
      res.json({ store, settings: db.official_store_settings });
    }
  );

  // Official Store Products (Add / Edit / Inventory / Variants / Archive without deleting)
  router.get(
    '/employee/products',
    ...requireOfficialTeam('view_products', 'manage_products', 'manage_official_store', 'publish_reels', 'manage_reels'),
    (_req: AuthedRequest, res) => {
      const db = getDb();
      const store = getOfficialStore(db);
      const products = db.products
        .filter((p) => p.store_id === store.id)
        .map((p) => ({
          ...p,
          final_price_mad: calculateDiscountedPrice(p.price_mad, p.discount_percent),
          category: db.categories.find((c) => c.id === p.category_id) || null,
        }));
      res.json({ products });
    }
  );

  router.post(
    '/employee/products',
    ...requireOfficialTeam('manage_products', 'manage_official_store'),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const store = getOfficialStore(db);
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
        sizes,
        colors,
        variants,
        available_countries,
        images,
        video_url,
        status,
        auto_republish_on_restock,
      } = req.body || {};

      const cleanTitleAr = String(title_ar || title_en || '').trim();
      if (!cleanTitleAr || Number(price_mad) <= 0) {
        res.status(400).json({ error: 'Product title and a valid positive price are required' });
        return;
      }
      const duplicate = findDuplicateProduct(db.products, {
        store_id: store.id,
        title_ar: cleanTitleAr,
        sku: typeof sku === 'string' ? sku.trim() : '',
      });
      if (duplicate) {
        res.status(409).json({
          error: 'A product with the same title or SKU already exists in BAZAROOO Official',
          code: 'DUPLICATE_PRODUCT',
        });
        return;
      }

      const ts = new Date().toISOString();
      const cleanVariants = sanitizeVariants(variants);
      const cleanSizes = sanitizeStringArray(sizes);
      const cleanColors = sanitizeStringArray(colors);
      const numericStock =
        cleanVariants.length > 0
          ? cleanVariants.reduce((sum, v) => sum + v.stock, 0)
          : parseNonNegativeInt(stock, 1);

      const parsedPrice = roundMoney(Number(price_mad));
      const parsedCompareAt =
        Number(compare_at_price) > parsedPrice ? roundMoney(Number(compare_at_price)) : null;
      const explicitDraft = status === 'DRAFT';

      const product: Product = {
        id: crypto.randomUUID(),
        store_id: store.id, // Strictly BAZAROOO Official Store
        category_id: normalizeCategoryId(category_id, db.categories, 'cat-electronics'),
        sku: typeof sku === 'string' ? sku.trim() : '',
        country_code: store.country_code,
        available_countries: Array.isArray(available_countries)
          ? available_countries.map((c: unknown) => String(c || '').trim().toUpperCase()).filter(Boolean)
          : [],
        title_ar: cleanTitleAr,
        title_fr: String(title_fr || cleanTitleAr).trim(),
        title_en: String(title_en || cleanTitleAr).trim(),
        description_ar: String(description_ar || '').trim(),
        description_fr: String(description_fr || description_ar || '').trim(),
        description_en: String(description_en || description_ar || '').trim(),
        price_mad: parsedPrice,
        compare_at_price: parsedCompareAt,
        currency_code:
          typeof currency_code === 'string' && currency_code.trim()
            ? currency_code.trim().toUpperCase()
            : store.currency_code || 'MAD',
        discount_percent: Math.min(90, Math.max(0, Math.floor(Number(discount_percent) || 0))),
        stock: numericStock,
        sizes: cleanSizes,
        colors: cleanColors,
        variants: cleanVariants,
        is_archived: false,
        created_by_employee_id: req.employeeProfile?.id || null,
        updated_by_employee_id: req.employeeProfile?.id || null,
        auto_republish_on_restock:
          auto_republish_on_restock === undefined ? true : Boolean(auto_republish_on_restock),
        status: explicitDraft ? 'DRAFT' : numericStock > 0 ? 'ACTIVE' : 'OUT_OF_STOCK',
        images: (() => {
          const clean = Array.isArray(images)
            ? images.map((u) => sanitizeSafeUrl(u)).filter((u): u is string => Boolean(u)).slice(0, 8)
            : [];
          return clean.length > 0 ? clean : ['/src/assets/images/product_smart_watch_1795556958576.jpg'];
        })(),
        video_url: sanitizeSafeUrl(video_url),
        is_active: !explicitDraft && numericStock > 0,
        favorites_count: 0,
        views_count: 0,
        is_demo: false,
        created_at: ts,
        updated_at: ts,
      };
      db.products.unshift(product);

      recordActorAudit(db, req, 'CREATE_OFFICIAL_PRODUCT', 'product', product.id, {
        store_id: store.id,
        title: product.title_ar,
        employee_id: req.employeeProfile?.id || null,
      });
      saveDb(db);
      res.status(201).json({ product });
    }
  );

  router.put(
    '/employee/products/:id',
    ...requireOfficialTeam('manage_products', 'manage_official_store'),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const store = getOfficialStore(db);
      const product = db.products.find((p) => p.id === req.params.id && p.store_id === store.id);
      if (!product) {
        res.status(404).json({ error: 'Official store product not found' });
        return;
      }
      const body = req.body || {};
      const nextTitleAr =
        typeof body.title_ar === 'string' && body.title_ar.trim()
          ? body.title_ar.trim()
          : product.title_ar;
      const nextSku = typeof body.sku === 'string' ? body.sku.trim() : product.sku || '';
      const duplicate = findDuplicateProduct(db.products, {
        excludeProductId: product.id,
        store_id: store.id,
        title_ar: nextTitleAr,
        sku: nextSku,
      });
      if (duplicate) {
        res.status(409).json({
          error: 'Another official product with the same title or SKU already exists',
          code: 'DUPLICATE_PRODUCT',
        });
        return;
      }

      const prevPrice = product.price_mad;
      const prevStock = product.stock;

      if (typeof body.title_ar === 'string' && body.title_ar.trim()) product.title_ar = body.title_ar.trim();
      if (typeof body.title_fr === 'string' && body.title_fr.trim()) product.title_fr = body.title_fr.trim();
      if (typeof body.title_en === 'string' && body.title_en.trim()) product.title_en = body.title_en.trim();
      if (typeof body.description_ar === 'string') product.description_ar = body.description_ar.trim();
      if (typeof body.description_fr === 'string') product.description_fr = body.description_fr.trim();
      if (typeof body.description_en === 'string') product.description_en = body.description_en.trim();
      if (Number(body.price_mad) > 0) product.price_mad = roundMoney(Number(body.price_mad));
      if (body.compare_at_price !== undefined) {
        product.compare_at_price =
          Number(body.compare_at_price) > product.price_mad
            ? roundMoney(Number(body.compare_at_price))
            : null;
      }
      if (body.discount_percent !== undefined) {
        product.discount_percent = Math.min(90, Math.max(0, Math.floor(Number(body.discount_percent) || 0)));
      }
      if (typeof body.currency_code === 'string' && body.currency_code.trim()) {
        product.currency_code = body.currency_code.trim().toUpperCase();
      }
      if (typeof body.category_id === 'string' && body.category_id.trim()) {
        product.category_id = normalizeCategoryId(body.category_id, db.categories, product.category_id);
      }
      if (typeof body.sku === 'string') product.sku = body.sku.trim();
      if (Array.isArray(body.images)) {
        const cleanImgs = body.images.map((u: unknown) => sanitizeSafeUrl(u)).filter((u: unknown): u is string => Boolean(u));
        if (cleanImgs.length > 0) product.images = cleanImgs;
      }
      if (body.sizes !== undefined) product.sizes = sanitizeStringArray(body.sizes);
      if (body.colors !== undefined) product.colors = sanitizeStringArray(body.colors);
      if (body.variants !== undefined) product.variants = sanitizeVariants(body.variants);
      if (Array.isArray(body.available_countries)) {
        product.available_countries = body.available_countries
          .map((c: unknown) => String(c || '').trim().toUpperCase())
          .filter(Boolean);
      }

      const variantStockTotal =
        Array.isArray(product.variants) && product.variants.length > 0 && body.variants !== undefined
          ? product.variants.reduce((sum, v) => sum + v.stock, 0)
          : undefined;
      const requestedStock =
        variantStockTotal !== undefined
          ? variantStockTotal
          : body.stock !== undefined
            ? parseNonNegativeInt(body.stock, product.stock)
            : product.stock;

      if (body.stock !== undefined || body.variants !== undefined || body.status !== undefined || body.is_active !== undefined) {
        const explicitStatus =
          body.status === 'DRAFT' || body.status === 'HIDDEN' || body.status === 'ACTIVE'
            ? body.status
            : undefined;
        const stockUpdate = applyProductStockUpdate(product, requestedStock, {
          forceActive: explicitStatus === 'ACTIVE' || body.is_active === true,
          explicitStatus: explicitStatus || (body.is_active === false ? 'HIDDEN' : undefined),
        });
        product.stock = stockUpdate.stock;
        product.is_active = stockUpdate.is_active;
        product.status = stockUpdate.status;
        if (product.stock < prevStock) {
          notifyOfficialStockLevel(db, store, product);
        }
      }

      product.status = resolveProductStatus(product);
      product.updated_by_employee_id = req.employeeProfile?.id || product.updated_by_employee_id || null;
      product.updated_at = new Date().toISOString();

      const actionName =
        prevPrice !== product.price_mad
          ? 'UPDATE_OFFICIAL_PRODUCT_PRICE'
          : prevStock !== product.stock
            ? 'UPDATE_OFFICIAL_PRODUCT_STOCK'
            : 'UPDATE_OFFICIAL_PRODUCT';

      recordActorAudit(db, req, actionName, 'product', product.id, {
        title: product.title_ar,
        price_mad: product.price_mad,
        stock: product.stock,
      });
      saveDb(db);
      res.json({ product });
    }
  );

  // Archive / Restore Official Store Product (never deletes historical product data)
  router.patch(
    '/employee/products/:id/archive',
    ...requireOfficialTeam('manage_products', 'manage_official_store'),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const store = getOfficialStore(db);
      const product = db.products.find((p) => p.id === req.params.id && p.store_id === store.id);
      if (!product) {
        res.status(404).json({ error: 'Official store product not found' });
        return;
      }
      const nextArchived =
        req.body?.is_archived !== undefined ? Boolean(req.body.is_archived) : !Boolean(product.is_archived);
      product.is_archived = nextArchived;
      if (nextArchived) {
        product.is_active = false;
        product.status = 'HIDDEN';
      } else {
        product.is_active = product.stock > 0;
        product.status = product.stock > 0 ? 'ACTIVE' : 'OUT_OF_STOCK';
      }
      product.status = resolveProductStatus(product);
      product.updated_by_employee_id = req.employeeProfile?.id || null;
      product.updated_at = new Date().toISOString();

      recordActorAudit(
        db,
        req,
        nextArchived ? 'ARCHIVE_OFFICIAL_PRODUCT' : 'UNARCHIVE_OFFICIAL_PRODUCT',
        'product',
        product.id,
        { title: product.title_ar }
      );
      saveDb(db);
      res.json({ product });
    }
  );

  // Official Store Reels (Publish directly to BAZAROOO Official or Save Draft / Pending Approval)
  router.get(
    '/employee/reels',
    ...requireOfficialTeam('publish_reels', 'manage_reels', 'manage_official_store'),
    (_req: AuthedRequest, res) => {
      const db = getDb();
      const store = getOfficialStore(db);
      const reels = db.product_videos
        .filter((v) => v.store_id === store.id)
        .map((v) => ({
          ...v,
          product: v.product_id ? db.products.find((p) => p.id === v.product_id) || null : null,
          employee_author: v.employee_id
            ? db.employees.find((e) => e.id === v.employee_id)?.full_name || null
            : null,
        }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      res.json({ reels });
    }
  );

  router.post(
    '/employee/reels',
    ...requireOfficialTeam('publish_reels', 'manage_reels', 'manage_official_store'),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const store = getOfficialStore(db);
      const {
        product_id,
        title_ar,
        title_fr,
        title_en,
        description_ar,
        description_fr,
        description_en,
        caption,
        hashtags,
        video_url,
        poster_url,
        cover_url,
        r2_key,
        stream_uid,
        stream_status,
        playback_url,
        autoplay_default,
        sound_default,
        save_as_draft,
      } = req.body || {};

      const cleanVideoUrl = sanitizeSafeUrl(video_url);
      const cleanPlaybackUrl = sanitizeSafeUrl(playback_url);
      const cleanStreamUid = typeof stream_uid === 'string' && stream_uid.trim() ? stream_uid.trim() : null;
      if (!cleanVideoUrl && !cleanPlaybackUrl && !cleanStreamUid) {
        res.status(400).json({ error: 'Valid Reel video URL or upload is required before publishing' });
        return;
      }

      let linkedProduct: Product | null = null;
      if (typeof product_id === 'string' && product_id.trim()) {
        linkedProduct =
          db.products.find(
            (p) => p.id === product_id.trim() && p.store_id === store.id && !p.is_archived
          ) || null;
        if (!linkedProduct) {
          res.status(404).json({ error: 'Selected product was not found in BAZAROOO Official Store' });
          return;
        }
      }

      const publishDecision = canEmployeePublishDirectly({
        user: req.authUser,
        employeeRecord: req.employeeProfile,
        mediaKind: 'reel',
        saveAsDraft: Boolean(save_as_draft),
      });

      const ts = new Date().toISOString();
      const cleanCaption =
        typeof caption === 'string' && caption.trim()
          ? caption.trim()
          : typeof description_ar === 'string'
            ? description_ar.trim()
            : '';
      const cleanHashtags = normalizeHashtags(hashtags);
      const fallbackTitle =
        (typeof title_ar === 'string' && title_ar.trim()) ||
        linkedProduct?.title_ar ||
        cleanCaption.slice(0, 60) ||
        store.name;

      const cleanCover = sanitizeSafeUrl(cover_url);
      const cleanPosterInput = sanitizeSafeUrl(poster_url);
      const cleanPoster =
        cleanCover ||
        cleanPosterInput ||
        linkedProduct?.images[0] ||
        store.logo_url ||
        '/src/assets/images/product_smart_watch_1795556958576.jpg';

      const video: ProductVideo = {
        id: crypto.randomUUID(),
        product_id: linkedProduct ? linkedProduct.id : null,
        store_id: store.id, // Always Official Store
        seller_id: store.owner_id, // Always Official Store owner (never employee personal ownership)
        author_name: store.name, // Public identity is ALWAYS BAZAROOO Official
        creator_id: null,
        employee_id: req.employeeProfile?.id || null,
        updated_by_employee_id: req.employeeProfile?.id || null,
        approval_status: publishDecision.approvalStatus,
        hashtags: cleanHashtags,
        media_kind: 'reel',
        title_ar: String(title_ar || fallbackTitle).trim(),
        title_fr: String(title_fr || title_ar || linkedProduct?.title_fr || fallbackTitle).trim(),
        title_en: String(title_en || title_ar || linkedProduct?.title_en || fallbackTitle).trim(),
        description_ar: cleanCaption,
        description_fr: typeof description_fr === 'string' && description_fr.trim() ? description_fr.trim() : cleanCaption,
        description_en: typeof description_en === 'string' && description_en.trim() ? description_en.trim() : cleanCaption,
        video_url: cleanVideoUrl,
        poster_url: cleanPoster,
        cover_url: cleanCover || cleanPoster,
        r2_key: typeof r2_key === 'string' && r2_key.trim() ? r2_key.trim() : null,
        stream_uid: cleanStreamUid,
        stream_status: typeof stream_status === 'string' && stream_status.trim() ? stream_status.trim() : null,
        playback_url: cleanPlaybackUrl,
        autoplay_default: autoplay_default !== undefined ? Boolean(autoplay_default) : true,
        sound_default: sound_default !== undefined ? Boolean(sound_default) : false,
        duration_seconds: 15,
        likes_count: 0,
        comments_count: 0,
        saves_count: 0,
        shares_count: 0,
        views_count: 0,
        affiliate_code: null,
        is_active: publishDecision.isActive,
        is_demo: false,
        created_at: ts,
        updated_at: ts,
      };

      db.product_videos.unshift(video);
      const auditAction =
        publishDecision.approvalStatus === 'draft'
          ? 'SAVE_OFFICIAL_REEL_DRAFT'
          : publishDecision.approvalStatus === 'pending_approval'
            ? 'SUBMIT_OFFICIAL_REEL_FOR_APPROVAL'
            : 'PUBLISH_OFFICIAL_REEL';
      recordActorAudit(db, req, auditAction, 'reel', video.id, {
        store_id: store.id,
        product_id: video.product_id,
        approval_status: video.approval_status,
      });
      saveDb(db);
      res.status(201).json({
        reel: {
          ...video,
          product: linkedProduct,
        },
      });
    }
  );

  router.put(
    '/employee/reels/:id',
    ...requireOfficialTeam('publish_reels', 'manage_reels', 'manage_official_store'),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const store = getOfficialStore(db);
      const video = db.product_videos.find((v) => v.id === req.params.id && v.store_id === store.id);
      if (!video) {
        res.status(404).json({ error: 'Official store Reel not found' });
        return;
      }

      const body = req.body || {};
      if (typeof body.title_ar === 'string' && body.title_ar.trim()) {
        video.title_ar = body.title_ar.trim();
        video.title_fr = typeof body.title_fr === 'string' && body.title_fr.trim() ? body.title_fr.trim() : video.title_ar;
        video.title_en = typeof body.title_en === 'string' && body.title_en.trim() ? body.title_en.trim() : video.title_ar;
      }
      if (typeof body.caption === 'string') {
        video.description_ar = body.caption.trim();
        video.description_fr = body.caption.trim();
        video.description_en = body.caption.trim();
      }
      if (typeof body.description_ar === 'string') video.description_ar = body.description_ar.trim();
      if (typeof body.description_fr === 'string') video.description_fr = body.description_fr.trim();
      if (typeof body.description_en === 'string') video.description_en = body.description_en.trim();
      if (body.hashtags !== undefined) video.hashtags = normalizeHashtags(body.hashtags);

      if (body.product_id === null || body.product_id === '') {
        // Only detach product association; never delete product or Reel
        video.product_id = null;
      } else if (typeof body.product_id === 'string' && body.product_id.trim()) {
        const prod = db.products.find(
          (p) => p.id === body.product_id.trim() && p.store_id === store.id && !p.is_archived
        );
        if (!prod) {
          res.status(404).json({ error: 'Selected product was not found in BAZAROOO Official Store' });
          return;
        }
        video.product_id = prod.id;
      }

      if (body.publish_now === true || body.save_as_draft === true) {
        const decision = canEmployeePublishDirectly({
          user: req.authUser,
          employeeRecord: req.employeeProfile,
          mediaKind: 'reel',
          saveAsDraft: Boolean(body.save_as_draft),
        });
        video.approval_status = decision.approvalStatus;
        video.is_active = decision.isActive;
      }

      video.author_name = store.name;
      video.seller_id = store.owner_id;
      video.updated_by_employee_id = req.employeeProfile?.id || video.updated_by_employee_id || null;
      video.updated_at = new Date().toISOString();

      recordActorAudit(
        db,
        req,
        body.product_id === null || body.product_id === '' ? 'UNLINK_OFFICIAL_REEL_PRODUCT' : 'UPDATE_OFFICIAL_REEL',
        'reel',
        video.id,
        { product_id: video.product_id, approval_status: video.approval_status }
      );
      saveDb(db);
      res.json({
        reel: {
          ...video,
          product: video.product_id ? db.products.find((p) => p.id === video.product_id) || null : null,
        },
      });
    }
  );

  // Official Store Stories
  router.post(
    '/employee/stories',
    ...requireOfficialTeam('publish_stories', 'manage_official_store'),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const store = getOfficialStore(db);
      const {
        media_type,
        media_url,
        r2_key,
        stream_uid,
        stream_status,
        playback_url,
        caption,
        product_id,
        save_as_draft,
      } = req.body || {};

      const cleanStoryMediaUrl = sanitizeSafeUrl(media_url);
      const cleanStoryPlaybackUrl = sanitizeSafeUrl(playback_url);
      if (!cleanStoryMediaUrl && !cleanStoryPlaybackUrl) {
        res.status(400).json({ error: 'Valid Story media URL or upload is required' });
        return;
      }

      let linkedProduct: Product | null = null;
      if (typeof product_id === 'string' && product_id.trim()) {
        linkedProduct =
          db.products.find(
            (p) => p.id === product_id.trim() && p.store_id === store.id && !p.is_archived
          ) || null;
        if (!linkedProduct) {
          res.status(404).json({ error: 'Selected product was not found in BAZAROOO Official Store' });
          return;
        }
      }

      const publishDecision = canEmployeePublishDirectly({
        user: req.authUser,
        employeeRecord: req.employeeProfile,
        mediaKind: 'story',
        saveAsDraft: Boolean(save_as_draft),
      });

      const ts = new Date().toISOString();
      const durationHours = db.platform_settings.story_duration_hours || 24;
      const story: Story = {
        id: crypto.randomUUID(),
        store_id: store.id,
        seller_id: store.owner_id,
        employee_id: req.employeeProfile?.id || null,
        updated_by_employee_id: req.employeeProfile?.id || null,
        approval_status: publishDecision.approvalStatus,
        media_type: media_type === 'video' ? 'video' : 'image',
        media_url: (cleanStoryMediaUrl || cleanStoryPlaybackUrl)!,
        r2_key: typeof r2_key === 'string' && r2_key.trim() ? r2_key.trim() : null,
        stream_uid: typeof stream_uid === 'string' && stream_uid.trim() ? stream_uid.trim() : null,
        stream_status: typeof stream_status === 'string' && stream_status.trim() ? stream_status.trim() : null,
        playback_url: cleanStoryPlaybackUrl,
        caption: typeof caption === 'string' ? caption.trim().slice(0, 240) : '',
        product_id: linkedProduct ? linkedProduct.id : null,
        duration_hours: durationHours,
        views_count: 0,
        expires_at: computeStoryExpiry(new Date(ts), durationHours),
        is_active: publishDecision.isActive,
        is_demo: false,
        created_at: ts,
        updated_at: ts,
      };
      db.stories.unshift(story);
      recordActorAudit(db, req, 'PUBLISH_OFFICIAL_STORY', 'story', story.id, {
        store_id: store.id,
        approval_status: story.approval_status,
      });
      saveDb(db);
      res.status(201).json({ story });
    }
  );

  // Official Store Orders
  router.get(
    '/employee/orders',
    ...requireOfficialTeam('view_orders', 'update_orders', 'manage_official_store', 'manage_support'),
    (_req: AuthedRequest, res) => {
      const db = getDb();
      const store = getOfficialStore(db);
      const orders = db.orders
        .filter((o) => o.store_id === store.id || o.is_official_store_order)
        .map((o) => ({
          ...o,
          items: o.items.map((it) => ({
            ...it,
            product: db.products.find((p) => p.id === it.product_id) || null,
          })),
        }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      res.json({ orders });
    }
  );

  router.patch(
    '/employee/orders/:id',
    ...requireOfficialTeam('update_orders', 'manage_official_store'),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const store = getOfficialStore(db);
      const order = db.orders.find(
        (o) => o.id === req.params.id && (o.store_id === store.id || o.is_official_store_order)
      );
      if (!order) {
        res.status(404).json({ error: 'Official store order not found' });
        return;
      }
      const nextStatus = req.body?.status;
      if (!['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'].includes(nextStatus)) {
        res.status(400).json({ error: 'Invalid order status' });
        return;
      }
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
            res.status(400).json({ error: 'Insufficient stock for order status change', code: 'INSUFFICIENT_STOCK' });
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
            if (trans.delta < 0) {
              notifyOfficialStockLevel(db, store, prod);
            }
          }
        }
      }
      order.stock_deducted = nextDeducted;
      order.status = nextStatus;
      order.updated_at = ts;

      if (order.customer_id) {
        addNotification(db, {
          userId: order.customer_id,
          title_ar: `تحديث حالة طلبك من ${store.name}`,
          title_fr: `Mise à jour commande ${store.name}`,
          title_en: `Order update from ${store.name}`,
          body_ar: `تم تحديث حالة طلبك #${order.id.slice(0, 8)} إلى: ${nextStatus}.`,
          body_fr: `Statut de votre commande #${order.id.slice(0, 8)} : ${nextStatus}.`,
          body_en: `Your order #${order.id.slice(0, 8)} status is now: ${nextStatus}.`,
          type: 'order_status',
          is_demo: order.is_demo,
        });
      }

      recordActorAudit(db, req, 'UPDATE_OFFICIAL_ORDER_STATUS', 'order', order.id, {
        status: nextStatus,
        employee_id: req.employeeProfile?.id || null,
      });
      saveDb(db);
      res.json({ order });
    }
  );

  // Official Store Support Inquiries (View, Reply, Escalate to Admin)
  router.get(
    '/employee/inquiries',
    ...requireOfficialTeam('manage_support', 'manage_official_store'),
    (_req: AuthedRequest, res) => {
      const db = getDb();
      const store = getOfficialStore(db);
      const inquiries = (db.store_inquiries || [])
        .filter((iq) => iq.store_id === store.id)
        .map((iq) => ({
          ...iq,
          product: iq.product_id ? db.products.find((p) => p.id === iq.product_id) || null : null,
        }))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      res.json({ inquiries });
    }
  );

  router.post(
    '/employee/inquiries/:id/reply',
    ...requireOfficialTeam('manage_support', 'manage_official_store'),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const store = getOfficialStore(db);
      const inquiry = (db.store_inquiries || []).find(
        (iq) => iq.id === req.params.id && iq.store_id === store.id
      );
      if (!inquiry) {
        res.status(404).json({ error: 'Inquiry not found' });
        return;
      }
      const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
      if (!message) {
        res.status(400).json({ error: 'Reply message is required' });
        return;
      }
      const ts = new Date().toISOString();
      inquiry.replies.push({
        id: crypto.randomUUID(),
        author_id: req.authUser!.id,
        author_name: store.name,
        author_role: isAdminUser(req.authUser) ? 'ADMIN' : 'EMPLOYEE',
        message: message.slice(0, 1500),
        created_at: ts,
      });
      if (inquiry.status === 'open') {
        inquiry.status = 'replied';
      }
      if (req.body?.resolve === true) {
        inquiry.status = 'resolved';
      }
      inquiry.updated_at = ts;

      if (inquiry.customer_id) {
        addNotification(db, {
          userId: inquiry.customer_id,
          title_ar: `رد جديد من فريق ${store.name}`,
          title_fr: `Réponse du support ${store.name}`,
          title_en: `Reply from ${store.name} Support`,
          body_ar: message.slice(0, 140),
          body_fr: message.slice(0, 140),
          body_en: message.slice(0, 140),
          type: 'support_reply',
          is_demo: false,
        });
      }

      recordActorAudit(db, req, 'REPLY_OFFICIAL_INQUIRY', 'inquiry', inquiry.id, {
        status: inquiry.status,
      });
      saveDb(db);
      res.json({ inquiry });
    }
  );

  router.post(
    '/employee/inquiries/:id/escalate',
    ...requireOfficialTeam('manage_support', 'manage_official_store'),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const store = getOfficialStore(db);
      const inquiry = (db.store_inquiries || []).find(
        (iq) => iq.id === req.params.id && iq.store_id === store.id
      );
      if (!inquiry) {
        res.status(404).json({ error: 'Inquiry not found' });
        return;
      }
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
      if (!reason) {
        res.status(400).json({ error: 'Escalation reason is required' });
        return;
      }
      const ts = new Date().toISOString();
      inquiry.escalated_to_admin = true;
      inquiry.escalation_reason = reason.slice(0, 500);
      inquiry.escalated_by_employee_id = req.employeeProfile?.id || null;
      inquiry.escalated_at = ts;
      inquiry.status = 'escalated';
      inquiry.updated_at = ts;

      for (const admin of db.profiles.filter((p) => isAdminUser(p) && !p.is_demo)) {
        addNotification(db, {
          userId: admin.id,
          title_ar: 'تصعيد استفسار عميل من فريق المتجر الرسمي',
          title_fr: 'Escalade client depuis la Boutique Officielle',
          title_en: 'Customer Inquiry Escalated to Admin',
          body_ar: `${inquiry.subject}: ${reason.slice(0, 120)}`,
          body_fr: `${inquiry.subject}: ${reason.slice(0, 120)}`,
          body_en: `${inquiry.subject}: ${reason.slice(0, 120)}`,
          type: 'inquiry_escalation',
          is_demo: false,
        });
      }

      recordActorAudit(db, req, 'ESCALATE_INQUIRY_TO_ADMIN', 'inquiry', inquiry.id, {
        reason: inquiry.escalation_reason,
      });
      saveDb(db);
      res.json({ inquiry });
    }
  );

  // Employee Tasks (view own tasks + update execution progress)
  router.patch('/employee/tasks/:id', ...requireOfficialTeam(), (req: AuthedRequest, res) => {
    const db = getDb();
    const task = (db.employee_tasks || []).find((t) => t.id === req.params.id);
    if (!task) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    const isAdmin = isAdminUser(req.authUser);
    if (!isAdmin && (!req.employeeProfile || task.employee_id !== req.employeeProfile.id)) {
      res.status(403).json({ error: 'Forbidden: task belongs to another employee' });
      return;
    }
    const nextStatus = req.body?.status as EmployeeTaskStatus | undefined;
    if (nextStatus) {
      if (!['pending', 'in_progress', 'submitted_for_review', 'completed', 'cancelled'].includes(nextStatus)) {
        res.status(400).json({ error: 'Invalid task status' });
        return;
      }
      if (!canTransitionEmployeeTaskStatus(task.status, nextStatus, isAdmin)) {
        res.status(403).json({ error: 'Invalid task status transition' });
        return;
      }
      task.status = nextStatus;
      if (nextStatus === 'completed') {
        task.completed_at = new Date().toISOString();
      }
    }
    if (typeof req.body?.employee_note === 'string') {
      task.employee_note = req.body.employee_note.trim().slice(0, 600);
    }
    task.updated_at = new Date().toISOString();

    recordActorAudit(db, req, 'UPDATE_EMPLOYEE_TASK_STATUS', 'task', task.id, {
      status: task.status,
    });
    saveDb(db);
    res.json({ task });
  });

  // Read-only immutable employee activity endpoint (no edit or delete endpoints exist)
  router.get('/employee/activity', ...requireOfficialTeam(), (req: AuthedRequest, res) => {
    const db = getDb();
    const empId = req.employeeProfile?.id;
    const logs = empId
      ? (db.employee_activity_logs || []).filter((l) => l.employee_id === empId).slice(0, 100)
      : [];
    res.json({ activityLogs: logs });
  });

  // ---------------- CUSTOMER PUBLIC OFFICIAL STORE INQUIRIES ----------------
  router.post('/official-store/inquiries', (req: AuthedRequest, res) => {
    const db = getDb();
    const store = getOfficialStore(db);
    const { subject, message, customer_name, customer_email, customer_phone, product_id, order_id } =
      req.body || {};

    const cleanSubject = typeof subject === 'string' ? subject.trim() : '';
    const cleanMessage = typeof message === 'string' ? message.trim() : '';
    const cleanName =
      typeof customer_name === 'string' && customer_name.trim()
        ? customer_name.trim()
        : req.authUser?.full_name || '';

    if (!cleanSubject || !cleanMessage || !cleanName) {
      res.status(400).json({ error: 'Name, subject, and message are required' });
      return;
    }

    const ts = new Date().toISOString();
    const inquiry: CustomerInquiry = {
      id: crypto.randomUUID(),
      store_id: store.id,
      product_id: typeof product_id === 'string' && product_id.trim() ? product_id.trim() : null,
      order_id: typeof order_id === 'string' && order_id.trim() ? order_id.trim() : null,
      customer_id: req.authUser?.id || null,
      customer_name: cleanName.slice(0, 100),
      customer_email:
        typeof customer_email === 'string' && customer_email.trim()
          ? customer_email.trim()
          : req.authUser?.email || '',
      customer_phone:
        typeof customer_phone === 'string' && customer_phone.trim()
          ? customer_phone.trim()
          : req.authUser?.phone || '',
      subject: cleanSubject.slice(0, 160),
      message: cleanMessage.slice(0, 2000),
      status: 'open',
      assigned_employee_id: null,
      escalated_to_admin: false,
      replies: [],
      created_at: ts,
      updated_at: ts,
    };
    db.store_inquiries.unshift(inquiry);
    saveDb(db);
    res.status(201).json({ inquiry });
  });

  router.get('/official-store/my-inquiries', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const inquiries = (db.store_inquiries || [])
      .filter((iq) => iq.customer_id === req.authUser!.id)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    res.json({ inquiries });
  });

  // ---------------- ADMIN: TEAM PROFILE, TASKS, CONTENT QUEUE & ESCALATIONS ----------------
  router.get('/admin/employees/:id/profile', requireSuperAdmin, (req, res) => {
    const db = getDb();
    const employee = db.employees.find((e) => e.id === req.params.id);
    if (!employee) {
      res.status(404).json({ error: 'Employee not found' });
      return;
    }
    const store = getOfficialStore(db);
    const invitations = (db.employee_invitations || [])
      .filter((i) => i.employee_id === employee.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const tasks = (db.employee_tasks || [])
      .filter((t) => t.employee_id === employee.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const activityLogs = (db.employee_activity_logs || [])
      .filter((l) => l.employee_id === employee.id)
      .slice(0, 120);

    const authoredProducts = db.products.filter(
      (p) => p.store_id === store.id && p.created_by_employee_id === employee.id
    ).length;
    const authoredReels = db.product_videos.filter(
      (v) => v.store_id === store.id && v.employee_id === employee.id
    ).length;
    const authoredStories = (db.stories || []).filter(
      (s) => s.store_id === store.id && s.employee_id === employee.id
    ).length;

    res.json({
      employee,
      invitations,
      tasks,
      activityLogs,
      authoredCounts: {
        products: authoredProducts,
        reels: authoredReels,
        stories: authoredStories,
      },
    });
  });

  router.get('/admin/employee-tasks', requireSuperAdmin, (_req, res) => {
    const db = getDb();
    const tasks = (db.employee_tasks || [])
      .map((t) => ({
        ...t,
        employee: db.employees.find((e) => e.id === t.employee_id) || null,
      }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    res.json({ tasks });
  });

  router.post('/admin/employee-tasks', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const { employee_id, title, description, priority, due_date } = req.body || {};
    const emp = db.employees.find((e) => e.id === employee_id);
    if (!emp) {
      res.status(404).json({ error: 'Employee not found' });
      return;
    }
    if (!title || typeof title !== 'string' || !title.trim()) {
      res.status(400).json({ error: 'Task title is required' });
      return;
    }
    const validPriority: EmployeeTaskPriority = ['low', 'medium', 'high', 'urgent'].includes(priority)
      ? priority
      : 'medium';
    const ts = new Date().toISOString();
    const task: EmployeeTask = {
      id: crypto.randomUUID(),
      employee_id: emp.id,
      store_id: OFFICIAL_STORE_ID,
      title: title.trim().slice(0, 160),
      description: typeof description === 'string' ? description.trim().slice(0, 1000) : '',
      priority: validPriority,
      status: 'pending',
      due_date: typeof due_date === 'string' && due_date.trim() ? due_date.trim() : null,
      assigned_by: req.authUser!.id,
      created_at: ts,
      updated_at: ts,
    };
    db.employee_tasks.unshift(task);
    if (!emp.assigned_tasks.includes(task.title)) {
      emp.assigned_tasks.push(task.title);
    }

    if (emp.user_id) {
      addNotification(db, {
        userId: emp.user_id,
        title_ar: 'مهمة جديدة في فريق BAZAROOO الرسمي',
        title_fr: 'Nouvelle tâche assignée',
        title_en: 'New Official Store Task Assigned',
        body_ar: task.title,
        body_fr: task.title,
        body_en: task.title,
        type: 'employee_task',
        is_demo: false,
      });
    }

    recordActorAudit(db, req, 'ASSIGN_EMPLOYEE_TASK', 'task', task.id, {
      employee_id: emp.id,
      title: task.title,
    });
    saveDb(db);
    res.status(201).json({ task });
  });

  router.patch('/admin/employee-tasks/:id', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const task = (db.employee_tasks || []).find((t) => t.id === req.params.id);
    if (!task) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    const { employee_id, title, description, priority, status, admin_feedback, due_date } = req.body || {};
    if (typeof employee_id === 'string' && db.employees.some((e) => e.id === employee_id)) {
      task.employee_id = employee_id;
    }
    if (typeof title === 'string' && title.trim()) task.title = title.trim().slice(0, 160);
    if (typeof description === 'string') task.description = description.trim().slice(0, 1000);
    if (['low', 'medium', 'high', 'urgent'].includes(priority)) task.priority = priority;
    if (['pending', 'in_progress', 'submitted_for_review', 'completed', 'cancelled'].includes(status)) {
      task.status = status;
      task.completed_at = status === 'completed' ? new Date().toISOString() : null;
    }
    if (typeof admin_feedback === 'string') task.admin_feedback = admin_feedback.trim().slice(0, 600);
    if (due_date !== undefined) task.due_date = due_date || null;
    task.updated_at = new Date().toISOString();

    recordActorAudit(db, req, 'UPDATE_EMPLOYEE_TASK_ADMIN', 'task', task.id, { status: task.status });
    saveDb(db);
    res.json({ task });
  });

  router.delete('/admin/employee-tasks/:id', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const idx = (db.employee_tasks || []).findIndex((t) => t.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    const [removed] = db.employee_tasks.splice(idx, 1);
    recordActorAudit(db, req, 'DELETE_EMPLOYEE_TASK', 'task', removed.id);
    saveDb(db);
    res.json({ ok: true });
  });

  // Admin Content Approval Queue for Official Store Employee Reels & Stories
  router.get('/admin/official-store/content-queue', requireSuperAdmin, (_req, res) => {
    const db = getDb();
    const store = getOfficialStore(db);
    const reels = db.product_videos
      .filter((v) => v.store_id === store.id && (v.employee_id || v.approval_status !== undefined))
      .map((v) => ({
        ...v,
        employee: v.employee_id ? db.employees.find((e) => e.id === v.employee_id) || null : null,
        product: v.product_id ? db.products.find((p) => p.id === v.product_id) || null : null,
      }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const stories = (db.stories || [])
      .filter((s) => s.store_id === store.id && (s.employee_id || s.approval_status !== undefined))
      .map((s) => ({
        ...s,
        employee: s.employee_id ? db.employees.find((e) => e.id === s.employee_id) || null : null,
        product: s.product_id ? db.products.find((p) => p.id === s.product_id) || null : null,
      }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    res.json({ reels, stories });
  });

  router.patch('/admin/official-store/content-queue/:kind/:id', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const { kind, id } = req.params;
    const action = req.body?.action;
    const reason = typeof req.body?.rejection_reason === 'string' ? req.body.rejection_reason.trim() : '';
    const ts = new Date().toISOString();

    if (kind === 'reel') {
      const reel = db.product_videos.find((v) => v.id === id && v.store_id === OFFICIAL_STORE_ID);
      if (!reel) {
        res.status(404).json({ error: 'Official store reel not found' });
        return;
      }
      if (action === 'approve') {
        reel.approval_status = 'published';
        reel.is_active = true;
        reel.rejection_reason = null;
        reel.approved_by = req.authUser!.id;
        reel.approved_at = ts;
      } else if (action === 'reject') {
        reel.approval_status = 'draft';
        reel.is_active = false;
        reel.rejection_reason = reason || 'Returned for edits';
      } else {
        res.status(400).json({ error: 'Action must be approve or reject' });
        return;
      }
      reel.updated_at = ts;
      recordActorAudit(db, req, `CONTENT_QUEUE_${action.toUpperCase()}`, 'reel', reel.id);
      saveDb(db);
      res.json({ reel });
      return;
    }

    if (kind === 'story') {
      const story = (db.stories || []).find((s) => s.id === id && s.store_id === OFFICIAL_STORE_ID);
      if (!story) {
        res.status(404).json({ error: 'Official store story not found' });
        return;
      }
      if (action === 'approve') {
        story.approval_status = 'published';
        story.is_active = true;
        story.rejection_reason = null;
        story.approved_by = req.authUser!.id;
        story.approved_at = ts;
      } else if (action === 'reject') {
        story.approval_status = 'draft';
        story.is_active = false;
        story.rejection_reason = reason || 'Returned for edits';
      } else {
        res.status(400).json({ error: 'Action must be approve or reject' });
        return;
      }
      story.updated_at = ts;
      recordActorAudit(db, req, `CONTENT_QUEUE_${action.toUpperCase()}`, 'story', story.id);
      saveDb(db);
      res.json({ story });
      return;
    }

    res.status(400).json({ error: 'Unsupported media kind' });
  });

  // Admin Support Inquiries & Escalation Resolution
  router.get('/admin/inquiries', requireSuperAdmin, (_req, res) => {
    const db = getDb();
    const inquiries = (db.store_inquiries || [])
      .map((iq) => ({
        ...iq,
        product: iq.product_id ? db.products.find((p) => p.id === iq.product_id) || null : null,
        escalated_by: iq.escalated_by_employee_id
          ? db.employees.find((e) => e.id === iq.escalated_by_employee_id) || null
          : null,
      }))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    res.json({ inquiries });
  });

  router.patch('/admin/inquiries/:id', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const inquiry = (db.store_inquiries || []).find((iq) => iq.id === req.params.id);
    if (!inquiry) {
      res.status(404).json({ error: 'Inquiry not found' });
      return;
    }
    const ts = new Date().toISOString();
    if (typeof req.body?.reply === 'string' && req.body.reply.trim()) {
      inquiry.replies.push({
        id: crypto.randomUUID(),
        author_id: req.authUser!.id,
        author_name: 'BAZAROOO Administration',
        author_role: 'ADMIN',
        message: req.body.reply.trim().slice(0, 1500),
        created_at: ts,
      });
    }
    if (['open', 'replied', 'escalated', 'resolved'].includes(req.body?.status)) {
      inquiry.status = req.body.status;
    } else if (typeof req.body?.reply === 'string' && req.body.reply.trim()) {
      inquiry.status = 'resolved';
    }
    inquiry.updated_at = ts;
    recordActorAudit(db, req, 'ADMIN_UPDATE_INQUIRY', 'inquiry', inquiry.id, { status: inquiry.status });
    saveDb(db);
    res.json({ inquiry });
  });
}
