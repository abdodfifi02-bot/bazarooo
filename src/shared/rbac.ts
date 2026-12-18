import type {
  CanonicalUserRole,
  ContentApprovalStatus,
  EmployeePermission,
  EmployeeProfile,
  EmployeeRoleDefinition,
  EmployeeRolePreset,
  EmployeeTaskStatus,
  FeaturedProduct,
  Product,
  ProductVideo,
  Profile,
  Store,
  Story,
  UserRole,
} from './types';

export const OFFICIAL_STORE_ID = 'store-bazarooo-official';

export const ALL_EMPLOYEE_PERMISSIONS: EmployeePermission[] = [
  'view_stores',
  'approve_stores',
  'view_products',
  'manage_products',
  'view_orders',
  'update_orders',
  'view_affiliates',
  'manage_affiliates',
  'view_commissions',
  'approve_commissions',
  'view_payments',
  'review_bank_transfers',
  'approve_withdrawals',
  'manage_categories',
  'manage_listings',
  'view_reports',
  'manage_notifications',
  'manage_featured',
  'manage_official_store',
  'publish_reels',
  'publish_stories',
  'manage_reels',
  'manage_support',
  'manage_store_info',
];

export const OFFICIAL_STORE_TEAM_PERMISSIONS: EmployeePermission[] = [
  'manage_official_store',
  'manage_store_info',
  'view_products',
  'manage_products',
  'manage_categories',
  'manage_featured',
  'publish_reels',
  'manage_reels',
  'publish_stories',
  'view_orders',
  'update_orders',
  'manage_support',
  'view_reports',
  'manage_notifications',
];

export const EMPLOYEE_PERMISSION_LABELS: Record<
  EmployeePermission,
  { ar: string; fr: string; en: string }
> = {
  view_stores: { ar: 'عرض المتاجر', fr: 'Voir les boutiques', en: 'View Stores' },
  approve_stores: { ar: 'توثيق وإدارة المتاجر', fr: 'Valider les boutiques', en: 'Approve & Manage Stores' },
  view_products: { ar: 'عرض المنتجات', fr: 'Voir les produits', en: 'View Products' },
  manage_products: { ar: 'إدارة المنتجات والمخزون', fr: 'Gérer les produits et stocks', en: 'Manage Products & Inventory' },
  view_orders: { ar: 'عرض الطلبات', fr: 'Voir les commandes', en: 'View Orders' },
  update_orders: { ar: 'تحديث حالات الطلبات', fr: 'Mettre à jour commandes', en: 'Update Orders' },
  view_affiliates: { ar: 'عرض المسوقين', fr: 'Voir les affiliés', en: 'View Affiliates' },
  manage_affiliates: { ar: 'قبول وإدارة المسوقين', fr: 'Gérer les affiliés', en: 'Manage Affiliates' },
  view_commissions: { ar: 'عرض العمولات', fr: 'Voir les commissions', en: 'View Commissions' },
  approve_commissions: { ar: 'مراجعة واعتماد العمولات', fr: 'Valider commissions', en: 'Approve Commissions' },
  view_payments: { ar: 'عرض المدفوعات', fr: 'Voir les paiements', en: 'View Payments' },
  review_bank_transfers: { ar: 'مراجعة التحويلات البنكية', fr: 'Vérifier virements', en: 'Review Bank Transfers' },
  approve_withdrawals: { ar: 'معالجة طلبات السحب', fr: 'Traiter retraits', en: 'Approve Withdrawals' },
  manage_categories: { ar: 'إدارة الفئات', fr: 'Gérer catégories', en: 'Manage Categories' },
  manage_listings: { ar: 'إدارة العقارات والسيارات', fr: 'Gérer Immobilier & Auto', en: 'Manage Real Estate & Auto' },
  view_reports: { ar: 'عرض وإدارة البلاغات', fr: 'Gérer signalements', en: 'View Reports' },
  manage_notifications: { ar: 'إرسال الإشعارات', fr: 'Gérer notifications', en: 'Manage Notifications' },
  manage_featured: { ar: 'إدارة المنتجات المختارة', fr: 'Produits sélectionnés', en: 'Manage Featured Products' },
  manage_official_store: { ar: 'إدارة متجر BAZAROOO الرسمي', fr: 'Boutique officielle', en: 'Manage Official Store' },
  publish_reels: { ar: 'نشر فيديوهات Reels الرسمية', fr: 'Publier Reels officiels', en: 'Publish Official Reels' },
  publish_stories: { ar: 'نشر قصص Stories الرسمية', fr: 'Publier Stories officielles', en: 'Publish Official Stories' },
  manage_reels: { ar: 'تعديل وربط منتجات Reels', fr: 'Gérer Reels & produits liés', en: 'Manage Reels & Product Links' },
  manage_support: { ar: 'دعم العملاء والتصعيد للإدارة', fr: 'Support client & escalade', en: 'Customer Support & Escalation' },
  manage_store_info: { ar: 'تحديث بيانات وسياسات المتجر الرسمي', fr: 'Infos & politiques boutique', en: 'Manage Official Store Info' },
};

export const EMPLOYEE_ROLE_PRESET_PERMISSIONS: Record<
  EmployeeRolePreset,
  {
    name_ar: string;
    name_fr: string;
    name_en: string;
    description_ar: string;
    description_en: string;
    permissions: EmployeePermission[];
  }
> = {
  store_manager: {
    name_ar: 'مدير المتجر الرسمي',
    name_fr: 'Responsable Boutique Officielle',
    name_en: 'Store Manager',
    description_ar: 'إدارة شاملة للمتجر الرسمي والمنتجات والريلز والقصص والطلبات.',
    description_en: 'Manage Official Store info, products, inventory, Reels, Stories, and orders.',
    permissions: [
      'manage_official_store',
      'manage_store_info',
      'view_products',
      'manage_products',
      'manage_categories',
      'manage_featured',
      'publish_reels',
      'manage_reels',
      'publish_stories',
      'view_orders',
      'update_orders',
      'manage_support',
      'view_reports',
    ],
  },
  content_manager: {
    name_ar: 'مدير المحتوى والريلز',
    name_fr: 'Responsable Contenu & Reels',
    name_en: 'Content Manager',
    description_ar: 'نشر الريلز والقصص لمتجر BAZAROOO الرسمي وربط أو فك ربط المنتجات.',
    description_en: 'Publish Official Store Reels and Stories, edit captions, and link/unlink products.',
    permissions: [
      'publish_reels',
      'manage_reels',
      'publish_stories',
      'view_products',
    ],
  },
  product_manager: {
    name_ar: 'مدير المنتجات',
    name_fr: 'Responsable produits',
    name_en: 'Product Manager',
    description_ar: 'إضافة وتعديل منتجات المتجر الرسمي والصور والأسعار والمخزون والفئات.',
    description_en: 'Add/edit Official Store products, images, variants, categories, prices, and stock.',
    permissions: [
      'view_products',
      'manage_products',
      'manage_categories',
      'manage_featured',
      'view_reports',
    ],
  },
  order_manager: {
    name_ar: 'مدير الطلبات',
    name_fr: 'Responsable commandes',
    name_en: 'Orders Manager',
    description_ar: 'متابعة طلبات المتجر الرسمي وتحديث حالات التجهيز والشحن والتسليم.',
    description_en: 'View Official Store orders, update order statuses, and coordinate delivery.',
    permissions: ['view_orders', 'update_orders', 'manage_support', 'view_reports'],
  },
  affiliate_manager: {
    name_ar: 'مدير شبكة المسوقين',
    name_fr: 'Responsable affiliation',
    name_en: 'Affiliate Manager',
    description_ar: 'إدارة طلبات المسوقين ومراجعة العمولات وطلبات السحب.',
    description_en: 'Manage affiliate approvals, commissions, and withdrawal reviews.',
    permissions: [
      'view_affiliates',
      'manage_affiliates',
      'view_commissions',
      'approve_commissions',
      'approve_withdrawals',
    ],
  },
  finance_manager: {
    name_ar: 'المدير المالي',
    name_fr: 'Responsable financier',
    name_en: 'Finance Manager',
    description_ar: 'مراجعة التحويلات البنكية والمدفوعات واعتماد العمولات والسحوبات.',
    description_en: 'Audit payments, verify bank transfers, approve commissions, and process withdrawals.',
    permissions: [
      'view_payments',
      'review_bank_transfers',
      'view_commissions',
      'approve_commissions',
      'approve_withdrawals',
    ],
  },
  customer_support: {
    name_ar: 'دعم العملاء',
    name_fr: 'Support client',
    name_en: 'Customer Support',
    description_ar: 'متابعة استفسارات العملاء والرد عليها ومراجعة الطلبات وتصعيد المشاكل للإدارة.',
    description_en: 'Respond to customer inquiries, inspect authorized orders, and escalate issues to Admin.',
    permissions: ['manage_support', 'view_orders', 'view_stores', 'view_reports', 'manage_notifications'],
  },
  custom: {
    name_ar: 'صلاحيات مخصصة',
    name_fr: 'Personnalisé',
    name_en: 'Custom Role',
    description_ar: 'اختيار دقيق للصلاحيات لكل موظف.',
    description_en: 'Fine-grained custom permission set.',
    permissions: [],
  },
};

export function normalizeRole(role?: string | null): CanonicalUserRole {
  const upper = String(role || '').trim().toUpperCase();
  if (upper === 'SUPER_ADMIN' || upper === 'ADMIN') return 'SUPER_ADMIN';
  if (upper === 'EMPLOYEE') return 'EMPLOYEE';
  if (upper === 'MERCHANT') return 'MERCHANT';
  if (upper === 'SELLER') return 'SELLER';
  if (upper === 'AFFILIATE' || upper === 'CREATOR') return 'AFFILIATE';
  return 'CUSTOMER';
}

export function isSuperAdminRole(role?: string | null): boolean {
  return normalizeRole(role) === 'SUPER_ADMIN';
}

export function isMerchantRole(role?: string | null): boolean {
  const norm = normalizeRole(role);
  return norm === 'SELLER' || norm === 'MERCHANT';
}

export function isAffiliateRole(role?: string | null): boolean {
  return normalizeRole(role) === 'AFFILIATE';
}

export function isEmployeeRole(role?: string | null): boolean {
  return normalizeRole(role) === 'EMPLOYEE';
}

export function getUserRoles(
  user: Pick<Profile, 'role' | 'roles' | 'is_merchant' | 'is_admin'> | null | undefined
): CanonicalUserRole[] {
  if (!user) return [];
  const set = new Set<CanonicalUserRole>();
  set.add(normalizeRole(user.role));
  if (Array.isArray(user.roles)) {
    for (const r of user.roles) {
      set.add(normalizeRole(r));
    }
  }
  if (user.is_merchant) {
    set.add('MERCHANT');
  }
  if (user.is_admin) {
    set.add('SUPER_ADMIN');
  }
  return Array.from(set);
}

export function isMerchantUser(
  user: Pick<Profile, 'role' | 'roles' | 'is_merchant' | 'is_admin'> | null | undefined
): boolean {
  if (!user) return false;
  if (user.is_merchant) return true;
  return getUserRoles(user).some((r) => r === 'MERCHANT' || r === 'SELLER');
}

export function isAdminUser(
  user: Pick<Profile, 'role' | 'roles' | 'is_merchant' | 'is_admin'> | null | undefined
): boolean {
  if (!user) return false;
  if (user.is_admin) return true;
  return getUserRoles(user).includes('SUPER_ADMIN');
}

export function hasRole(
  user: Pick<Profile, 'role' | 'roles' | 'is_merchant' | 'is_admin'> | null | undefined,
  required: UserRole | CanonicalUserRole
): boolean {
  if (!user) return false;
  const target = normalizeRole(required);
  if (target === 'MERCHANT' || target === 'SELLER') {
    return isMerchantUser(user);
  }
  if (target === 'SUPER_ADMIN') {
    return isAdminUser(user);
  }
  return getUserRoles(user).includes(target);
}

export function isCustomerOnlyUser(
  user: Pick<Profile, 'role' | 'roles' | 'is_merchant' | 'is_admin'> | null | undefined
): boolean {
  if (!user) return false;
  const roles = getUserRoles(user);
  return roles.length > 0 && roles.every((r) => r === 'CUSTOMER');
}

export function sanitizeEmployeePermissions(input: unknown): EmployeePermission[] {
  if (!Array.isArray(input)) return [];
  const allowed = new Set<string>(ALL_EMPLOYEE_PERMISSIONS);
  const out = new Set<EmployeePermission>();
  for (const item of input) {
    if (typeof item === 'string' && allowed.has(item)) {
      out.add(item as EmployeePermission);
    }
  }
  return Array.from(out);
}

export function hasEmployeePermission(
  user: Pick<Profile, 'role' | 'roles' | 'is_merchant' | 'is_admin' | 'is_suspended'> | null | undefined,
  employeeRecord: Pick<EmployeeProfile, 'status' | 'permissions'> | null | undefined,
  requiredPermissions: EmployeePermission[]
): boolean {
  if (!user || user.is_suspended) return false;
  if (isAdminUser(user)) return true;
  if (!hasRole(user, 'EMPLOYEE')) return false;
  if (!employeeRecord || employeeRecord.status !== 'active') return false;
  if (requiredPermissions.length === 0) return true;
  const held = new Set(employeeRecord.permissions || []);
  return requiredPermissions.some((perm) => held.has(perm));
}

export function canActorModifyEmployee(params: {
  actor: Pick<Profile, 'id' | 'role' | 'roles' | 'is_merchant' | 'is_admin' | 'is_suspended'> | null | undefined;
  targetEmployee: Pick<EmployeeProfile, 'id' | 'user_id'>;
  requestedRolePromotion?: string | null;
}): { allowed: boolean; reason?: string } {
  const { actor, targetEmployee, requestedRolePromotion } = params;
  if (!actor || actor.is_suspended || !isAdminUser(actor)) {
    return { allowed: false, reason: 'Only ADMIN can manage employees' };
  }
  if (
    requestedRolePromotion &&
    normalizeRole(requestedRolePromotion) === 'SUPER_ADMIN'
  ) {
    return { allowed: false, reason: 'Cannot escalate employee to SUPER_ADMIN' };
  }
  if (targetEmployee.user_id && targetEmployee.user_id === actor.id) {
    return { allowed: false, reason: 'Cannot modify own employee permissions' };
  }
  return { allowed: true };
}

export function resolveProductStatus(
  product: Pick<Product, 'stock' | 'is_active' | 'status' | 'is_archived'>
): 'ACTIVE' | 'DRAFT' | 'OUT_OF_STOCK' | 'HIDDEN' {
  if (product.is_archived) return 'HIDDEN';
  if (product.status === 'DRAFT') return 'DRAFT';
  if (product.status === 'HIDDEN' || !product.is_active) return 'HIDDEN';
  if (!Number.isFinite(product.stock) || product.stock <= 0) return 'OUT_OF_STOCK';
  return 'ACTIVE';
}

export function applyProductStockUpdate(
  product: Pick<Product, 'stock' | 'is_active' | 'status' | 'auto_republish_on_restock'>,
  nextStockInput: number,
  options?: { forceActive?: boolean; explicitStatus?: Product['status'] }
): {
  stock: number;
  is_active: boolean;
  status: 'ACTIVE' | 'DRAFT' | 'OUT_OF_STOCK' | 'HIDDEN';
} {
  const prevStock = Number(product.stock || 0);
  const nextStock = Math.max(0, Math.floor(Number(nextStockInput) || 0));

  if (options?.explicitStatus === 'DRAFT') {
    return { stock: nextStock, is_active: false, status: 'DRAFT' };
  }
  if (options?.explicitStatus === 'HIDDEN') {
    return { stock: nextStock, is_active: false, status: 'HIDDEN' };
  }

  if (nextStock <= 0) {
    const keepHiddenOrDraft =
      product.status === 'DRAFT' ? 'DRAFT' : product.status === 'HIDDEN' ? 'HIDDEN' : 'OUT_OF_STOCK';
    return {
      stock: 0,
      is_active: false,
      status: keepHiddenOrDraft,
    };
  }

  // Restocking from 0 -> >0
  if (prevStock <= 0 && nextStock > 0) {
    if (options?.forceActive === true || options?.explicitStatus === 'ACTIVE') {
      return { stock: nextStock, is_active: true, status: 'ACTIVE' };
    }
    if (product.auto_republish_on_restock === false) {
      return {
        stock: nextStock,
        is_active: false,
        status: product.status === 'HIDDEN' ? 'HIDDEN' : 'DRAFT',
      };
    }
    // Auto-republish enabled (default): keep manually drafted/hidden products unpublished
    if (product.status === 'DRAFT' || product.status === 'HIDDEN') {
      return { stock: nextStock, is_active: false, status: product.status };
    }
    return { stock: nextStock, is_active: true, status: 'ACTIVE' };
  }

  // Stock stays > 0
  if (options?.forceActive === true || options?.explicitStatus === 'ACTIVE') {
    return { stock: nextStock, is_active: true, status: 'ACTIVE' };
  }
  const nextStatus = resolveProductStatus({
    stock: nextStock,
    is_active: product.is_active,
    status: product.status,
  });
  return {
    stock: nextStock,
    is_active: nextStatus === 'ACTIVE',
    status: nextStatus,
  };
}

export function isProductPubliclyVisible(
  product: Pick<Product, 'stock' | 'is_active' | 'status' | 'country_code' | 'available_countries'>,
  store: Pick<Store, 'is_active' | 'country_code'> | null | undefined,
  countryCode?: string | null
): boolean {
  if (!store || !store.is_active) return false;
  const effectiveStatus = resolveProductStatus(product);
  if (effectiveStatus !== 'ACTIVE') return false;

  if (countryCode && countryCode !== 'ALL') {
    const upperCountry = countryCode.toUpperCase();
    const list = (product.available_countries || [])
      .map((c) => String(c || '').trim().toUpperCase())
      .filter(Boolean);
    if (list.length > 0 && !list.includes('ALL') && !list.includes(upperCountry)) {
      return false;
    }
    if (list.length === 0 && product.country_code && product.country_code.toUpperCase() !== upperCountry) {
      return false;
    }
  }
  return true;
}

export function isFeaturedProductEligible(
  featured: FeaturedProduct,
  product: Product | undefined,
  store: Store | undefined,
  countryCode?: string | null,
  nowMs: number = Date.now()
): boolean {
  if (!featured.is_active) return false;
  if (!product || !store) return false;
  if (featured.starts_at) {
    const startMs = Date.parse(featured.starts_at);
    if (Number.isFinite(startMs) && nowMs < startMs) return false;
  }
  if (featured.ends_at) {
    const endMs = Date.parse(featured.ends_at);
    if (Number.isFinite(endMs) && nowMs > endMs) return false;
  }
  if (countryCode && countryCode !== 'ALL') {
    const upperCountry = countryCode.toUpperCase();
    const targets = (featured.target_countries || [])
      .map((c) => String(c || '').trim().toUpperCase())
      .filter(Boolean);
    if (targets.length > 0 && !targets.includes('ALL') && !targets.includes(upperCountry)) {
      return false;
    }
  }
  return isProductPubliclyVisible(product, store, countryCode);
}

export function buildDefaultEmployeeRoleDefinitions(nowIso: string): EmployeeRoleDefinition[] {
  return (
    Object.keys(EMPLOYEE_ROLE_PRESET_PERMISSIONS) as EmployeeRolePreset[]
  )
    .filter((code) => code !== 'custom')
    .map((code) => {
      const def = EMPLOYEE_ROLE_PRESET_PERMISSIONS[code];
      return {
        id: `role-${code}`,
        code,
        name_ar: def.name_ar,
        name_fr: def.name_fr,
        name_en: def.name_en,
        description_ar: def.description_ar,
        description_en: def.description_en,
        permissions: [...def.permissions],
        is_system: true,
        created_at: nowIso,
        updated_at: nowIso,
      };
    });
}

export function canAccessEmployeeWorkspace(
  user: Pick<Profile, 'role' | 'roles' | 'is_merchant' | 'is_admin' | 'is_suspended'> | null | undefined,
  employeeRecord: Pick<EmployeeProfile, 'status' | 'store_id'> | null | undefined
): boolean {
  if (!user || user.is_suspended) return false;
  if (!hasRole(user, 'EMPLOYEE')) return false;
  if (!employeeRecord || employeeRecord.status !== 'active') return false;
  if (employeeRecord.store_id && employeeRecord.store_id !== OFFICIAL_STORE_ID) return false;
  return true;
}

export function canEmployeePublishDirectly(params: {
  user: Pick<Profile, 'role' | 'roles' | 'is_merchant' | 'is_admin' | 'is_suspended'> | null | undefined;
  employeeRecord: Pick<EmployeeProfile, 'status' | 'permissions' | 'requires_content_approval'> | null | undefined;
  mediaKind: 'reel' | 'story';
  saveAsDraft?: boolean;
}): { approvalStatus: ContentApprovalStatus; isActive: boolean } {
  const { user, employeeRecord, mediaKind, saveAsDraft } = params;
  if (saveAsDraft) {
    return { approvalStatus: 'draft', isActive: false };
  }
  if (isAdminUser(user)) {
    return { approvalStatus: 'published', isActive: true };
  }
  if (employeeRecord?.requires_content_approval) {
    return { approvalStatus: 'pending_approval', isActive: false };
  }
  const requiredPerm: EmployeePermission[] =
    mediaKind === 'reel'
      ? ['publish_reels', 'manage_reels', 'manage_official_store']
      : ['publish_stories', 'manage_official_store'];
  if (hasEmployeePermission(user, employeeRecord, requiredPerm)) {
    return { approvalStatus: 'published', isActive: true };
  }
  return { approvalStatus: 'pending_approval', isActive: false };
}

export function isOfficialMediaPubliclyVisible(
  media: Pick<ProductVideo | Story, 'is_active' | 'approval_status'> & { is_suspended?: boolean }
): boolean {
  if (!media.is_active || media.is_suspended) return false;
  if (media.approval_status && media.approval_status !== 'published') return false;
  return true;
}

export function sanitizePublicReelPayload<T extends ProductVideo & { store?: Store | null }>(
  video: T,
  officialStore?: Store | null
): T {
  const isOfficial = video.store_id === OFFICIAL_STORE_ID || Boolean(video.store?.is_official);
  if (!isOfficial) return video;
  const resolvedStore = video.store || officialStore || null;
  const { employee_id: _empId, updated_by_employee_id: _updEmpId, ...rest } = video as T & {
    employee_id?: string | null;
    updated_by_employee_id?: string | null;
  };
  return {
    ...rest,
    store_id: OFFICIAL_STORE_ID,
    store: resolvedStore,
    author_name: resolvedStore?.name || 'BAZAROOO Official',
  } as T;
}

export function normalizeHashtags(input: unknown): string[] {
  const rawList = Array.isArray(input)
    ? input.map((v) => String(v || ''))
    : typeof input === 'string'
      ? input.split(/[\s,]+/)
      : [];
  const out = new Set<string>();
  for (const item of rawList) {
    const cleaned = item.trim().replace(/^#+/, '').slice(0, 40);
    if (cleaned) {
      out.add(`#${cleaned}`);
    }
  }
  return Array.from(out).slice(0, 12);
}

export function canTransitionEmployeeTaskStatus(
  current: EmployeeTaskStatus,
  next: EmployeeTaskStatus,
  actorIsAdmin: boolean
): boolean {
  if (current === next) return true;
  if (actorIsAdmin) return true;
  if (current === 'cancelled') return false;
  if (next === 'cancelled') return false;
  return ['in_progress', 'submitted_for_review', 'completed'].includes(next);
}

export function resolveProductEffectiveStock(
  product: Pick<Product, 'stock' | 'variants'>
): number {
  if (Array.isArray(product.variants) && product.variants.length > 0) {
    return product.variants.reduce((sum, v) => sum + Math.max(0, Number(v.stock || 0)), 0);
  }
  return Math.max(0, Math.floor(Number(product.stock || 0)));
}

