import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  Briefcase,
  CheckCircle2,
  ClipboardList,
  Film,
  Headphones,
  Link2,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  ShoppingCart,
  Sparkles,
  Store as StoreIcon,
  Unlink,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { getLocalizedText } from '../lib/i18n';
import {
  EMPLOYEE_PERMISSION_LABELS,
  hasRole,
  isAdminUser,
} from '../shared/rbac';
import { formatMoney } from '../shared/rules';
import type {
  Category,
  CustomerInquiry,
  EmployeeActivityLog,
  EmployeePermission,
  EmployeeProfile,
  EmployeeTask,
  OfficialStoreSettings,
  Order,
  Product,
  ProductVideo,
  Store,
  Story,
} from '../shared/types';
import { MediaUploadControl } from './MediaUploadControl';
import { ProductImage } from './ProductImage';

interface OfficialReelRow extends ProductVideo {
  product?: Product | null;
  employee_author?: string | null;
}

interface OfficialStoryRow extends Story {
  product?: Product | null;
}

interface OfficialInquiryRow extends CustomerInquiry {
  product?: Product | null;
}

interface WorkspaceData {
  employee: EmployeeProfile | null;
  permissions: Array<EmployeePermission | 'ALL'>;
  officialStore: Store;
  officialSettings: OfficialStoreSettings | null;
  categories: Category[];
  tasks: EmployeeTask[];
  recentActivity: EmployeeActivityLog[];
  kpis: {
    productsCount: number;
    archivedProductsCount: number;
    publishedReelsCount: number;
    draftReelsCount: number;
    pendingReelsCount: number;
    activeStoriesCount: number;
    ordersCount: number;
    pendingOrdersCount: number;
    openInquiriesCount: number;
    openTasksCount: number;
  };
  products?: Array<Product & { final_price_mad: number; category?: Category | null }>;
  reels?: OfficialReelRow[];
  stories?: OfficialStoryRow[];
  orders?: Order[];
  inquiries?: OfficialInquiryRow[];
}

type WorkspaceTab =
  | 'overview'
  | 'official_store'
  | 'products'
  | 'reels'
  | 'stories'
  | 'orders'
  | 'support'
  | 'tasks'
  | 'activity';

export function EmployeeDashboardView() {
  const { user, lang, t, bootstrap, navigate, pushToast, bumpDataVersion } = useApp();
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');

  // Official Store info state
  const [storeName, setStoreName] = useState('');
  const [storeDesc, setStoreDesc] = useState('');
  const [storeWhatsapp, setStoreWhatsapp] = useState('');
  const [storeEmail, setStoreEmail] = useState('');
  const [shipAr, setShipAr] = useState('');
  const [shipEn, setShipEn] = useState('');
  const [retAr, setRetAr] = useState('');
  const [retEn, setRetEn] = useState('');
  const [slaHours, setSlaHours] = useState('24');
  const [savingStore, setSavingStore] = useState(false);

  // Official Product form state
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [prodTitleAr, setProdTitleAr] = useState('');
  const [prodTitleEn, setProdTitleEn] = useState('');
  const [prodDescAr, setProdDescAr] = useState('');
  const [prodCategoryId, setProdCategoryId] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodDiscount, setProdDiscount] = useState('0');
  const [prodStock, setProdStock] = useState('15');
  const [prodSku, setProdSku] = useState('');
  const [prodSizesText, setProdSizesText] = useState('');
  const [prodColorsText, setProdColorsText] = useState('');
  const [prodImages, setProdImages] = useState<string[]>([]);
  const [prodImageUrlInput, setProdImageUrlInput] = useState('');
  const [showArchivedProducts, setShowArchivedProducts] = useState(false);
  const [savingProd, setSavingProd] = useState(false);

  // Official Reel Studio state
  const [reelTitle, setReelTitle] = useState('');
  const [reelCaption, setReelCaption] = useState('');
  const [reelHashtags, setReelHashtags] = useState('');
  const [reelVideoUrl, setReelVideoUrl] = useState('');
  const [reelPosterUrl, setReelPosterUrl] = useState('');
  const [reelR2Key, setReelR2Key] = useState<string | null>(null);
  const [reelStreamUid, setReelStreamUid] = useState<string | null>(null);
  const [reelPlaybackUrl, setReelPlaybackUrl] = useState<string | null>(null);
  const [reelProductId, setReelProductId] = useState('');
  const [reelStatusFilter, setReelStatusFilter] = useState<'all' | 'published' | 'pending_approval' | 'draft'>('all');
  const [editingReelId, setEditingReelId] = useState<string | null>(null);
  const [editingReelCaption, setEditingReelCaption] = useState('');
  const [editingReelHashtags, setEditingReelHashtags] = useState('');
  const [savingReel, setSavingReel] = useState(false);

  // Official Story Studio state
  const [storyMediaUrl, setStoryMediaUrl] = useState('');
  const [storyMediaType, setStoryMediaType] = useState<'image' | 'video'>('image');
  const [storyR2Key, setStoryR2Key] = useState<string | null>(null);
  const [storyStreamUid, setStoryStreamUid] = useState<string | null>(null);
  const [storyPlaybackUrl, setStoryPlaybackUrl] = useState<string | null>(null);
  const [storyCaption, setStoryCaption] = useState('');
  const [storyProductId, setStoryProductId] = useState('');
  const [savingStory, setSavingStory] = useState(false);

  // Support reply & escalation state
  const [supportReplyMap, setSupportReplyMap] = useState<Record<string, string>>({});
  const [escalateId, setEscalateId] = useState<string | null>(null);
  const [escalateReason, setEscalateReason] = useState('');

  // Task notes state
  const [taskNoteMap, setTaskNoteMap] = useState<Record<string, string>>({});

  const currencies = bootstrap?.currencies || [];
  const defaultCur = data?.officialStore?.currency_code || bootstrap?.settings?.default_currency || 'MAD';

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<WorkspaceData>('/api/employee/workspace');
      setData(res);
      if (res.officialStore) {
        setStoreName(res.officialStore.name || '');
        setStoreDesc(res.officialStore.description || '');
        setStoreWhatsapp(res.officialStore.whatsapp_phone || '');
        setStoreEmail(res.officialStore.contact_email || '');
      }
      if (res.officialSettings) {
        setSlaHours(String(res.officialSettings.dispatch_sla_hours || 24));
        setShipAr(res.officialSettings.shipping_policy_ar || '');
        setShipEn(res.officialSettings.shipping_policy_en || '');
        setRetAr(res.officialSettings.return_policy_ar || '');
        setRetEn(res.officialSettings.return_policy_en || '');
      }
      if (res.categories?.length) {
        setProdCategoryId((prev) => prev || res.categories[0].id);
      }
    } catch (err: any) {
      pushToast(err?.message || 'Failed to load Official Store workspace', 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    if (user && (hasRole(user, 'EMPLOYEE') || isAdminUser(user))) {
      loadWorkspace();
    } else {
      setLoading(false);
    }
  }, [user, loadWorkspace]);

  const activeOfficialProducts = useMemo(
    () => (data?.products || []).filter((p) => !p.is_archived),
    [data?.products]
  );

  const visibleProducts = useMemo(
    () =>
      (data?.products || []).filter((p) =>
        showArchivedProducts ? Boolean(p.is_archived) : !p.is_archived
      ),
    [data?.products, showArchivedProducts]
  );

  const filteredReels = useMemo(() => {
    const list = data?.reels || [];
    if (reelStatusFilter === 'all') return list;
    return list.filter((r) => (r.approval_status || 'published') === reelStatusFilter);
  }, [data?.reels, reelStatusFilter]);

  if (!user || (!hasRole(user, 'EMPLOYEE') && !isAdminUser(user))) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
        <Briefcase className="w-10 h-10 text-[#FF5A1F] mx-auto" />
        <h1 className="text-xl font-bold text-[#111111]">
          {lang === 'ar' ? 'مساحة فريق متجر BAZAROOO الرسمي' : 'BAZAROOO Official Store Workspace'}
        </h1>
        <p className="text-sm text-neutral-500">
          {lang === 'ar'
            ? 'هذه المساحة مخصصة لموظفي فريق متجر BAZAROOO الرسمي المفوضين فقط.'
            : 'This workspace is strictly restricted to authorized BAZAROOO Official Store employees.'}
        </p>
        <button
          type="button"
          onClick={() => navigate('auth')}
          className="px-5 py-2.5 rounded-xl bg-[#111111] text-white text-sm font-bold cursor-pointer"
        >
          {t.nav.login}
        </button>
      </div>
    );
  }

  const perms = new Set<string>(data?.permissions || []);
  const canAny = (...required: EmployeePermission[]) =>
    isAdminUser(user) || perms.has('ALL') || required.some((p) => perms.has(p));

  const tabs: Array<{ id: WorkspaceTab; label: string; visible: boolean }> = [
    { id: 'overview', label: lang === 'ar' ? 'نظرة عامة' : 'Overview', visible: true },
    {
      id: 'official_store',
      label: lang === 'ar' ? 'بيانات المتجر الرسمي' : 'Store Info',
      visible: canAny('manage_official_store', 'manage_store_info'),
    },
    {
      id: 'products',
      label: t.admin.products,
      visible: canAny('view_products', 'manage_products', 'manage_official_store'),
    },
    {
      id: 'reels',
      label: lang === 'ar' ? 'ريلز المتجر الرسمي' : 'Official Reels',
      visible: canAny('publish_reels', 'manage_reels', 'manage_official_store'),
    },
    {
      id: 'stories',
      label: lang === 'ar' ? 'القصص (Stories)' : 'Stories',
      visible: canAny('publish_stories', 'manage_official_store'),
    },
    {
      id: 'orders',
      label: t.admin.orders,
      visible: canAny('view_orders', 'update_orders', 'manage_official_store'),
    },
    {
      id: 'support',
      label: lang === 'ar' ? 'دعم العملاء' : 'Support',
      visible: canAny('manage_support', 'manage_official_store'),
    },
    { id: 'tasks', label: lang === 'ar' ? 'مهامي' : 'Tasks', visible: true },
    { id: 'activity', label: lang === 'ar' ? 'سجل نشاطي' : 'Activity Log', visible: true },
  ];

  const getMediaStatusLabel = (st: string) => {
    const map: Record<string, { ar: string; fr: string; en: string }> = {
      all: { ar: 'الكل', fr: 'Tous', en: 'All' },
      published: { ar: 'منشور', fr: 'Publié', en: 'Published' },
      pending_approval: { ar: 'بانتظار الموافقة', fr: 'En attente', en: 'Pending Approval' },
      draft: { ar: 'مسودة', fr: 'Brouillon', en: 'Draft' },
    };
    return map[st]?.[lang] || st;
  };

  const getInquiryStatusLabel = (st: string) => {
    const map: Record<string, { ar: string; fr: string; en: string }> = {
      open: { ar: 'مفتوح', fr: 'Ouvert', en: 'Open' },
      replied: { ar: 'تم الرد', fr: 'Répondu', en: 'Replied' },
      escalated: { ar: 'مصعّد للإدارة', fr: 'Escaladé', en: 'Escalated' },
      resolved: { ar: 'محلول', fr: 'Résolu', en: 'Resolved' },
      closed: { ar: 'مغلق', fr: 'Fermé', en: 'Closed' },
    };
    return map[st]?.[lang] || st;
  };

  const getTaskStatusLabel = (st: string) => {
    const map: Record<string, { ar: string; fr: string; en: string }> = {
      pending: { ar: 'قيد الانتظار', fr: 'En attente', en: 'Pending' },
      in_progress: { ar: 'قيد التنفيذ', fr: 'En cours', en: 'In Progress' },
      submitted_for_review: { ar: 'بانتظار المراجعة', fr: 'En révision', en: 'In Review' },
      completed: { ar: 'مكتملة', fr: 'Terminée', en: 'Completed' },
      cancelled: { ar: 'ملغاة', fr: 'Annulée', en: 'Cancelled' },
    };
    return map[st]?.[lang] || st;
  };

  const getPriorityLabel = (pr: string) => {
    const map: Record<string, { ar: string; fr: string; en: string }> = {
      low: { ar: 'منخفضة', fr: 'Basse', en: 'Low' },
      medium: { ar: 'متوسطة', fr: 'Moyenne', en: 'Medium' },
      high: { ar: 'عالية', fr: 'Haute', en: 'High' },
      urgent: { ar: 'عاجلة', fr: 'Urgente', en: 'Urgent' },
    };
    return map[pr]?.[lang] || pr;
  };

  const resetProductForm = () => {
    setEditingProdId(null);
    setProdTitleAr('');
    setProdTitleEn('');
    setProdDescAr('');
    setProdPrice('');
    setProdDiscount('0');
    setProdStock('15');
    setProdSku('');
    setProdSizesText('');
    setProdColorsText('');
    setProdImages([]);
    setProdImageUrlInput('');
  };

  const handleSaveOfficialStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingStore) return;
    setSavingStore(true);
    try {
      await apiFetch('/api/employee/official-store', {
        method: 'PUT',
        body: JSON.stringify({
          name: storeName,
          description: storeDesc,
          whatsapp_phone: storeWhatsapp,
          contact_email: storeEmail,
          dispatch_sla_hours: Number(slaHours) || 24,
          shipping_policy_ar: shipAr,
          shipping_policy_en: shipEn,
          return_policy_ar: retAr,
          return_policy_en: retEn,
        }),
      });
      pushToast(lang === 'ar' ? 'تم تحديث بيانات المتجر الرسمي' : 'Official store info updated', 'success');
      bumpDataVersion();
      await loadWorkspace();
    } catch (err: any) {
      pushToast(err?.message || 'Store update failed', 'error');
    } finally {
      setSavingStore(false);
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingProd) return;
    setSavingProd(true);
    try {
      const payload = {
        category_id: prodCategoryId || data?.categories[0]?.id,
        title_ar: prodTitleAr.trim(),
        title_en: prodTitleEn.trim() || prodTitleAr.trim(),
        description_ar: prodDescAr.trim(),
        price_mad: Number(prodPrice),
        discount_percent: Number(prodDiscount) || 0,
        stock: Number(prodStock) || 0,
        sku: prodSku.trim(),
        sizes: prodSizesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        colors: prodColorsText
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean),
        images: prodImages.length > 0 ? prodImages : undefined,
      };
      if (editingProdId) {
        await apiFetch(`/api/employee/products/${editingProdId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        pushToast(lang === 'ar' ? 'تم تحديث المنتج الرسمي' : 'Official product updated', 'success');
      } else {
        await apiFetch('/api/employee/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        pushToast(
          lang === 'ar' ? 'تمت إضافة المنتج إلى BAZAROOO Official' : 'Product added to BAZAROOO Official',
          'success'
        );
      }
      resetProductForm();
      bumpDataVersion();
      await loadWorkspace();
    } catch (err: any) {
      pushToast(err?.message || 'Failed to save product', 'error');
    } finally {
      setSavingProd(false);
    }
  };

  const handleQuickStockAdjust = async (product: Product, delta: number) => {
    const nextStock = Math.max(0, (product.stock || 0) + delta);
    try {
      await apiFetch(`/api/employee/products/${product.id}`, {
        method: 'PUT',
        body: JSON.stringify({ stock: nextStock }),
      });
      bumpDataVersion();
      await loadWorkspace();
    } catch (err: any) {
      pushToast(err?.message || 'Stock update failed', 'error');
    }
  };

  const handleToggleArchiveProduct = async (product: Product) => {
    try {
      await apiFetch(`/api/employee/products/${product.id}/archive`, {
        method: 'PATCH',
        body: JSON.stringify({ is_archived: !Boolean(product.is_archived) }),
      });
      pushToast(
        product.is_archived
          ? lang === 'ar'
            ? 'تمت استعادة المنتج'
            : 'Product restored'
          : lang === 'ar'
            ? 'تمت أرشفة المنتج وإخفاؤه بدون حذفه'
            : 'Product archived cleanly (no data deleted)',
        'success'
      );
      bumpDataVersion();
      await loadWorkspace();
    } catch (err: any) {
      pushToast(err?.message || 'Archive toggle failed', 'error');
    }
  };

  const handleCreateOfficialReel = async (saveAsDraft: boolean) => {
    if (savingReel) return;
    setSavingReel(true);
    try {
      const res = await apiFetch<{ reel: OfficialReelRow }>('/api/employee/reels', {
        method: 'POST',
        body: JSON.stringify({
          title_ar: reelTitle.trim() || undefined,
          caption: reelCaption.trim(),
          hashtags: reelHashtags,
          video_url: reelVideoUrl.trim() || undefined,
          poster_url: reelPosterUrl.trim() || undefined,
          r2_key: reelR2Key,
          stream_uid: reelStreamUid,
          playback_url: reelPlaybackUrl,
          product_id: reelProductId || null,
          save_as_draft: saveAsDraft,
        }),
      });
      const st = res.reel?.approval_status;
      pushToast(
        st === 'draft'
          ? lang === 'ar'
            ? 'تم حفظ الريل كمسودة'
            : 'Reel saved as draft'
          : st === 'pending_approval'
            ? lang === 'ar'
              ? 'تم إرسال الريل لمراجعة الإدارة'
              : 'Reel submitted for Admin approval'
            : lang === 'ar'
              ? 'تم نشر الريل على BAZAROOO Official'
              : 'Reel published to BAZAROOO Official',
        'success'
      );
      setReelTitle('');
      setReelCaption('');
      setReelHashtags('');
      setReelVideoUrl('');
      setReelPosterUrl('');
      setReelR2Key(null);
      setReelStreamUid(null);
      setReelPlaybackUrl(null);
      setReelProductId('');
      bumpDataVersion();
      await loadWorkspace();
    } catch (err: any) {
      pushToast(err?.message || 'Failed to publish Reel', 'error');
    } finally {
      setSavingReel(false);
    }
  };

  const handleUpdateReelProduct = async (reelId: string, nextProductId: string | null) => {
    try {
      await apiFetch(`/api/employee/reels/${reelId}`, {
        method: 'PUT',
        body: JSON.stringify({ product_id: nextProductId }),
      });
      pushToast(
        nextProductId === null
          ? lang === 'ar'
            ? 'تمت إزالة ربط المنتج مع بقاء الريل والمنتج سليمين'
            : 'Linked product removed cleanly'
          : lang === 'ar'
            ? 'تم تحديث المنتج المرتبط'
            : 'Linked product updated',
        'success'
      );
      bumpDataVersion();
      await loadWorkspace();
    } catch (err: any) {
      pushToast(err?.message || 'Failed to update Reel product link', 'error');
    }
  };

  const handleSaveReelEdits = async (reelId: string, publishNow = false) => {
    try {
      await apiFetch(`/api/employee/reels/${reelId}`, {
        method: 'PUT',
        body: JSON.stringify({
          caption: editingReelCaption,
          hashtags: editingReelHashtags,
          publish_now: publishNow,
        }),
      });
      setEditingReelId(null);
      pushToast(lang === 'ar' ? 'تم تحديث الريل الرسمي' : 'Official Reel updated', 'success');
      bumpDataVersion();
      await loadWorkspace();
    } catch (err: any) {
      pushToast(err?.message || 'Failed to update Reel', 'error');
    }
  };

  const handlePublishStory = async (saveAsDraft: boolean) => {
    if (savingStory) return;
    setSavingStory(true);
    try {
      await apiFetch('/api/employee/stories', {
        method: 'POST',
        body: JSON.stringify({
          media_type: storyMediaType,
          media_url: storyMediaUrl.trim(),
          r2_key: storyR2Key,
          stream_uid: storyStreamUid,
          playback_url: storyPlaybackUrl,
          caption: storyCaption.trim(),
          product_id: storyProductId || null,
          save_as_draft: saveAsDraft,
        }),
      });
      pushToast(
        saveAsDraft
          ? lang === 'ar'
            ? 'تم حفظ القصة كمسودة'
            : 'Story saved as draft'
          : lang === 'ar'
            ? 'تم نشر القصة على BAZAROOO Official'
            : 'Story published to BAZAROOO Official',
        'success'
      );
      setStoryMediaUrl('');
      setStoryR2Key(null);
      setStoryStreamUid(null);
      setStoryPlaybackUrl(null);
      setStoryCaption('');
      setStoryProductId('');
      bumpDataVersion();
      await loadWorkspace();
    } catch (err: any) {
      pushToast(err?.message || 'Story publish failed', 'error');
    } finally {
      setSavingStory(false);
    }
  };

  const handleOrderStatusChange = async (orderId: string, status: Order['status']) => {
    try {
      await apiFetch(`/api/employee/orders/${orderId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      pushToast(lang === 'ar' ? 'تم تحديث حالة الطلب الرسمي' : 'Official order status updated', 'success');
      await loadWorkspace();
    } catch (err: any) {
      pushToast(err?.message || 'Order update failed', 'error');
    }
  };

  const handleSupportReply = async (inquiryId: string, resolve = false) => {
    const message = (supportReplyMap[inquiryId] || '').trim();
    if (!message) return;
    try {
      await apiFetch(`/api/employee/inquiries/${inquiryId}/reply`, {
        method: 'POST',
        body: JSON.stringify({ message, resolve }),
      });
      setSupportReplyMap((prev) => ({ ...prev, [inquiryId]: '' }));
      pushToast(lang === 'ar' ? 'تم إرسال الرد باسم BAZAROOO Official' : 'Support reply sent', 'success');
      await loadWorkspace();
    } catch (err: any) {
      pushToast(err?.message || 'Reply failed', 'error');
    }
  };

  const handleEscalateInquiry = async (inquiryId: string) => {
    if (!escalateReason.trim()) return;
    try {
      await apiFetch(`/api/employee/inquiries/${inquiryId}/escalate`, {
        method: 'POST',
        body: JSON.stringify({ reason: escalateReason.trim() }),
      });
      setEscalateId(null);
      setEscalateReason('');
      pushToast(lang === 'ar' ? 'تم تصعيد الاستفسار إلى الإدارة' : 'Inquiry escalated to Admin', 'success');
      await loadWorkspace();
    } catch (err: any) {
      pushToast(err?.message || 'Escalation failed', 'error');
    }
  };

  const handleUpdateTaskStatus = async (
    taskId: string,
    status: EmployeeTask['status'],
    note?: string
  ) => {
    try {
      await apiFetch(`/api/employee/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, employee_note: note }),
      });
      pushToast(lang === 'ar' ? 'تم تحديث حالة المهمة' : 'Task status updated', 'success');
      await loadWorkspace();
    } catch (err: any) {
      pushToast(err?.message || 'Task update failed', 'error');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-6 py-8 pb-24 lg:pb-16 space-y-6">
      {/* Header scoped explicitly to BAZAROOO Official Store */}
      <div className="bg-[#111111] text-white rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#FF5A1F] text-white flex items-center justify-center shrink-0">
            <Briefcase className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-bold text-[#FF5A1F]">
              {data?.officialStore?.name || 'BAZAROOO Official'} ·{' '}
              {lang === 'ar' ? 'فريق المتجر الرسمي' : 'Official Store Team'}
            </p>
            <h1 className="text-xl md:text-2xl font-extrabold">{user.full_name}</h1>
            <p className="text-xs text-neutral-400">
              {data?.employee?.job_title || data?.employee?.preset_role || 'Staff'}
              {data?.employee?.requires_content_approval
                ? ` · ${lang === 'ar' ? 'النشر عبر موافقة الإدارة' : 'Approval Gate Active'}`
                : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isAdminUser(user) && (
            <button
              type="button"
              onClick={() => navigate('admin')}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold cursor-pointer"
            >
              {t.nav.admin}
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              data?.officialStore &&
              navigate('stores', { storeId: data.officialStore.slug || data.officialStore.id })
            }
            className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <StoreIcon className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'عرض المتجر الرسمي' : 'View Official Store'}</span>
          </button>
          <button
            type="button"
            onClick={loadWorkspace}
            className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'تحديث' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Ownership Guard Notice */}
      <div className="rounded-2xl border border-orange-200 bg-orange-50/70 px-4 py-3 flex items-center justify-between gap-3 text-xs text-[#111111]">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#FF5A1F] shrink-0" />
          <span>
            {lang === 'ar'
              ? 'جميع المنتجات والريلز والقصص والتحديثات التي تنشرها تنتمي حصرياً إلى متجر BAZAROOO الرسمي ولا ترتبط بحسابك الشخصي.'
              : 'All products, Reels, Stories, and updates you publish belong exclusively to BAZAROOO Official Store — never to your personal profile.'}
          </span>
        </div>
      </div>

      {/* Permission-gated Section Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {tabs
          .filter((tb) => tb.visible)
          .map((tb) => (
            <button
              key={tb.id}
              type="button"
              data-testid={`employee-tab-${tb.id}`}
              onClick={() => setActiveTab(tb.id)}
              className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                activeTab === tb.id
                  ? 'bg-[#111111] text-white'
                  : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-50'
              }`}
            >
              {tb.label}
            </button>
          ))}
      </div>

      {loading ? (
        <div className="p-12 text-center text-sm text-neutral-500">{t.common.loading}</div>
      ) : !data ? null : (
        <>
          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {canAny('view_products', 'manage_products', 'manage_official_store') && (
                  <div className="bg-white rounded-2xl border border-neutral-200 p-4">
                    <p className="text-xs text-neutral-500 flex items-center gap-1.5">
                      <Package className="w-3.5 h-3.5 text-[#FF5A1F]" />
                      <span>{lang === 'ar' ? 'منتجات المتجر الرسمي' : 'Official Products'}</span>
                    </p>
                    <p className="text-2xl font-extrabold font-mono-num mt-1">{data.kpis.productsCount}</p>
                  </div>
                )}
                {canAny('publish_reels', 'manage_reels', 'manage_official_store') && (
                  <div className="bg-white rounded-2xl border border-neutral-200 p-4">
                    <p className="text-xs text-neutral-500 flex items-center gap-1.5">
                      <Film className="w-3.5 h-3.5 text-[#FF5A1F]" />
                      <span>{lang === 'ar' ? 'ريلز منشورة' : 'Published Reels'}</span>
                    </p>
                    <p className="text-2xl font-extrabold font-mono-num mt-1">{data.kpis.publishedReelsCount}</p>
                  </div>
                )}
                {canAny('view_orders', 'update_orders', 'manage_official_store') && (
                  <div className="bg-white rounded-2xl border border-neutral-200 p-4">
                    <p className="text-xs text-neutral-500 flex items-center gap-1.5">
                      <ShoppingCart className="w-3.5 h-3.5 text-[#FF5A1F]" />
                      <span>{lang === 'ar' ? 'طلبات المتجر الرسمي' : 'Official Orders'}</span>
                    </p>
                    <p className="text-2xl font-extrabold font-mono-num mt-1">{data.kpis.ordersCount}</p>
                  </div>
                )}
                {canAny('manage_support', 'manage_official_store') && (
                  <div className="bg-white rounded-2xl border border-neutral-200 p-4">
                    <p className="text-xs text-neutral-500 flex items-center gap-1.5">
                      <Headphones className="w-3.5 h-3.5 text-[#FF5A1F]" />
                      <span>{lang === 'ar' ? 'استفسارات مفتوحة' : 'Open Inquiries'}</span>
                    </p>
                    <p className="text-2xl font-extrabold font-mono-num mt-1">{data.kpis.openInquiriesCount}</p>
                  </div>
                )}
                <div className="bg-white rounded-2xl border border-neutral-200 p-4">
                  <p className="text-xs text-neutral-500 flex items-center gap-1.5">
                    <ClipboardList className="w-3.5 h-3.5 text-[#FF5A1F]" />
                    <span>{lang === 'ar' ? 'مهامي المفتوحة' : 'My Open Tasks'}</span>
                  </p>
                  <p className="text-2xl font-extrabold font-mono-num mt-1">{data.kpis.openTasksCount}</p>
                </div>
              </div>

              {/* Quick Actions */}
              <div className="flex flex-wrap gap-2.5">
                {canAny('publish_reels', 'manage_reels', 'manage_official_store') && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('reels')}
                    className="px-4 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Film className="w-4 h-4" />
                    <span>{t.officialTeam.publishToOfficial}</span>
                  </button>
                )}
                {canAny('manage_products', 'manage_official_store') && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('products')}
                    className="px-4 py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{lang === 'ar' ? 'إضافة منتج رسمي' : 'Add Official Product'}</span>
                  </button>
                )}
                {canAny('manage_support', 'manage_official_store') && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('support')}
                    className="px-4 py-2.5 rounded-xl border border-neutral-300 bg-white text-xs font-bold cursor-pointer"
                  >
                    {lang === 'ar' ? 'الرد على دعم العملاء' : 'Handle Support Inquiries'}
                  </button>
                )}
              </div>

              {/* Permissions Box */}
              <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-3">
                <h2 className="text-sm font-extrabold text-[#111111]">
                  {lang === 'ar' ? 'صلاحياتي النشطة في المتجر الرسمي' : 'Active Official Store Permissions'}
                </h2>
                <div className="flex flex-wrap gap-2">
                  {data.permissions.map((perm) => (
                    <span
                      key={perm}
                      className="px-3 py-1.5 rounded-lg bg-neutral-100 text-xs font-semibold text-neutral-800"
                    >
                      {perm === 'ALL'
                        ? 'Full Platform Admin'
                        : EMPLOYEE_PERMISSION_LABELS[perm as EmployeePermission]?.[lang] || perm}
                    </span>
                  ))}
                  {data.permissions.length === 0 && (
                    <span className="text-xs text-amber-700 flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {lang === 'ar' ? 'لا توجد صلاحيات مفعّلة بعد' : 'No permissions assigned yet'}
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: STORE INFO */}
          {activeTab === 'official_store' && (
            <form
              onSubmit={handleSaveOfficialStore}
              className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-4"
            >
              <h2 className="text-base font-extrabold text-[#111111]">
                {lang === 'ar' ? 'إعدادات متجر BAZAROOO الرسمي' : 'BAZAROOO Official Store Profile & Policies'}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="Store Name"
                  className="px-3 py-2.5 text-sm border border-neutral-300 rounded-xl"
                />
                <input
                  type="text"
                  dir="ltr"
                  value={storeWhatsapp}
                  onChange={(e) => setStoreWhatsapp(e.target.value)}
                  placeholder="WhatsApp (+212...)"
                  className="px-3 py-2.5 text-sm border border-neutral-300 rounded-xl font-code"
                />
                <input
                  type="email"
                  dir="ltr"
                  value={storeEmail}
                  onChange={(e) => setStoreEmail(e.target.value)}
                  placeholder="official@bazarooo.com"
                  className="px-3 py-2.5 text-sm border border-neutral-300 rounded-xl font-code"
                />
                <input
                  type="number"
                  min={1}
                  value={slaHours}
                  onChange={(e) => setSlaHours(e.target.value)}
                  placeholder="Dispatch SLA (hours)"
                  className="px-3 py-2.5 text-sm border border-neutral-300 rounded-xl font-mono-num"
                />
              </div>
              <textarea
                rows={3}
                value={storeDesc}
                onChange={(e) => setStoreDesc(e.target.value)}
                placeholder={lang === 'ar' ? 'وصف المتجر الرسمي' : 'Official store description'}
                className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-xl"
              />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={shipAr}
                  onChange={(e) => setShipAr(e.target.value)}
                  placeholder={lang === 'ar' ? 'سياسة الشحن (عربي)' : 'Shipping policy (Arabic)'}
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <input
                  type="text"
                  value={shipEn}
                  onChange={(e) => setShipEn(e.target.value)}
                  placeholder="Shipping policy (English)"
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <input
                  type="text"
                  value={retAr}
                  onChange={(e) => setRetAr(e.target.value)}
                  placeholder={lang === 'ar' ? 'سياسة الاسترجاع (عربي)' : 'Return policy (Arabic)'}
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <input
                  type="text"
                  value={retEn}
                  onChange={(e) => setRetEn(e.target.value)}
                  placeholder="Return policy (English)"
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
              </div>
              <button
                type="submit"
                disabled={savingStore}
                className="px-5 py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {savingStore ? t.common.loading : t.common.save}
              </button>
            </form>
          )}

          {/* TAB 3: OFFICIAL PRODUCTS (WITH VARIANTS & ARCHIVE) */}
          {activeTab === 'products' && data.products && (
            <div className="space-y-6">
              {canAny('manage_products', 'manage_official_store') && (
                <form
                  onSubmit={handleSaveProduct}
                  data-testid="employee-product-form"
                  className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-extrabold text-[#111111]">
                      {editingProdId
                        ? lang === 'ar'
                          ? 'تعديل منتج BAZAROOO الرسمي'
                          : 'Edit Official Store Product'
                        : lang === 'ar'
                          ? 'إضافة منتج إلى BAZAROOO Official'
                          : 'Add Product to BAZAROOO Official'}
                    </h2>
                    {editingProdId && (
                      <button
                        type="button"
                        onClick={resetProductForm}
                        className="text-xs font-bold text-neutral-500 hover:text-[#111111] cursor-pointer"
                      >
                        {t.common.cancel}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <input
                      type="text"
                      required
                      value={prodTitleAr}
                      onChange={(e) => setProdTitleAr(e.target.value)}
                      data-testid="emp-prod-title-ar"
                      placeholder={lang === 'ar' ? 'اسم المنتج (بالعربية)' : 'Product Title (AR)'}
                      className="px-3 py-2 text-sm border border-neutral-300 rounded-xl"
                    />
                    <input
                      type="text"
                      value={prodTitleEn}
                      onChange={(e) => setProdTitleEn(e.target.value)}
                      data-testid="emp-prod-title-en"
                      placeholder="Product Title (EN)"
                      className="px-3 py-2 text-sm border border-neutral-300 rounded-xl"
                    />
                    <select
                      value={prodCategoryId}
                      onChange={(e) => setProdCategoryId(e.target.value)}
                      className="px-3 py-2 text-sm border border-neutral-300 rounded-xl bg-white"
                    >
                      {data.categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <textarea
                    rows={2}
                    value={prodDescAr}
                    onChange={(e) => setProdDescAr(e.target.value)}
                    placeholder={lang === 'ar' ? 'وصف المنتج والمميزات' : 'Product description'}
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl"
                  />

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <input
                      type="number"
                      min={1}
                      step="0.01"
                      required
                      value={prodPrice}
                      onChange={(e) => setProdPrice(e.target.value)}
                      data-testid="emp-prod-price"
                      placeholder={`${lang === 'ar' ? 'السعر' : 'Price'} (${defaultCur})`}
                      className="px-3 py-2 text-sm border border-neutral-300 rounded-xl font-mono-num"
                    />
                    <input
                      type="number"
                      min={0}
                      max={90}
                      value={prodDiscount}
                      onChange={(e) => setProdDiscount(e.target.value)}
                      placeholder={lang === 'ar' ? 'نسبة التخفيض %' : 'Discount %'}
                      className="px-3 py-2 text-sm border border-neutral-300 rounded-xl font-mono-num"
                    />
                    <input
                      type="number"
                      min={0}
                      value={prodStock}
                      onChange={(e) => setProdStock(e.target.value)}
                      data-testid="emp-prod-stock"
                      placeholder={lang === 'ar' ? 'المخزون' : 'Stock'}
                      className="px-3 py-2 text-sm border border-neutral-300 rounded-xl font-mono-num"
                    />
                    <input
                      type="text"
                      value={prodSku}
                      onChange={(e) => setProdSku(e.target.value)}
                      placeholder="SKU"
                      className="px-3 py-2 text-sm border border-neutral-300 rounded-xl font-mono-num"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={prodSizesText}
                      onChange={(e) => setProdSizesText(e.target.value)}
                      data-testid="emp-prod-sizes"
                      placeholder={lang === 'ar' ? 'المقاسات (مثال: S, M, L, XL)' : 'Sizes (e.g. S, M, L, XL)'}
                      className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                    />
                    <input
                      type="text"
                      value={prodColorsText}
                      onChange={(e) => setProdColorsText(e.target.value)}
                      data-testid="emp-prod-colors"
                      placeholder={lang === 'ar' ? 'الألوان (مثال: Black, White, Orange)' : 'Colors (e.g. Black, White)'}
                      className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                    />
                  </div>

                  <div className="space-y-2">
                    <MediaUploadControl
                      kind="product_image"
                      accept="image/jpeg,image/png,image/webp"
                      label={lang === 'ar' ? 'رفع صور المنتج الرسمي' : 'Upload Official Product Images'}
                      multiple
                      previewUrl={prodImages[0] || null}
                      onUploaded={(res) => setProdImages((prev) => [...prev, res.url].slice(0, 8))}
                    />
                    <div className="flex gap-2">
                      <input
                        type="url"
                        dir="ltr"
                        value={prodImageUrlInput}
                        onChange={(e) => setProdImageUrlInput(e.target.value)}
                        placeholder="https://... (Optional image URL)"
                        className="flex-1 px-3 py-1.5 text-xs border border-neutral-200 rounded-xl font-code"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!prodImageUrlInput.trim()) return;
                          setProdImages((prev) => [...prev, prodImageUrlInput.trim()].slice(0, 8));
                          setProdImageUrlInput('');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-neutral-100 text-xs font-bold cursor-pointer"
                      >
                        + {lang === 'ar' ? 'إضافة' : 'Add'}
                      </button>
                    </div>
                    {prodImages.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {prodImages.map((img, i) => (
                          <div key={`${img}-${i}`} className="relative w-14 h-14 rounded-xl overflow-hidden border border-neutral-200">
                            <ProductImage src={img} alt="" className="w-full h-full object-cover" />
                            <button
                              type="button"
                              onClick={() => setProdImages((prev) => prev.filter((_, idx) => idx !== i))}
                              className="absolute top-0.5 end-0.5 w-4 h-4 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={savingProd}
                    data-testid="emp-prod-submit"
                    className="px-5 py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
                  >
                    {savingProd
                      ? t.common.loading
                      : editingProdId
                        ? t.common.save
                        : lang === 'ar'
                          ? 'إضافة المنتج للمتجر الرسمي'
                          : 'Add Product to BAZAROOO Official'}
                  </button>
                </form>
              )}

              {/* Products List */}
              <div className="bg-white rounded-2xl border border-neutral-200 overflow-hidden">
                <div className="p-4 border-b border-neutral-100 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-[#111111]">
                    {lang === 'ar' ? 'منتجات BAZAROOO Official' : 'Official Store Catalog'} ({visibleProducts.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowArchivedProducts((v) => !v)}
                    className="px-3 py-1.5 rounded-lg border border-neutral-200 text-xs font-bold cursor-pointer"
                  >
                    {showArchivedProducts
                      ? lang === 'ar'
                        ? 'عرض المنتجات النشطة'
                        : 'Show Active Products'
                      : `${lang === 'ar' ? 'الأرشيف' : 'Archived'} (${data.kpis.archivedProductsCount})`}
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-start">
                    <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                      <tr>
                        <th className="p-3 text-start">{lang === 'ar' ? 'المنتج' : 'Product'}</th>
                        <th className="p-3 text-start">{lang === 'ar' ? 'السعر' : 'Price'}</th>
                        <th className="p-3 text-start">{lang === 'ar' ? 'المخزون' : 'Stock'}</th>
                        <th className="p-3 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                        {canAny('manage_products', 'manage_official_store') && (
                          <th className="p-3 text-start">{lang === 'ar' ? 'إجراءات' : 'Actions'}</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {visibleProducts.map((p) => (
                        <tr key={p.id} data-testid={`official-product-row-${p.id}`}>
                          <td className="p-3">
                            <div className="flex items-center gap-2.5">
                              <div className="w-10 h-10 rounded-lg overflow-hidden bg-neutral-100 shrink-0">
                                <ProductImage src={p.images?.[0]} alt={p.title_ar} className="w-full h-full object-cover" />
                              </div>
                              <div>
                                <p className="font-bold text-[#111111]">
                                  {getLocalizedText(lang, p.title_ar, p.title_fr, p.title_en)}
                                </p>
                                {(p.sizes?.length || p.colors?.length) ? (
                                  <p className="text-[10px] text-neutral-500">
                                    {[p.sizes?.join('/'), p.colors?.join('/')].filter(Boolean).join(' · ')}
                                  </p>
                                ) : null}
                              </div>
                            </div>
                          </td>
                          <td className="p-3 font-mono-num font-bold text-[#FF5A1F]">
                            {formatMoney(p.final_price_mad, p.currency_code || defaultCur, currencies, lang)}
                          </td>
                          <td className="p-3 font-mono-num">
                            <div className="flex items-center gap-1.5">
                              {canAny('manage_products', 'manage_official_store') && (
                                <button
                                  type="button"
                                  onClick={() => handleQuickStockAdjust(p, -1)}
                                  className="w-6 h-6 rounded border border-neutral-200 hover:bg-neutral-100 font-bold cursor-pointer"
                                >
                                  -
                                </button>
                              )}
                              <span className="min-w-[24px] text-center font-bold">{p.stock}</span>
                              {canAny('manage_products', 'manage_official_store') && (
                                <button
                                  type="button"
                                  onClick={() => handleQuickStockAdjust(p, 1)}
                                  className="w-6 h-6 rounded border border-neutral-200 hover:bg-neutral-100 font-bold cursor-pointer"
                                >
                                  +
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="p-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                p.is_archived
                                  ? 'bg-neutral-200 text-neutral-700'
                                  : p.stock > 0 && p.is_active
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {p.is_archived ? 'ARCHIVED' : p.status}
                            </span>
                          </td>
                          {canAny('manage_products', 'manage_official_store') && (
                            <td className="p-3 flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingProdId(p.id);
                                  setProdTitleAr(p.title_ar);
                                  setProdTitleEn(p.title_en);
                                  setProdDescAr(p.description_ar);
                                  setProdCategoryId(p.category_id);
                                  setProdPrice(String(p.price_mad));
                                  setProdDiscount(String(p.discount_percent || 0));
                                  setProdStock(String(p.stock));
                                  setProdSku(p.sku || '');
                                  setProdSizesText((p.sizes || []).join(', '));
                                  setProdColorsText((p.colors || []).join(', '));
                                  setProdImages(p.images || []);
                                  window.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                                className="px-2.5 py-1 rounded-lg border border-neutral-200 hover:border-[#FF5A1F] font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>{t.common.edit}</span>
                              </button>
                              <button
                                type="button"
                                data-testid={`archive-official-product-${p.id}`}
                                onClick={() => handleToggleArchiveProduct(p)}
                                className="px-2.5 py-1 rounded-lg border border-neutral-200 hover:bg-neutral-100 font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                <Archive className="w-3 h-3" />
                                <span>
                                  {p.is_archived
                                    ? lang === 'ar'
                                      ? 'استعادة'
                                      : 'Restore'
                                    : lang === 'ar'
                                      ? 'أرشفة'
                                      : 'Archive'}
                                </span>
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                      {visibleProducts.length === 0 && (
                        <tr>
                          <td colSpan={5} className="p-8 text-center text-neutral-500">
                            {t.common.noResults}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: PUBLISH TO BAZAROOO OFFICIAL REELS STUDIO */}
          {activeTab === 'reels' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-white rounded-2xl border border-neutral-200 p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-extrabold text-[#111111] flex items-center gap-2">
                      <Film className="w-4 h-4 text-[#FF5A1F]" />
                      <span>{t.officialTeam.publishToOfficial}</span>
                    </h2>
                    <span
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                        data.employee?.requires_content_approval
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {data.employee?.requires_content_approval
                        ? lang === 'ar'
                          ? 'يخضع لمراجعة الإدارة'
                          : 'Submits for Approval'
                        : lang === 'ar'
                          ? 'نشر مباشر في المتجر الرسمي'
                          : 'Direct Publish'}
                    </span>
                  </div>

                  <MediaUploadControl
                    kind="reel"
                    accept="video/mp4,video/webm,video/quicktime"
                    label={lang === 'ar' ? 'رفع فيديو الريل (MP4 / WebM)' : 'Upload Reel Video (MP4 / WebM)'}
                    previewUrl={reelPlaybackUrl || reelVideoUrl || null}
                    previewType="video"
                    onUploaded={(res) => {
                      setReelVideoUrl(res.url);
                      setReelR2Key(res.r2Key || null);
                      setReelStreamUid(res.streamUid || null);
                      setReelPlaybackUrl(res.playbackUrl || res.url);
                    }}
                    onClear={() => {
                      setReelVideoUrl('');
                      setReelR2Key(null);
                      setReelStreamUid(null);
                      setReelPlaybackUrl(null);
                    }}
                  />

                  <input
                    type="url"
                    dir="ltr"
                    value={reelVideoUrl}
                    onChange={(e) => setReelVideoUrl(e.target.value)}
                    data-testid="emp-reel-video-url"
                    placeholder="Or paste uploaded/MP4 video URL (/uploads/... or https://...)"
                    className="w-full px-3 py-2 text-xs border border-neutral-200 rounded-xl font-code"
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={reelTitle}
                      onChange={(e) => setReelTitle(e.target.value)}
                      data-testid="emp-reel-title"
                      placeholder={lang === 'ar' ? 'عنوان الريل (اختياري)' : 'Reel Title (optional)'}
                      className="px-3 py-2 text-sm border border-neutral-300 rounded-xl"
                    />
                    <input
                      type="text"
                      value={reelHashtags}
                      onChange={(e) => setReelHashtags(e.target.value)}
                      data-testid="emp-reel-hashtags"
                      placeholder={lang === 'ar' ? 'الهاشتاغات (#bazarooo #promo)' : 'Hashtags (#bazarooo #promo)'}
                      className="px-3 py-2 text-sm border border-neutral-300 rounded-xl"
                    />
                  </div>

                  <textarea
                    rows={3}
                    value={reelCaption}
                    onChange={(e) => setReelCaption(e.target.value)}
                    data-testid="emp-reel-caption"
                    placeholder={lang === 'ar' ? 'وصف الريل والكابشن...' : 'Write Reel caption & story...'}
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl"
                  />

                  <div>
                    <label className="block text-xs font-semibold text-neutral-600 mb-1">
                      {lang === 'ar'
                        ? 'ربط منتج من BAZAROOO Official (اختياري)'
                        : 'Link BAZAROOO Official Product (Optional)'}
                    </label>
                    <select
                      value={reelProductId}
                      onChange={(e) => setReelProductId(e.target.value)}
                      data-testid="emp-reel-product-select"
                      className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-xl bg-white"
                    >
                      <option value="">
                        {lang === 'ar' ? 'بدون منتج مرتبط (ريل متجر عام)' : 'No linked product (Standalone Official Reel)'}
                      </option>
                      {activeOfficialProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {getLocalizedText(lang, p.title_ar, p.title_fr, p.title_en)} —{' '}
                          {formatMoney(p.final_price_mad, p.currency_code || defaultCur, currencies, lang)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={savingReel || (!reelVideoUrl.trim() && !reelPlaybackUrl)}
                      data-testid="emp-reel-publish-btn"
                      onClick={() => handleCreateOfficialReel(false)}
                      className="px-5 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
                    >
                      {savingReel
                        ? t.common.loading
                        : data.employee?.requires_content_approval
                          ? lang === 'ar'
                            ? 'إرسال للمراجعة'
                            : 'Submit for Approval'
                          : t.officialTeam.publishToOfficial}
                    </button>
                    <button
                      type="button"
                      disabled={savingReel || (!reelVideoUrl.trim() && !reelPlaybackUrl)}
                      data-testid="emp-reel-draft-btn"
                      onClick={() => handleCreateOfficialReel(true)}
                      className="px-4 py-2.5 rounded-xl border border-neutral-300 bg-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {lang === 'ar' ? 'حفظ كمسودة' : 'Save as Draft'}
                    </button>
                  </div>
                </div>

                {/* Live 9:16 Preview Card */}
                <div className="lg:col-span-5 flex justify-center">
                  <div className="w-[270px] aspect-[9/16] rounded-3xl bg-[#111111] overflow-hidden relative shadow-2xl border-4 border-neutral-900">
                    {reelPlaybackUrl || reelVideoUrl ? (
                      <video
                        src={reelPlaybackUrl || reelVideoUrl}
                        controls
                        muted
                        playsInline
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-neutral-500 p-6 text-center space-y-2">
                        <Film className="w-8 h-8 text-[#FF5A1F]" />
                        <p className="text-xs font-semibold text-neutral-300">
                          {lang === 'ar' ? 'معاينة الريل العمودي (9:16)' : '9:16 Official Reel Preview'}
                        </p>
                      </div>
                    )}
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/90 via-black/40 to-transparent text-white space-y-1.5">
                      <p className="text-xs font-extrabold">{data.officialStore.name}</p>
                      {reelCaption && <p className="text-[11px] text-neutral-200 line-clamp-2">{reelCaption}</p>}
                      {reelProductId && (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/75 border border-white/25 text-[10px] font-bold">
                          <span className="w-2 h-2 rounded-full bg-[#FF5A1F]" />
                          <span>
                            {
                              activeOfficialProducts.find((p) => p.id === reelProductId)?.[
                                lang === 'ar' ? 'title_ar' : 'title_en'
                              ]
                            }
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Existing Official Store Reels */}
              <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-[#111111]">
                    {lang === 'ar' ? 'مكتبة ريلز المتجر الرسمي' : 'Official Store Reels'} ({filteredReels.length})
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {(['all', 'published', 'pending_approval', 'draft'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setReelStatusFilter(st)}
                        className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                          reelStatusFilter === st ? 'bg-[#111111] text-white' : 'bg-neutral-100 text-neutral-600'
                        }`}
                      >
                        {getMediaStatusLabel(st)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filteredReels.map((r) => (
                    <div
                      key={r.id}
                      data-testid={`official-reel-item-${r.id}`}
                      className="rounded-2xl border border-neutral-200 p-4 space-y-3 bg-neutral-50/70"
                    >
                      <div className="flex items-start gap-3">
                        <div className="w-16 aspect-[9/14] rounded-xl overflow-hidden bg-black shrink-0">
                          <ProductImage
                            src={r.cover_url || r.poster_url}
                            alt={r.title_ar}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-extrabold text-[#111111] line-clamp-1">
                              {getLocalizedText(lang, r.title_ar, r.title_fr, r.title_en)}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                (r.approval_status || 'published') === 'published'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : r.approval_status === 'pending_approval'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-neutral-200 text-neutral-700'
                              }`}
                            >
                              {getMediaStatusLabel(r.approval_status || 'published')}
                            </span>
                          </div>
                          <p className="text-[11px] text-neutral-600 line-clamp-2">
                            {getLocalizedText(lang, r.description_ar || '', r.description_fr || '', r.description_en || '')}
                          </p>
                          <p className="text-[11px] font-semibold text-[#FF5A1F]">
                            {r.product
                              ? `${lang === 'ar' ? 'مرتبط بـ:' : 'Linked:'} ${getLocalizedText(lang, r.product.title_ar, r.product.title_fr, r.product.title_en)}`
                              : lang === 'ar'
                                ? 'بدون منتج مرتبط'
                                : 'No linked product'}
                          </p>
                        </div>
                      </div>

                      {editingReelId === r.id ? (
                        <div className="space-y-2 pt-1">
                          <input
                            type="text"
                            value={editingReelCaption}
                            onChange={(e) => setEditingReelCaption(e.target.value)}
                            placeholder="Caption"
                            className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded-xl bg-white"
                          />
                          <input
                            type="text"
                            value={editingReelHashtags}
                            onChange={(e) => setEditingReelHashtags(e.target.value)}
                            placeholder="#tags"
                            className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded-xl bg-white"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => handleSaveReelEdits(r.id, r.approval_status === 'draft')}
                              className="px-3 py-1.5 rounded-lg bg-[#111111] text-white text-xs font-bold cursor-pointer"
                            >
                              {r.approval_status === 'draft'
                                ? lang === 'ar'
                                  ? 'حفظ ونشر'
                                  : 'Save & Publish'
                                : t.common.save}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingReelId(null)}
                              className="px-3 py-1.5 rounded-lg border border-neutral-200 text-xs font-bold cursor-pointer"
                            >
                              {t.common.cancel}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={r.product_id || ''}
                            onChange={(e) => handleUpdateReelProduct(r.id, e.target.value || null)}
                            className="flex-1 min-w-[140px] px-2.5 py-1.5 text-[11px] border border-neutral-200 rounded-lg bg-white"
                          >
                            <option value="">
                              {lang === 'ar' ? 'اختر منتجاً للربط...' : 'Link product...'}
                            </option>
                            {activeOfficialProducts.map((p) => (
                              <option key={p.id} value={p.id}>
                                {getLocalizedText(lang, p.title_ar, p.title_fr, p.title_en)}
                              </option>
                            ))}
                          </select>
                          {r.product_id && (
                            <button
                              type="button"
                              data-testid={`unlink-reel-product-${r.id}`}
                              onClick={() => handleUpdateReelProduct(r.id, null)}
                              className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Unlink className="w-3 h-3" />
                              <span>{lang === 'ar' ? 'إزالة المنتج المرتبط' : 'Remove linked product'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingReelId(r.id);
                              setEditingReelCaption(r.description_ar || '');
                              setEditingReelHashtags((r.hashtags || []).join(' '));
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-neutral-200 text-[11px] font-semibold cursor-pointer"
                          >
                            {t.common.edit}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                  {filteredReels.length === 0 && (
                    <p className="text-xs text-neutral-500 col-span-full py-4 text-center">
                      {t.common.noResults}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: STORIES */}
          {activeTab === 'stories' && (
            <div className="space-y-6">
              <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-4">
                <h2 className="text-base font-extrabold text-[#111111]">
                  {lang === 'ar' ? 'نشر قصة جديدة لمتجر BAZAROOO Official' : 'Publish Story to BAZAROOO Official'}
                </h2>
                <MediaUploadControl
                  kind="story"
                  accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
                  label={lang === 'ar' ? 'رفع صورة أو فيديو القصة' : 'Upload Story Image or Video'}
                  previewUrl={storyPlaybackUrl || storyMediaUrl || null}
                  previewType={storyMediaType}
                  onUploaded={(res) => {
                    setStoryMediaUrl(res.url);
                    setStoryR2Key(res.r2Key || null);
                    setStoryStreamUid(res.streamUid || null);
                    setStoryPlaybackUrl(res.playbackUrl || null);
                    setStoryMediaType(res.mediaType);
                  }}
                  onClear={() => {
                    setStoryMediaUrl('');
                    setStoryR2Key(null);
                    setStoryStreamUid(null);
                    setStoryPlaybackUrl(null);
                    setStoryMediaType('image');
                  }}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={storyCaption}
                    onChange={(e) => setStoryCaption(e.target.value)}
                    placeholder={lang === 'ar' ? 'نص القصة (اختياري)' : 'Story caption (optional)'}
                    className="px-3 py-2 text-sm border border-neutral-300 rounded-xl"
                  />
                  <select
                    value={storyProductId}
                    onChange={(e) => setStoryProductId(e.target.value)}
                    className="px-3 py-2 text-sm border border-neutral-300 rounded-xl bg-white"
                  >
                    <option value="">
                      {lang === 'ar' ? 'بدون منتج مرتبط' : 'No linked product'}
                    </option>
                    {activeOfficialProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {getLocalizedText(lang, p.title_ar, p.title_fr, p.title_en)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={savingStory || !storyMediaUrl.trim()}
                    onClick={() => handlePublishStory(false)}
                    className="px-5 py-2.5 rounded-xl bg-[#FF5A1F] text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
                  >
                    {lang === 'ar' ? 'نشر القصة في المتجر الرسمي' : 'Publish Official Story'}
                  </button>
                  <button
                    type="button"
                    disabled={savingStory || !storyMediaUrl.trim()}
                    onClick={() => handlePublishStory(true)}
                    className="px-4 py-2.5 rounded-xl border border-neutral-200 text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {lang === 'ar' ? 'مسودة' : 'Save Draft'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
                {(data.stories || []).map((st) => (
                  <div
                    key={st.id}
                    className="rounded-2xl overflow-hidden border border-neutral-200 bg-black aspect-[9/14] relative"
                  >
                    {st.media_type === 'video' ? (
                      <video src={st.playback_url || st.media_url} muted className="w-full h-full object-cover" />
                    ) : (
                      <ProductImage src={st.media_url} alt={st.caption} className="w-full h-full object-cover" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/30 p-2.5 flex flex-col justify-between text-white">
                      <span className="self-start px-2 py-0.5 rounded bg-black/60 text-[10px] font-bold">
                        {getMediaStatusLabel(st.approval_status || 'published')}
                      </span>
                      <p className="text-[11px] font-bold line-clamp-2">{st.caption || data.officialStore.name}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 6: OFFICIAL STORE ORDERS */}
          {activeTab === 'orders' && data.orders && (
            <div className="bg-white rounded-2xl border border-neutral-200 overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="bg-neutral-50 text-neutral-500 border-b border-neutral-200">
                  <tr>
                    <th className="p-3 text-start">Order</th>
                    <th className="p-3 text-start">{t.product.customerName}</th>
                    <th className="p-3 text-start">{t.common.country}</th>
                    <th className="p-3 text-start">Total</th>
                    <th className="p-3 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {data.orders.map((ord) => (
                    <tr key={ord.id}>
                      <td className="p-3 font-mono-num">#{ord.id.slice(0, 8)}</td>
                      <td className="p-3 font-semibold">{ord.customer_name}</td>
                      <td className="p-3">{[ord.shipping_city, ord.shipping_country].filter(Boolean).join(', ')}</td>
                      <td className="p-3 font-mono-num font-bold text-[#FF5A1F]">
                        {formatMoney(ord.total_mad, ord.currency_code || defaultCur, currencies, lang)}
                      </td>
                      <td className="p-3">
                        {canAny('update_orders', 'manage_official_store') ? (
                          <select
                            value={ord.status}
                            data-testid={`emp-order-status-${ord.id}`}
                            onChange={(e) => handleOrderStatusChange(ord.id, e.target.value as Order['status'])}
                            className="px-2 py-1 rounded-lg border border-neutral-200 bg-white font-mono-num"
                          >
                            {(['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'] as const).map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>
                        ) : (
                          <span className="font-mono-num">{ord.status}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {data.orders.length === 0 && (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-neutral-500">
                        {t.common.noResults}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB 7: CUSTOMER SUPPORT INQUIRIES (REPLY & ESCALATE) */}
          {activeTab === 'support' && data.inquiries && (
            <div className="space-y-4">
              {data.inquiries.length === 0 ? (
                <div className="bg-white rounded-2xl border border-neutral-200 p-10 text-center text-xs text-neutral-500">
                  {lang === 'ar' ? 'لا توجد استفسارات عملاء حالياً.' : 'No Official Store inquiries yet.'}
                </div>
              ) : (
                data.inquiries.map((iq) => (
                  <div
                    key={iq.id}
                    data-testid={`emp-inquiry-card-${iq.id}`}
                    className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-extrabold text-[#111111]">{iq.subject}</h3>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              iq.status === 'escalated'
                                ? 'bg-purple-100 text-purple-800'
                                : iq.status === 'resolved'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {getInquiryStatusLabel(iq.status)}
                          </span>
                        </div>
                        <p className="text-xs text-neutral-500 mt-0.5">
                          {iq.customer_name} {iq.customer_phone ? `· ${iq.customer_phone}` : ''}
                        </p>
                      </div>

                      {!iq.escalated_to_admin && iq.status !== 'resolved' && (
                        <button
                          type="button"
                          data-testid={`open-escalate-${iq.id}`}
                          onClick={() => setEscalateId(escalateId === iq.id ? null : iq.id)}
                          className="px-3 py-1.5 rounded-xl border border-purple-300 bg-purple-50 text-purple-800 text-xs font-bold cursor-pointer"
                        >
                          {lang === 'ar' ? 'تصعيد إلى الإدارة' : 'Escalate to Admin'}
                        </button>
                      )}
                    </div>

                    <p className="text-xs text-neutral-800 bg-neutral-50 rounded-xl p-3">{iq.message}</p>

                    {iq.replies.length > 0 && (
                      <div className="space-y-1.5 ps-3 border-s-2 border-neutral-200">
                        {iq.replies.map((rep) => (
                          <div key={rep.id} className="text-xs bg-neutral-50 rounded-lg p-2.5">
                            <span className="font-bold text-[#111111]">
                              {rep.author_name} ({rep.author_role})
                            </span>
                            <p className="text-neutral-700 mt-0.5">{rep.message}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    {escalateId === iq.id && (
                      <div className="p-3 rounded-xl bg-purple-50 border border-purple-200 space-y-2">
                        <input
                          type="text"
                          value={escalateReason}
                          onChange={(e) => setEscalateReason(e.target.value)}
                          data-testid={`escalate-reason-input-${iq.id}`}
                          placeholder={lang === 'ar' ? 'سبب التصعيد للإدارة...' : 'Reason for escalating to Admin...'}
                          className="w-full px-3 py-2 text-xs border border-purple-300 rounded-xl bg-white"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            data-testid={`confirm-escalate-${iq.id}`}
                            onClick={() => handleEscalateInquiry(iq.id)}
                            className="px-3.5 py-1.5 rounded-lg bg-purple-700 text-white text-xs font-bold cursor-pointer"
                          >
                            {lang === 'ar' ? 'تأكيد التصعيد' : 'Confirm Escalation'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEscalateId(null)}
                            className="px-3 py-1.5 rounded-lg bg-white border border-neutral-200 text-xs font-semibold cursor-pointer"
                          >
                            {t.common.cancel}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={supportReplyMap[iq.id] || ''}
                        onChange={(e) =>
                          setSupportReplyMap((prev) => ({ ...prev, [iq.id]: e.target.value }))
                        }
                        data-testid={`emp-reply-input-${iq.id}`}
                        placeholder={lang === 'ar' ? 'رد باسم دعم BAZAROOO الرسمي...' : 'Reply as BAZAROOO Official Support...'}
                        className="flex-1 min-w-[200px] px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                      />
                      <button
                        type="button"
                        data-testid={`emp-reply-submit-${iq.id}`}
                        onClick={() => handleSupportReply(iq.id, false)}
                        className="px-3.5 py-2 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'إرسال' : 'Reply'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSupportReply(iq.id, true)}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                      >
                        {lang === 'ar' ? 'رد وإغلاق' : 'Reply & Resolve'}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB 8: MY ASSIGNED TASKS */}
          {activeTab === 'tasks' && (
            <div className="space-y-3">
              {data.tasks.map((tk) => (
                <div
                  key={tk.id}
                  data-testid={`emp-task-${tk.id}`}
                  className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-extrabold text-[#111111]">{tk.title}</h3>
                      <span className="px-2 py-0.5 rounded bg-neutral-100 text-[10px] font-bold">
                        {getPriorityLabel(tk.priority)}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-orange-50 text-[#FF5A1F] text-[10px] font-bold">
                        {getTaskStatusLabel(tk.status)}
                      </span>
                    </div>
                    {tk.due_date && (
                      <span className="text-xs font-mono-num text-neutral-500">
                        Due {tk.due_date.slice(0, 10)}
                      </span>
                    )}
                  </div>
                  {tk.description && <p className="text-xs text-neutral-600">{tk.description}</p>}
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={taskNoteMap[tk.id] ?? tk.employee_note ?? ''}
                      onChange={(e) => setTaskNoteMap((prev) => ({ ...prev, [tk.id]: e.target.value }))}
                      placeholder={lang === 'ar' ? 'أضف ملاحظة تقدم...' : 'Execution note...'}
                      className="flex-1 min-w-[180px] px-3 py-1.5 text-xs border border-neutral-300 rounded-xl"
                    />
                    {tk.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => handleUpdateTaskStatus(tk.id, 'in_progress', taskNoteMap[tk.id])}
                        className="px-3 py-1.5 rounded-lg bg-[#111111] text-white text-xs font-bold cursor-pointer"
                      >
                        {lang === 'ar' ? 'بدء التنفيذ' : 'Start Work'}
                      </button>
                    )}
                    {(tk.status === 'pending' || tk.status === 'in_progress') && (
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateTaskStatus(tk.id, 'submitted_for_review', taskNoteMap[tk.id])
                        }
                        className="px-3 py-1.5 rounded-lg bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer"
                      >
                        {lang === 'ar' ? 'إرسال للمراجعة' : 'Submit for Review'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {data.tasks.length === 0 && (
                <div className="bg-white rounded-2xl border border-neutral-200 p-8 text-center text-xs text-neutral-500">
                  {t.common.noResults}
                </div>
              )}
            </div>
          )}

          {/* TAB 9: READ-ONLY ACTIVITY LOG */}
          {activeTab === 'activity' && (
            <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#111111] flex items-center gap-1.5">
                  <Activity className="w-4 h-4 text-[#FF5A1F]" />
                  <span>{lang === 'ar' ? 'سجل نشاطي (للقراءة فقط)' : 'My Activity Log (Read-Only)'}</span>
                </h2>
              </div>
              {data.recentActivity.map((log) => (
                <div
                  key={log.id}
                  className="p-3 rounded-xl bg-neutral-50 border border-neutral-100 flex items-center justify-between text-xs"
                >
                  <div>
                    <p className="font-bold font-mono-num text-[#111111]">{log.action}</p>
                    <p className="text-neutral-500">
                      {log.target_type} {log.target_id ? `· ${log.target_id.slice(0, 8)}` : ''}
                    </p>
                  </div>
                  <span className="font-mono-num text-neutral-400">
                    {log.created_at.slice(0, 16).replace('T', ' ')}
                  </span>
                </div>
              ))}
              {data.recentActivity.length === 0 && (
                <p className="text-xs text-neutral-500 py-4">{t.common.noResults}</p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
