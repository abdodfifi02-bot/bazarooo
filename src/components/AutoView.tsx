import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Calendar,
  Car,
  Fuel,
  Gauge,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Search,
  Settings2,
  Share2,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { getLocalizedText } from '../lib/i18n';
import { isAdminUser } from '../shared/rbac';
import { formatMoney, getCountryFlagEmoji, sanitizePhoneHref } from '../shared/rules';
import type { AutoListing, Category } from '../shared/types';
import { MediaUploadControl } from './MediaUploadControl';
import { ShareModal, type SharePayload } from './ShareModal';

interface AutoListingWithOwner extends AutoListing {
  owner_name?: string;
  is_saved?: boolean;
}

export function AutoView() {
  const {
    user,
    lang,
    isRtl,
    t,
    bootstrap,
    selectedCountry,
    selectedAutoId,
    pushToast,
    navigate,
  } = useApp();
  const countries = bootstrap?.countries || [];
  const currencies = bootstrap?.currencies || [];
  const sectionEnabled = bootstrap?.settings?.enabled_sections?.auto !== false;

  const [categories, setCategories] = useState<Category[]>([]);
  const [listings, setListings] = useState<AutoListingWithOwner[]>([]);
  const listingsRef = useRef<AutoListingWithOwner[]>([]);
  useEffect(() => {
    listingsRef.current = listings;
  }, [listings]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [conditionFilter, setConditionFilter] = useState<'all' | 'new' | 'used'>('all');
  const [fuelFilter, setFuelFilter] = useState('all');
  const [transmissionFilter, setTransmissionFilter] = useState('all');
  const [minYear, setMinYear] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [savedOnly, setSavedOnly] = useState(false);

  // Detail page state
  const [detailItem, setDetailItem] = useState<AutoListingWithOwner | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [sharePayload, setSharePayload] = useState<SharePayload | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Create / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    category_id: '',
    condition: 'used' as 'new' | 'used',
    brand: '',
    model: '',
    year: String(new Date().getFullYear()),
    mileage_km: '45000',
    fuel_type: 'diesel',
    transmission: 'manual',
    title_ar: '',
    description_ar: '',
    price: '',
    currency_code: user?.country_code === 'FR' ? 'EUR' : 'MAD',
    country_code: user?.country_code || (selectedCountry !== 'all' ? selectedCountry : 'MA'),
    city: user?.city || '',
    contact_phone: user?.phone || '',
    whatsapp_phone: user?.phone || '',
    images: [] as string[],
  });
  const [submitting, setSubmitting] = useState(false);

  const fetchListings = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set('q', q.trim());
      if (selectedCountry && selectedCountry !== 'all') qs.set('country', selectedCountry);
      if (selectedCategory !== 'all') qs.set('category', selectedCategory);
      if (conditionFilter !== 'all') qs.set('condition', conditionFilter);
      if (fuelFilter !== 'all') qs.set('fuel_type', fuelFilter);
      if (transmissionFilter !== 'all') qs.set('transmission', transmissionFilter);
      if (minYear.trim()) qs.set('min_year', minYear.trim());
      if (maxPrice.trim()) qs.set('max_price', maxPrice.trim());

      const data = await apiFetch<{
        enabled: boolean;
        categories: Category[];
        listings: AutoListingWithOwner[];
      }>(`/api/auto/listings?${qs.toString()}`);

      setCategories(data.categories || []);
      setListings(data.listings || []);
      if (data.categories?.length) {
        setForm((prev) => (prev.category_id ? prev : { ...prev, category_id: data.categories[0].id }));
      }
    } catch {
      setListings([]);
    } finally {
      setLoading(false);
    }
  }, [
    q,
    selectedCountry,
    selectedCategory,
    conditionFilter,
    fuelFilter,
    transmissionFilter,
    minYear,
    maxPrice,
  ]);

  useEffect(() => {
    fetchListings();
  }, [fetchListings]);

  // Dedicated detail view loader when route is /auto/:id
  useEffect(() => {
    if (!selectedAutoId) {
      setDetailItem(null);
      setActivePhotoIdx(0);
      return;
    }
    const existing = listingsRef.current.find((l) => l.id === selectedAutoId);
    if (existing) {
      setDetailItem(existing);
      setActivePhotoIdx(0);
    }
    let active = true;
    setDetailLoading(!existing);
    apiFetch<{ listing: AutoListingWithOwner }>(`/api/auto/listings/${encodeURIComponent(selectedAutoId)}`)
      .then((res) => {
        if (active && res.listing) {
          setDetailItem(res.listing);
          setActivePhotoIdx(0);
        }
      })
      .catch(() => {
        if (active && !existing) setDetailItem(null);
      })
      .finally(() => {
        if (active) setDetailLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedAutoId]);

  const fallbackCategories = useMemo(
    () =>
      categories.length > 0
        ? categories
        : (bootstrap?.categories || []).filter((c) => c.section === 'auto' && c.is_active),
    [categories, bootstrap?.categories]
  );

  const displayedListings = useMemo(
    () => (savedOnly ? listings.filter((item) => Boolean(item.is_saved)) : listings),
    [listings, savedOnly]
  );

  const handleOpenCreate = () => {
    if (!user) {
      pushToast(
        lang === 'ar' ? 'يرجى تسجيل الدخول لإضافة إعلان سيارة' : 'Please sign in to post a vehicle',
        'info'
      );
      navigate('auth');
      return;
    }
    setEditingId(null);
    const defaultCountry = user.country_code || (selectedCountry !== 'all' ? selectedCountry : 'MA');
    const matchedCountry = countries.find((c) => c.code === defaultCountry);
    setForm({
      category_id: fallbackCategories[0]?.id || 'cat-auto-cars',
      condition: 'used',
      brand: '',
      model: '',
      year: String(new Date().getFullYear()),
      mileage_km: '45000',
      fuel_type: 'diesel',
      transmission: 'manual',
      title_ar: '',
      description_ar: '',
      price: '',
      currency_code: matchedCountry?.default_currency || 'MAD',
      country_code: defaultCountry,
      city: user.city || '',
      contact_phone: user.phone || '',
      whatsapp_phone: user.phone || '',
      images: [],
    });
    setModalOpen(true);
  };

  const handleOpenEdit = (item: AutoListingWithOwner) => {
    setEditingId(item.id);
    setForm({
      category_id: item.category_id || fallbackCategories[0]?.id || 'cat-auto-cars',
      condition: item.condition === 'new' ? 'new' : 'used',
      brand: item.brand || '',
      model: item.model || '',
      year: String(item.year || new Date().getFullYear()),
      mileage_km: String(item.mileage_km ?? 0),
      fuel_type: item.fuel_type || 'diesel',
      transmission: item.transmission || 'manual',
      title_ar: item.title_ar || item.title_en || '',
      description_ar: item.description_ar || item.description_en || '',
      price: String(item.price || ''),
      currency_code: item.currency_code || 'MAD',
      country_code: item.country_code || 'MA',
      city: item.city || '',
      contact_phone: item.contact_phone || '',
      whatsapp_phone: item.whatsapp_phone || item.contact_phone || '',
      images: Array.isArray(item.images) ? [...item.images] : [],
    });
    setModalOpen(true);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        ...form,
        title_ar: form.title_ar.trim() || `${form.brand} ${form.model}`.trim(),
        price: Number(form.price),
        year: Number(form.year),
        mileage_km: Number(form.mileage_km) || 0,
        currency_code: form.currency_code || 'MAD',
      };
      if (editingId) {
        const res = await apiFetch<{ listing: AutoListingWithOwner }>(
          `/api/auto/listings/${encodeURIComponent(editingId)}`,
          {
            method: 'PUT',
            body: JSON.stringify(payload),
          }
        );
        pushToast(
          lang === 'ar' ? 'تم تحديث إعلان السيارة بنجاح' : 'Vehicle listing updated',
          'success'
        );
        if (detailItem?.id === editingId && res.listing) {
          setDetailItem((prev) => ({ ...(prev || {}), ...res.listing }));
        }
      } else {
        await apiFetch('/api/auto/listings', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        pushToast(
          lang === 'ar' ? 'تم نشر إعلان السيارة بنجاح' : 'Vehicle listing published',
          'success'
        );
      }
      setModalOpen(false);
      setEditingId(null);
      await fetchListings();
    } catch (err: any) {
      pushToast(err?.message || 'Error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleSave = async (listingId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!user) {
      pushToast(
        lang === 'ar' ? 'سجّل الدخول لحفظ الإعلانات' : 'Sign in to save listings',
        'info'
      );
      navigate('auth');
      return;
    }
    try {
      const res = await apiFetch<{ saved: boolean }>(
        `/api/auto/listings/${encodeURIComponent(listingId)}/save`,
        { method: 'POST' }
      );
      setListings((prev) =>
        prev.map((item) => (item.id === listingId ? { ...item, is_saved: res.saved } : item))
      );
      if (detailItem?.id === listingId) {
        setDetailItem((prev) => (prev ? { ...prev, is_saved: res.saved } : null));
      }
      pushToast(
        res.saved ? t.listings.savedListing : lang === 'ar' ? 'تمت الإزالة من المحفوظات' : 'Removed from saved',
        'success'
      );
    } catch (err: any) {
      pushToast(err?.message || 'Error', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteId) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/auto/listings/${encodeURIComponent(confirmDeleteId)}`, {
        method: 'DELETE',
      });
      pushToast(lang === 'ar' ? 'تم حذف إعلان السيارة' : 'Vehicle listing deleted', 'success');
      const wasViewing = detailItem?.id === confirmDeleteId;
      setConfirmDeleteId(null);
      await fetchListings();
      if (wasViewing) {
        navigate('auto', { autoId: null });
      }
    } catch (err: any) {
      pushToast(err?.message || 'Error', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  if (!sectionEnabled) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <Car className="w-12 h-12 mx-auto text-neutral-400" />
        <h1 className="text-2xl font-extrabold text-[#111111]">BAZAROOO Auto</h1>
        <p className="text-sm text-neutral-500">{t.sections.sectionDisabled}</p>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-6 py-8 pb-24 lg:pb-12 space-y-6">
      {/* Dedicated Car Details View (/auto/:id) */}
      {selectedAutoId ? (
        detailLoading ? (
          <div className="h-96 rounded-3xl bg-neutral-200 animate-pulse" />
        ) : !detailItem ? (
          <div className="bg-white rounded-3xl border border-neutral-200 p-12 text-center space-y-4">
            <Car className="w-10 h-10 mx-auto text-neutral-300" />
            <p className="text-base font-bold text-[#111111]">{t.common.noResults}</p>
            <button
              type="button"
              onClick={() => navigate('auto', { autoId: null })}
              className="px-5 py-2.5 rounded-xl bg-[#111111] text-white text-xs font-bold cursor-pointer"
            >
              {t.listings.backToList}
            </button>
          </div>
        ) : (
          <div className="space-y-6" data-testid="auto-detail-page">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => navigate('auto', { autoId: null })}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-neutral-200 hover:border-[#FF5A1F] text-xs font-bold text-[#111111] cursor-pointer"
              >
                <BackIcon className="w-4 h-4" />
                <span>{t.listings.backToList}</span>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="auto-detail-save-btn"
                  onClick={() => handleToggleSave(detailItem.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                    detailItem.is_saved
                      ? 'bg-[#FF5A1F] text-white border-[#FF5A1F]'
                      : 'bg-white border-neutral-200 text-[#111111] hover:border-[#FF5A1F]'
                  }`}
                >
                  <Bookmark className={`w-4 h-4 ${detailItem.is_saved ? 'fill-current' : ''}`} />
                  <span>{detailItem.is_saved ? t.listings.savedListing : t.listings.saveListing}</span>
                </button>
                <button
                  type="button"
                  data-testid="auto-detail-share-btn"
                  onClick={() =>
                    setSharePayload({
                      targetType: 'auto',
                      targetId: detailItem.id,
                      title: getLocalizedText(lang, detailItem.title_ar, detailItem.title_fr, detailItem.title_en),
                      subtitle: `${detailItem.brand} ${detailItem.model} (${detailItem.year}) · ${formatMoney(detailItem.price, detailItem.currency_code, currencies, lang)}`,
                      path: `/auto/${encodeURIComponent(detailItem.id)}`,
                      countryCode: detailItem.country_code,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-neutral-200 hover:border-[#FF5A1F] text-xs font-bold text-[#111111] cursor-pointer"
                >
                  <Share2 className="w-4 h-4 text-[#FF5A1F]" />
                  <span>{t.common.share}</span>
                </button>
                {user && (user.id === detailItem.owner_id || isAdminUser(user)) && (
                  <>
                    <button
                      type="button"
                      data-testid="auto-detail-edit-btn"
                      onClick={() => handleOpenEdit(detailItem)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>{t.common.edit}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="auto-detail-delete-btn"
                      onClick={() => setConfirmDeleteId(detailItem.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t.common.delete}</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 space-y-3">
                <div className="aspect-[16/10] rounded-3xl overflow-hidden bg-neutral-100 border border-neutral-200">
                  {detailItem.images?.[activePhotoIdx] || detailItem.images?.[0] ? (
                    <img
                      src={detailItem.images[activePhotoIdx] || detailItem.images[0]}
                      alt={detailItem.title_ar}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-neutral-300">
                      <Car className="w-16 h-16" />
                    </div>
                  )}
                </div>
                {detailItem.images && detailItem.images.length > 1 && (
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {detailItem.images.map((img, i) => (
                      <button
                        key={`${img}-${i}`}
                        type="button"
                        onClick={() => setActivePhotoIdx(i)}
                        className={`w-20 h-16 rounded-xl overflow-hidden border-2 shrink-0 cursor-pointer ${
                          activePhotoIdx === i ? 'border-[#FF5A1F]' : 'border-transparent opacity-75'
                        }`}
                      >
                        <img src={img} alt={`Photo ${i + 1}`} className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 bg-white rounded-3xl border border-neutral-200 p-6 space-y-5 h-fit">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold text-white ${
                      detailItem.condition === 'new' ? 'bg-emerald-600' : 'bg-[#111111]'
                    }`}
                  >
                    {detailItem.condition === 'new'
                      ? lang === 'ar'
                        ? 'جديدة'
                        : 'New'
                      : lang === 'ar'
                        ? 'مستعملة'
                        : 'Used'}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-neutral-100 text-neutral-700 text-[11px] font-bold">
                    {detailItem.brand} {detailItem.model}
                  </span>
                </div>

                <div>
                  <p className="text-3xl font-black text-[#FF5A1F] font-mono-num">
                    {formatMoney(detailItem.price, detailItem.currency_code, currencies, lang)}
                  </p>
                  <h1 className="text-xl font-extrabold text-[#111111] mt-2">
                    {getLocalizedText(lang, detailItem.title_ar, detailItem.title_fr, detailItem.title_en)}
                  </h1>
                  <p className="text-xs text-neutral-600 flex items-center gap-1.5 mt-2">
                    <MapPin className="w-4 h-4 text-[#FF5A1F] shrink-0" />
                    <span>
                      {getCountryFlagEmoji(detailItem.country_code)} {detailItem.city}
                    </span>
                  </p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-2xl bg-neutral-50 border border-neutral-200 text-xs">
                  <div>
                    <p className="text-neutral-500">{lang === 'ar' ? 'السنة' : 'Year'}</p>
                    <p className="font-bold font-mono-num mt-0.5">{detailItem.year}</p>
                  </div>
                  <div>
                    <p className="text-neutral-500">{lang === 'ar' ? 'المسافة' : 'Mileage'}</p>
                    <p dir="ltr" className="font-bold font-mono-num mt-0.5 text-start">{detailItem.mileage_km.toLocaleString()} km</p>
                  </div>
                  <div>
                    <p className="text-neutral-500">{lang === 'ar' ? 'الوقود' : 'Fuel'}</p>
                    <p className="font-bold mt-0.5 capitalize">{detailItem.fuel_type}</p>
                  </div>
                  <div>
                    <p className="text-neutral-500">{lang === 'ar' ? 'العلبة' : 'Gearbox'}</p>
                    <p className="font-bold mt-0.5 capitalize">{detailItem.transmission}</p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <h2 className="text-xs font-bold text-neutral-500">
                    {lang === 'ar' ? 'الوصف والمواصفات' : 'Description'}
                  </h2>
                  <p className="text-sm text-neutral-700 leading-relaxed whitespace-pre-line">
                    {getLocalizedText(
                      lang,
                      detailItem.description_ar,
                      detailItem.description_fr,
                      detailItem.description_en
                    ) || (lang === 'ar' ? 'لا يوجد وصف إضافي.' : 'No additional description.')}
                  </p>
                </div>

                <div className="pt-3 border-t border-neutral-200 space-y-3">
                  <div className="flex items-center gap-2 text-xs text-neutral-600">
                    <UserIcon className="w-4 h-4 text-[#FF5A1F]" />
                    <span className="font-bold text-[#111111]">
                      {detailItem.owner_name || 'BAZAROOO Member'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {sanitizePhoneHref(detailItem.contact_phone) && (
                      <a
                        href={sanitizePhoneHref(detailItem.contact_phone)!}
                        className="py-3 px-4 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                      >
                        <Phone className="w-4 h-4" />
                        <span dir="ltr">{detailItem.contact_phone}</span>
                      </a>
                    )}
                    <a
                      href={`https://wa.me/${(detailItem.whatsapp_phone || detailItem.contact_phone).replace(/[^\d]/g, '')}`}
                      target="_blank"
                      rel="noreferrer"
                      className="py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>WhatsApp</span>
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )
      ) : (
        <>
          {/* Header Banner */}
          <section className="rounded-3xl bg-[#111111] text-white p-6 md:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 text-[#FF5A1F] text-xs font-bold">
                <Car className="w-4 h-4" />
                <span>BAZAROOO Auto</span>
              </div>
              <h1 className="text-2xl md:text-3xl font-black">
                {lang === 'ar'
                  ? 'السيارات والمركبات — بيع وشراء السيارات'
                  : lang === 'fr'
                    ? 'Automobile — Achat & Vente de véhicules'
                    : 'Auto — Buy & Sell Vehicles'}
              </h1>
              <p className="text-xs md:text-sm text-neutral-300">
                {lang === 'ar'
                  ? 'ابحث حسب الماركة، الموديل، سنة الصنع، الوقود وناقل الحركة مع تواصل مباشر مع المعلن.'
                  : 'Filter by brand, model, year, fuel type, and transmission with direct seller contact.'}
              </p>
            </div>

            <button
              type="button"
              onClick={handleOpenCreate}
              data-testid="auto-add-listing-btn"
              className="px-5 py-3 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-sm font-bold flex items-center justify-center gap-2 shrink-0 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{t.listings.publishCarCta}</span>
            </button>
          </section>

          {/* Category Pills + Saved Filter */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                selectedCategory === 'all'
                  ? 'bg-[#111111] text-white'
                  : 'bg-white border border-neutral-200 text-neutral-700 hover:border-[#FF5A1F]'
              }`}
            >
              {lang === 'ar' ? 'كل المركبات' : lang === 'fr' ? 'Tous les véhicules' : 'All Vehicles'}
            </button>
            {fallbackCategories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedCategory(c.id)}
                className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                  selectedCategory === c.id
                    ? 'bg-[#111111] text-white'
                    : 'bg-white border border-neutral-200 text-neutral-700 hover:border-[#FF5A1F]'
                }`}
              >
                {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
              </button>
            ))}
            {user && (
              <button
                type="button"
                data-testid="auto-saved-only-btn"
                onClick={() => setSavedOnly((v) => !v)}
                className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-1.5 transition-colors ${
                  savedOnly
                    ? 'bg-[#FF5A1F] text-white'
                    : 'bg-white border border-neutral-200 text-neutral-700 hover:border-[#FF5A1F]'
                }`}
              >
                <Bookmark className={`w-3.5 h-3.5 ${savedOnly ? 'fill-current' : ''}`} />
                <span>{t.listings.savedOnly}</span>
              </button>
            )}
          </div>

          {/* Independent Search & Filters */}
          <div className="bg-white rounded-2xl border border-neutral-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-neutral-400 absolute top-1/2 -translate-y-1/2 start-3" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={lang === 'ar' ? 'ابحث بالماركة، الموديل أو المدينة...' : 'Search brand, model, city...'}
                className="w-full ps-9 pe-3 py-2.5 rounded-xl border border-neutral-200 text-xs focus:outline-none focus:border-[#FF5A1F]"
              />
            </div>

            <select
              value={conditionFilter}
              onChange={(e) => setConditionFilter(e.target.value as 'all' | 'new' | 'used')}
              aria-label={lang === 'ar' ? 'الحالة' : 'Condition'}
              className="px-3 py-2.5 rounded-xl border border-neutral-200 text-xs font-semibold bg-white"
            >
              <option value="all">{lang === 'ar' ? 'جديدة ومستعملة' : 'New & Used'}</option>
              <option value="used">{lang === 'ar' ? 'مستعملة' : lang === 'fr' ? 'Occasion' : 'Used'}</option>
              <option value="new">{lang === 'ar' ? 'جديدة' : lang === 'fr' ? 'Neuve' : 'New'}</option>
            </select>

            <select
              value={fuelFilter}
              onChange={(e) => setFuelFilter(e.target.value)}
              aria-label={lang === 'ar' ? 'الوقود' : 'Fuel'}
              className="px-3 py-2.5 rounded-xl border border-neutral-200 text-xs font-semibold bg-white"
            >
              <option value="all">{lang === 'ar' ? 'كل أنواع الوقود' : 'All Fuels'}</option>
              <option value="diesel">{lang === 'ar' ? 'ديزل' : 'Diesel'}</option>
              <option value="petrol">{lang === 'ar' ? 'بنزين' : 'Petrol'}</option>
              <option value="hybrid">{lang === 'ar' ? 'هجين' : 'Hybrid'}</option>
              <option value="electric">{lang === 'ar' ? 'كهربائي' : 'Electric'}</option>
            </select>

            <select
              value={transmissionFilter}
              onChange={(e) => setTransmissionFilter(e.target.value)}
              aria-label={lang === 'ar' ? 'ناقل الحركة' : 'Transmission'}
              className="px-3 py-2.5 rounded-xl border border-neutral-200 text-xs font-semibold bg-white"
            >
              <option value="all">{lang === 'ar' ? 'كل نواقل الحركة' : 'All Transmissions'}</option>
              <option value="automatic">{lang === 'ar' ? 'أوتوماتيك' : 'Automatic'}</option>
              <option value="manual">{lang === 'ar' ? 'يدوي' : 'Manual'}</option>
            </select>

            <div className="flex gap-2">
              <input
                type="number"
                value={minYear}
                onChange={(e) => setMinYear(e.target.value)}
                placeholder={lang === 'ar' ? 'من سنة' : 'Year+'}
                className="w-1/2 px-2.5 py-2.5 rounded-xl border border-neutral-200 text-xs font-mono-num"
              />
              <input
                type="number"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder={lang === 'ar' ? 'أقصى سعر' : 'Max'}
                className="w-1/2 px-2.5 py-2.5 rounded-xl border border-neutral-200 text-xs font-mono-num"
              />
            </div>
          </div>

          {/* Listings Grid */}
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-80 rounded-2xl bg-neutral-200 animate-pulse" />
              ))}
            </div>
          ) : displayedListings.length === 0 ? (
            <div className="bg-white rounded-3xl border border-neutral-200 p-12 text-center space-y-3">
              <Car className="w-10 h-10 mx-auto text-neutral-300" />
              <p className="text-sm font-bold text-[#111111]">
                {lang === 'ar' ? 'لا توجد إعلانات سيارات مطابقة حالياً.' : 'No matching auto listings yet.'}
              </p>
              <button
                type="button"
                onClick={handleOpenCreate}
                className="px-4 py-2 rounded-xl bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer"
              >
                {t.listings.publishCarCta}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {displayedListings.map((item) => {
                const title = getLocalizedText(lang, item.title_ar, item.title_fr, item.title_en);
                const cover = item.images?.[0];
                const canManage = user && (user.id === item.owner_id || isAdminUser(user));
                return (
                  <div
                    key={item.id}
                    className="bg-white rounded-2xl border border-neutral-200 overflow-hidden hover:border-[#FF5A1F] transition-colors flex flex-col"
                  >
                    <div
                      onClick={() => navigate('auto', { autoId: item.id })}
                      className="relative aspect-[16/10] bg-neutral-100 cursor-pointer"
                    >
                      {cover ? (
                        <img src={cover} alt={title} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-neutral-300">
                          <Car className="w-12 h-12" />
                        </div>
                      )}
                      <span
                        className={`absolute top-3 start-3 px-2.5 py-1 rounded-lg text-[11px] font-bold text-white ${
                          item.condition === 'new' ? 'bg-emerald-600' : 'bg-[#111111]'
                        }`}
                      >
                        {item.condition === 'new'
                          ? lang === 'ar'
                            ? 'جديدة'
                            : 'New'
                          : lang === 'ar'
                            ? 'مستعملة'
                            : 'Used'}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => handleToggleSave(item.id, e)}
                        aria-label={t.listings.saveListing}
                        data-testid={`auto-save-card-${item.id}`}
                        className={`absolute top-3 end-3 w-9 h-9 rounded-full flex items-center justify-center shadow cursor-pointer ${
                          item.is_saved
                            ? 'bg-[#FF5A1F] text-white'
                            : 'bg-white/90 text-[#111111] hover:text-[#FF5A1F]'
                        }`}
                      >
                        <Bookmark className={`w-4 h-4 ${item.is_saved ? 'fill-current' : ''}`} />
                      </button>
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                      <div className="space-y-1.5">
                        <p className="text-lg font-black text-[#FF5A1F] font-mono-num">
                          {formatMoney(item.price, item.currency_code, currencies, lang)}
                        </p>
                        <h3
                          onClick={() => navigate('auto', { autoId: item.id })}
                          className="text-sm font-extrabold text-[#111111] line-clamp-2 cursor-pointer hover:text-[#FF5A1F]"
                        >
                          {title}
                        </h3>
                        <p className="text-xs text-neutral-500 flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[#FF5A1F] shrink-0" />
                          <span>
                            {getCountryFlagEmoji(item.country_code)} {item.city} · {item.brand} {item.model}
                          </span>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-600 border-t border-neutral-100 pt-3">
                        <span className="flex items-center gap-1 font-mono-num">
                          <Calendar className="w-3.5 h-3.5 text-neutral-400" />
                          {item.year}
                        </span>
                        <span className="flex items-center gap-1 font-mono-num">
                          <Gauge className="w-3.5 h-3.5 text-neutral-400" />
                          {item.mileage_km.toLocaleString()} km
                        </span>
                        <span className="flex items-center gap-1">
                          <Fuel className="w-3.5 h-3.5 text-neutral-400" />
                          {item.fuel_type}
                        </span>
                        <span className="flex items-center gap-1">
                          <Settings2 className="w-3.5 h-3.5 text-neutral-400" />
                          {item.transmission}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => navigate('auto', { autoId: item.id })}
                          className="flex-1 py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer transition-colors"
                        >
                          {lang === 'ar' ? 'عرض التفاصيل والتواصل' : 'View Details & Contact'}
                        </button>
                        {canManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(item)}
                              aria-label={t.common.edit}
                              className="p-2.5 rounded-xl border border-neutral-200 hover:border-[#FF5A1F] text-neutral-700 cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              aria-label={t.common.delete}
                              className="p-2.5 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Create / Edit Auto Listing Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setModalOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleFormSubmit}
            data-testid="auto-form-modal"
            className="w-full max-w-xl bg-white rounded-3xl p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-[#111111]">
                {editingId
                  ? lang === 'ar'
                    ? 'تعديل إعلان السيارة'
                    : 'Edit Vehicle Listing'
                  : t.listings.publishCarCta}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-2 rounded-full hover:bg-neutral-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">{lang === 'ar' ? 'الفئة' : 'Category'}</label>
                <select
                  value={form.category_id}
                  onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-neutral-200 text-xs"
                >
                  {fallbackCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{lang === 'ar' ? 'الحالة' : 'Condition'}</label>
                <select
                  value={form.condition}
                  onChange={(e) => setForm({ ...form, condition: e.target.value as 'new' | 'used' })}
                  className="w-full px-3 py-2.5 rounded-xl border border-neutral-200 text-xs"
                >
                  <option value="used">{lang === 'ar' ? 'مستعملة' : 'Used'}</option>
                  <option value="new">{lang === 'ar' ? 'جديدة' : 'New'}</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">{lang === 'ar' ? 'الماركة' : 'Brand'}</label>
                <input
                  type="text"
                  required
                  value={form.brand}
                  onChange={(e) => setForm({ ...form, brand: e.target.value })}
                  placeholder="Dacia, Renault, BMW..."
                  className="w-full px-3 py-2.5 rounded-xl border border-neutral-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{lang === 'ar' ? 'الموديل' : 'Model'}</label>
                <input
                  type="text"
                  required
                  value={form.model}
                  onChange={(e) => setForm({ ...form, model: e.target.value })}
                  placeholder="Duster, Clio, X5..."
                  className="w-full px-3 py-2.5 rounded-xl border border-neutral-200 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">{lang === 'ar' ? 'عنوان الإعلان' : 'Title'}</label>
              <input
                type="text"
                required
                minLength={3}
                value={form.title_ar}
                onChange={(e) => setForm({ ...form, title_ar: e.target.value })}
                placeholder={lang === 'ar' ? 'مثال: رينو كليو 2022 بحالة ممتازة' : 'Example: Renault Clio 2022 Excellent'}
                className="w-full px-3 py-2.5 rounded-xl border border-neutral-200 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">{lang === 'ar' ? 'السعر' : 'Price'}</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-neutral-200 text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{t.common.currency}</label>
                <select
                  value={form.currency_code}
                  onChange={(e) => setForm({ ...form, currency_code: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-neutral-200 text-xs font-mono-num"
                >
                  {(currencies.length > 0 ? currencies : [{ code: 'MAD' }, { code: 'EUR' }, { code: 'USD' }]).map((cur) => (
                    <option key={cur.code} value={cur.code}>
                      {cur.code}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{lang === 'ar' ? 'السنة' : 'Year'}</label>
                <input
                  type="number"
                  required
                  min={1970}
                  max={2030}
                  value={form.year}
                  onChange={(e) => setForm({ ...form, year: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-neutral-200 text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{lang === 'ar' ? 'المسافة (كم)' : 'Mileage (km)'}</label>
                <input
                  type="number"
                  min={0}
                  value={form.mileage_km}
                  onChange={(e) => setForm({ ...form, mileage_km: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-neutral-200 text-xs font-mono-num"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">{lang === 'ar' ? 'الوقود' : 'Fuel'}</label>
                <select
                  value={form.fuel_type}
                  onChange={(e) => setForm({ ...form, fuel_type: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-neutral-200 text-xs"
                >
                  <option value="diesel">{lang === 'ar' ? 'ديزل' : 'Diesel'}</option>
                  <option value="petrol">{lang === 'ar' ? 'بنزين' : 'Petrol'}</option>
                  <option value="hybrid">{lang === 'ar' ? 'هجين' : 'Hybrid'}</option>
                  <option value="electric">{lang === 'ar' ? 'كهربائي' : 'Electric'}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{lang === 'ar' ? 'ناقل الحركة' : 'Transmission'}</label>
                <select
                  value={form.transmission}
                  onChange={(e) => setForm({ ...form, transmission: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-neutral-200 text-xs"
                >
                  <option value="manual">{lang === 'ar' ? 'يدوي' : 'Manual'}</option>
                  <option value="automatic">{lang === 'ar' ? 'أوتوماتيك' : 'Automatic'}</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">{lang === 'ar' ? 'الدولة' : 'Country'}</label>
                <select
                  value={form.country_code}
                  onChange={(e) => setForm({ ...form, country_code: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-neutral-200 text-xs"
                >
                  {countries.map((c) => (
                    <option key={c.code} value={c.code}>
                      {getCountryFlagEmoji(c.code)} {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{lang === 'ar' ? 'المدينة' : 'City'}</label>
                <input
                  type="text"
                  required
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-neutral-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{lang === 'ar' ? 'رقم الهاتف' : 'Phone'}</label>
                <input
                  type="tel"
                  required
                  value={form.contact_phone}
                  onChange={(e) => setForm({ ...form, contact_phone: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-neutral-200 text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">WhatsApp</label>
                <input
                  type="tel"
                  value={form.whatsapp_phone}
                  onChange={(e) => setForm({ ...form, whatsapp_phone: e.target.value })}
                  placeholder={form.contact_phone}
                  className="w-full px-3 py-2.5 rounded-xl border border-neutral-200 text-xs font-mono-num"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">{lang === 'ar' ? 'الوصف' : 'Description'}</label>
              <textarea
                rows={3}
                value={form.description_ar}
                onChange={(e) => setForm({ ...form, description_ar: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-neutral-200 text-xs"
              />
            </div>

            <div className="space-y-2">
              <MediaUploadControl
                kind="listing_media"
                accept="image/jpeg,image/png,image/webp"
                label={lang === 'ar' ? 'صور السيارة (متعددة)' : 'Vehicle Photos (Multiple)'}
                multiple
                onUploaded={(res) => setForm((prev) => ({ ...prev, images: [...prev.images, res.url] }))}
              />
              {form.images.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {form.images.map((img, idx) => (
                    <div key={`${img}-${idx}`} className="relative w-16 h-16 rounded-xl overflow-hidden border border-neutral-200">
                      <img src={img} alt={`Preview ${idx + 1}`} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            images: prev.images.filter((_, i) => i !== idx),
                          }))
                        }
                        aria-label="Remove photo"
                        className="absolute top-0.5 end-0.5 w-5 h-5 rounded-full bg-black/75 text-white flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              data-testid="auto-submit-btn"
              className="w-full py-3 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
            >
              {submitting
                ? t.common.loading
                : editingId
                  ? t.common.save
                  : lang === 'ar'
                    ? 'نشر إعلان السيارة'
                    : 'Publish Car Ad'}
            </button>
          </form>
        </div>
      )}

      {/* In-app Delete Confirmation Modal */}
      {confirmDeleteId && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          onClick={() => setConfirmDeleteId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            data-testid="auto-delete-confirm-modal"
            className="w-full max-w-sm bg-white rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <h3 className="text-base font-extrabold text-[#111111]">{t.listings.confirmDeleteTitle}</h3>
            <p className="text-xs text-neutral-600 leading-relaxed">{t.listings.confirmDeleteDesc}</p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-4 py-2 rounded-xl border border-neutral-300 text-xs font-bold cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                disabled={deleting}
                data-testid="auto-confirm-delete-btn"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
              >
                {t.common.delete}
              </button>
            </div>
          </div>
        </div>
      )}

      <ShareModal payload={sharePayload} onClose={() => setSharePayload(null)} />
    </div>
  );
}
