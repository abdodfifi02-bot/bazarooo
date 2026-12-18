import React, { useState } from 'react';
import {
  Bell,
  Building2,
  Car,
  Compass,
  Download,
  Film,
  Globe,
  Home,
  Link2,
  Menu,
  Package,
  Plus,
  ShieldCheck,
  Sparkles,
  Store as StoreIcon,
  User,
  X,
} from 'lucide-react';
import { useApp, type AppPage, type SellerTab } from '../context/AppContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { getLocalizedText } from '../lib/i18n';
import {
  hasRole,
  isAdminUser,
  isCustomerOnlyUser,
  isMerchantUser,
} from '../shared/rbac';
import { getCountryFlagEmoji } from '../shared/rules';
import { BazaroooLogo } from './BazaroooLogo';

export function Navbar() {
  const {
    user,
    myStore,
    lang,
    setLang,
    t,
    page,
    navigate,
    bootstrap,
    selectedCountry,
    setSelectedCountry,
    unreadCount,
    toasts,
    logout,
    activeReferralBanner,
    dismissReferralBanner,
    setInstallGuideOpen,
    setReelUploadModalOpen,
  } = useApp();
  const countries = bootstrap?.countries || [];
  const { canInstall, hasNativePrompt, isInstalled, promptInstall } = usePWAInstall();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);

  const handleInstallClick = async () => {
    if (hasNativePrompt) {
      const outcome = await promptInstall();
      if (outcome === 'accepted') return;
    }
    setInstallGuideOpen(true);
  };

  const isFeed = page === 'feed';

  const isAdmin = isAdminUser(user);
  const isMerchant = isMerchantUser(user) || Boolean(myStore);
  const isEmployee = hasRole(user, 'EMPLOYEE');
  const isAffiliate = hasRole(user, 'AFFILIATE');
  const isCustomerOnly = isCustomerOnlyUser(user);

  const enabledSections = bootstrap?.settings?.enabled_sections || {
    market: true,
    immobilier: true,
    auto: true,
    business: false,
  };

  const navLinks: Array<{ id: AppPage; label: string }> = [
    { id: 'feed', label: t.nav.home },
    ...(enabledSections.market !== false ? [{ id: 'marketplace' as AppPage, label: t.nav.market }] : []),
    ...(enabledSections.immobilier !== false ? [{ id: 'immobilier' as AppPage, label: t.nav.immobilier }] : []),
    ...(enabledSections.auto !== false ? [{ id: 'auto' as AppPage, label: t.nav.auto }] : []),
    { id: 'stores', label: t.nav.stores },
    { id: 'plans', label: t.nav.plans },
  ];

  const primaryAccountPage: AppPage = user
    ? isAdmin
      ? 'admin'
      : isMerchant
        ? 'seller'
        : isEmployee
          ? 'employee'
          : isAffiliate
            ? 'affiliate'
            : 'profile'
    : 'auth';

  const primaryAccountLabel = user
    ? isAdmin
      ? t.nav.admin
      : isMerchant
        ? t.nav.myStore
        : isEmployee
          ? lang === 'ar'
            ? 'فريق العمل'
            : 'Staff'
          : isAffiliate
            ? t.nav.affiliate
            : user.full_name.split(' ')[0]
    : t.nav.login;

  const canCreateStoreContent = isMerchant || isAdmin;

  const handleCreateAction = (targetTab: SellerTab) => {
    setCreateMenuOpen(false);
    if (canCreateStoreContent) {
      navigate('seller', { sellerTab: targetTab });
    } else if (isAffiliate) {
      navigate('affiliate');
    } else {
      navigate('auth');
    }
  };

  return (
    <>
      {activeReferralBanner && !activeReferralBanner.dismissed && (
        <div
          data-testid="referral-disclosure-banner"
          className="bg-[#111111] text-white border-b border-white/10 px-4 py-2 text-xs"
        >
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-2 py-0.5 rounded bg-[#FF5A1F] text-white font-mono-num font-bold shrink-0">
                REF: {activeReferralBanner.code}
              </span>
              <span className="text-neutral-200 truncate">
                {lang === 'ar'
                  ? 'وصلت عبر رابط دعوة BAZAROOO AFFILIATE — تُسجَّل الإحالة عند تسجيل حساب بائع جديد وتفعيل اشتراكه.'
                  : lang === 'fr'
                    ? 'Lien partenaire BAZAROOO AFFILIATE — attribué lors de l’inscription d’une nouvelle boutique vendeur.'
                    : 'Arrived via BAZAROOO AFFILIATE — attribution applies when registering a new Seller account and activating a subscription.'}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {!user && (
                <button
                  type="button"
                  onClick={() => navigate('auth')}
                  className="px-2.5 py-1 rounded bg-white text-[#111111] font-bold hover:bg-[#FF5A1F] hover:text-white cursor-pointer transition-colors"
                >
                  {lang === 'ar' ? 'ابدأ الآن' : 'Get Started'}
                </button>
              )}
              <button
                type="button"
                onClick={dismissReferralBanner}
                aria-label="Dismiss referral notice"
                className="p-1 rounded hover:bg-white/10 text-neutral-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top Header: hidden on mobile when on full-screen TikTok video feed, crisp on desktop & all secondary pages */}
      <header
        className={`${isFeed ? 'hidden lg:block' : 'block'} sticky top-0 z-40 backdrop-blur-md border-b transition-colors ${
          isFeed
            ? 'bg-[#0B0B0B]/95 border-white/10 text-white'
            : 'bg-white/95 border-neutral-200 text-[#111111]'
        }`}
      >
        <div className="max-w-[1380px] mx-auto px-3 sm:px-5 md:px-6 h-14 md:h-16 flex items-center justify-between gap-3 xl:gap-6">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => navigate('feed')}
            className="whitespace-nowrap shrink-0 cursor-pointer flex items-center"
          >
            <BazaroooLogo size="md" withText tone={isFeed ? 'dark' : 'light'} />
          </button>

          {/* Zone 2: Clean Typography Nav Links (Desktop) */}
          <nav
            aria-label="Primary navigation"
            className={`hidden lg:flex items-center justify-center gap-3 xl:gap-5 min-w-0 text-[12.5px] xl:text-[13px] font-medium ${
              isFeed ? 'text-neutral-300' : 'text-neutral-600'
            }`}
          >
            {navLinks.map((link) => {
              const active = page === link.id;
              return (
                <button
                  key={link.id}
                  type="button"
                  onClick={() => navigate(link.id)}
                  className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                    active
                      ? `${isFeed ? 'text-white' : 'text-[#111111]'} border-[#FF5A1F] font-semibold`
                      : `border-transparent ${isFeed ? 'hover:text-white' : 'hover:text-[#111111]'}`
                  }`}
                >
                  {link.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Country Switcher, Creation Trigger, Account & Mobile Menu Drawer Trigger */}
          <div className="flex items-center gap-1.5 xl:gap-2 shrink-0">
            {countries.length > 0 && (
              <label
                className={`hidden sm:inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border text-xs font-semibold ${
                  isFeed
                    ? 'bg-white/10 border-white/20 text-white'
                    : 'bg-neutral-50 border-neutral-200 text-[#111111]'
                }`}
              >
                <Globe className="w-3.5 h-3.5 text-[#FF5A1F] shrink-0" />
                <select
                  aria-label={t.common.country}
                  value={selectedCountry}
                  onChange={(e) => setSelectedCountry(e.target.value)}
                  className={`bg-transparent text-xs font-semibold focus:outline-none cursor-pointer max-w-[96px] ${
                    isFeed ? 'text-white [&>option]:text-[#111111]' : 'text-[#111111]'
                  }`}
                >
                  <option value="all">🌍 {t.common.allCountries}</option>
                  {countries.map((c) => (
                    <option key={c.code} value={c.code}>
                      {getCountryFlagEmoji(c.code)} {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {canInstall && !isInstalled && (
              <button
                type="button"
                onClick={handleInstallClick}
                aria-label={t.pwa.installBtn}
                data-testid="navbar-install-btn"
                className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-2 min-h-[36px] rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                  isFeed
                    ? 'border-white/20 text-white hover:bg-white/10'
                    : 'border-neutral-200 text-[#111111] hover:bg-neutral-100'
                }`}
              >
                <Download className="w-3.5 h-3.5 text-[#FF5A1F]" />
                <span className="hidden xl:inline">{t.pwa.installBtn}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setCreateMenuOpen(true)}
              aria-label={t.nav.add}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{t.nav.add}</span>
            </button>

            {user && (
              <>
                <button
                  type="button"
                  onClick={() => navigate('notifications')}
                  aria-label={t.nav.notifications}
                  className={`relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                    isFeed ? 'text-neutral-200 hover:bg-white/10' : 'text-neutral-700 hover:bg-neutral-100'
                  }`}
                >
                  <Bell className="w-5 h-5" />
                  {unreadCount > 0 && (
                    <span className="absolute top-1.5 end-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#FF5A1F] text-white text-[10px] font-bold flex items-center justify-center font-mono-num">
                      {unreadCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('profile')}
                  aria-label={t.nav.account}
                  className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                    page === 'profile'
                      ? isFeed
                        ? 'bg-white/15 text-[#FF5A1F]'
                        : 'bg-neutral-100 text-[#FF5A1F]'
                      : isFeed
                        ? 'text-neutral-200 hover:bg-white/10'
                        : 'text-neutral-700 hover:bg-neutral-100'
                  }`}
                >
                  <User className="w-5 h-5" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => navigate(primaryAccountPage)}
              className={`px-3.5 py-2 text-xs md:text-[13px] font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isFeed
                  ? 'bg-white text-[#111111] hover:bg-[#FF5A1F] hover:text-white'
                  : 'bg-[#111111] text-white hover:bg-[#FF5A1F]'
              }`}
            >
              {primaryAccountLabel}
            </button>

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open menu"
              className={`lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg cursor-pointer ${
                isFeed ? 'text-white hover:bg-white/10' : 'text-neutral-800 hover:bg-neutral-100'
              }`}
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Slide-over Navigation & Language Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex justify-end">
          <div className="w-80 max-w-[85vw] bg-white text-[#111111] h-full p-6 flex flex-col justify-between overflow-y-auto">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-neutral-200">
                <BazaroooLogo size="sm" withText tone="light" />
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close menu"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-neutral-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="mt-4 flex flex-col gap-1">
                {navLinks.map((link) => (
                  <button
                    key={link.id}
                    type="button"
                    onClick={() => {
                      navigate(link.id);
                      setDrawerOpen(false);
                    }}
                    className={`w-full text-start px-3 py-3 rounded-lg text-sm font-medium cursor-pointer ${
                      page === link.id
                        ? 'bg-neutral-100 text-[#111111] font-semibold'
                        : 'text-neutral-700 hover:bg-neutral-50'
                    }`}
                  >
                    {link.label}
                  </button>
                ))}
                {user && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        navigate('notifications');
                        setDrawerOpen(false);
                      }}
                      className="w-full text-start px-3 py-3 rounded-lg text-sm font-medium text-neutral-700 hover:bg-neutral-50 cursor-pointer flex items-center justify-between"
                    >
                      <span>{t.nav.notifications}</span>
                      {unreadCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-[#FF5A1F] text-white text-xs font-bold font-mono-num">
                          {unreadCount}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigate('profile');
                        setDrawerOpen(false);
                      }}
                      className="w-full text-start px-3 py-3 rounded-lg text-sm font-medium text-neutral-700 hover:bg-neutral-50 cursor-pointer"
                    >
                      {t.nav.account}
                    </button>
                    {isMerchant && (
                      <button
                        type="button"
                        onClick={() => {
                          navigate('seller');
                          setDrawerOpen(false);
                        }}
                        className="w-full text-start px-3 py-3 rounded-lg text-sm font-medium text-neutral-700 hover:bg-neutral-50 cursor-pointer"
                      >
                        {t.nav.myStore}
                      </button>
                    )}
                    {isEmployee && (
                      <button
                        type="button"
                        onClick={() => {
                          navigate('employee');
                          setDrawerOpen(false);
                        }}
                        className="w-full text-start px-3 py-3 rounded-lg text-sm font-semibold text-[#FF5A1F] hover:bg-orange-50 cursor-pointer flex items-center gap-2"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        <span>{lang === 'ar' ? 'بوابة الموظف' : 'Employee Portal'}</span>
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => {
                          navigate('admin');
                          setDrawerOpen(false);
                        }}
                        className="w-full text-start px-3 py-3 rounded-lg text-sm font-semibold text-[#FF5A1F] hover:bg-orange-50 cursor-pointer flex items-center gap-2"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        <span>{t.nav.admin}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        navigate('affiliate');
                        setDrawerOpen(false);
                      }}
                      className="w-full text-start px-3 py-3 rounded-lg text-sm font-medium text-neutral-700 hover:bg-neutral-50 cursor-pointer flex items-center gap-2"
                    >
                      <Link2 className="w-4 h-4 text-[#FF5A1F]" />
                      <span>{t.nav.affiliate}</span>
                    </button>
                  </>
                )}
              </div>

              <div className="mt-6 pt-4 border-t border-neutral-200">
                <p className="text-xs font-medium text-neutral-500 mb-2">{t.common.country}</p>
                <select
                  aria-label={t.common.country}
                  value={selectedCountry}
                  onChange={(e) => setSelectedCountry(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-semibold rounded-lg border border-neutral-200 bg-white text-[#111111]"
                >
                  <option value="all">🌍 {t.common.allCountries}</option>
                  {countries.map((c) => (
                    <option key={c.code} value={c.code}>
                      {getCountryFlagEmoji(c.code)} {getLocalizedText(lang, c.name_ar, c.name_fr, c.name_en)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="mt-4 pt-4 border-t border-neutral-200">
                <p className="text-xs font-medium text-neutral-500 mb-2">Language / اللغة</p>
                <div className="grid grid-cols-3 gap-2">
                  {(['ar', 'fr', 'en'] as const).map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setLang(code)}
                      className={`py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                        lang === code
                          ? 'bg-[#111111] text-white border-[#111111]'
                          : 'bg-white text-neutral-700 border-neutral-200'
                      }`}
                    >
                      {code === 'ar' ? 'العربية' : code === 'fr' ? 'FR' : 'EN'}
                    </button>
                  ))}
                </div>
              </div>
              {canInstall && !isInstalled && (
                <div className="mt-4">
                  <button
                    type="button"
                    data-testid="drawer-install-btn"
                    onClick={() => {
                      setDrawerOpen(false);
                      handleInstallClick();
                    }}
                    className="w-full py-2.5 px-3 min-h-[44px] rounded-xl bg-orange-50 border border-orange-200 text-[#FF5A1F] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>{t.pwa.installApp}</span>
                  </button>
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-neutral-200">
              {user ? (
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    setDrawerOpen(false);
                  }}
                  className="w-full py-2.5 text-sm font-semibold text-red-600 border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                >
                  {lang === 'ar' ? 'تسجيل الخروج' : lang === 'fr' ? 'Déconnexion' : 'Sign Out'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    navigate('auth');
                    setDrawerOpen(false);
                  }}
                  className="w-full py-2.5 text-sm font-semibold text-white bg-[#FF5A1F] rounded-lg cursor-pointer"
                >
                  {t.nav.login}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Creation Menu Sheet / Modal ("إضافة +") */}
      {createMenuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
          onClick={() => setCreateMenuOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white text-[#111111] rounded-t-3xl md:rounded-3xl p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-extrabold text-[#111111]">
                  {lang === 'ar'
                    ? 'إضافة محتوى على BAZAROOO'
                    : lang === 'fr'
                      ? 'Créer sur BAZAROOO'
                      : 'Create on BAZAROOO'}
                </h2>
                <p className="text-xs text-neutral-500 mt-0.5">
                  {lang === 'ar'
                    ? 'انشر قصصاً وفيديوهات قصيرة ومنتجات لمتجرك العالمي'
                    : lang === 'fr'
                      ? 'Publiez des stories, vidéos et produits pour votre boutique'
                      : 'Publish stories, short videos, products, and store content'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateMenuOpen(false)}
                aria-label="Close"
                className="w-10 h-10 rounded-full bg-neutral-100 hover:bg-neutral-200 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {user ? (
              <div className="space-y-2.5 max-h-[65vh] overflow-y-auto pe-1">
                {/* Available to ALL registered users: Publish Reel */}
                <button
                  type="button"
                  data-testid="create-menu-publish-reel"
                  onClick={() => {
                    setCreateMenuOpen(false);
                    setReelUploadModalOpen(true);
                    navigate('feed', { openReelModal: true });
                  }}
                  className="w-full p-4 rounded-2xl border border-neutral-200 hover:border-[#FF5A1F] hover:bg-orange-50/40 flex items-center gap-3.5 text-start cursor-pointer transition-colors"
                >
                  <span className="w-11 h-11 rounded-xl bg-[#FF5A1F] text-white flex items-center justify-center shrink-0">
                    <Film className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#111111]">{t.feed.publishReel}</p>
                    <p className="text-xs text-neutral-500">
                      {lang === 'ar'
                        ? 'ارفع فيديو ريل عمودي مباشرة (ربط المنتج اختياري)'
                        : lang === 'fr'
                          ? 'Publiez un Reel vidéo vertical (produit optionnel)'
                          : 'Upload a vertical video Reel (product link optional)'}
                    </p>
                  </div>
                </button>

                {enabledSections.immobilier !== false && (
                  <button
                    type="button"
                    onClick={() => {
                      setCreateMenuOpen(false);
                      navigate('immobilier');
                    }}
                    className="w-full p-4 rounded-2xl border border-neutral-200 hover:border-[#FF5A1F] hover:bg-orange-50/40 flex items-center gap-3.5 text-start cursor-pointer transition-colors"
                  >
                    <span className="w-11 h-11 rounded-xl bg-neutral-100 text-[#111111] flex items-center justify-center shrink-0">
                      <Building2 className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#111111]">{t.listings.publishPropertyCta}</p>
                      <p className="text-xs text-neutral-500">BAZAROOO Immobilier</p>
                    </div>
                  </button>
                )}

                {enabledSections.auto !== false && (
                  <button
                    type="button"
                    onClick={() => {
                      setCreateMenuOpen(false);
                      navigate('auto');
                    }}
                    className="w-full p-4 rounded-2xl border border-neutral-200 hover:border-[#FF5A1F] hover:bg-orange-50/40 flex items-center gap-3.5 text-start cursor-pointer transition-colors"
                  >
                    <span className="w-11 h-11 rounded-xl bg-neutral-100 text-[#111111] flex items-center justify-center shrink-0">
                      <Car className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#111111]">{t.listings.publishCarCta}</p>
                      <p className="text-xs text-neutral-500">BAZAROOO Auto</p>
                    </div>
                  </button>
                )}

                {canCreateStoreContent && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleCreateAction('stories')}
                      className="w-full p-4 rounded-2xl border border-neutral-200 hover:border-[#FF5A1F] hover:bg-orange-50/40 flex items-center gap-3.5 text-start cursor-pointer transition-colors"
                    >
                      <span className="w-11 h-11 rounded-xl bg-[#FF5A1F]/10 text-[#FF5A1F] flex items-center justify-center shrink-0">
                        <Sparkles className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#111111]">{t.stories.addStory}</p>
                        <p className="text-xs text-neutral-500">
                          {lang === 'ar'
                            ? 'انشر قصة 24 ساعة لمتجرك (المنتج اختياري)'
                            : lang === 'fr'
                              ? 'Publiez une story 24h pour votre boutique'
                              : 'Share a 24h store story (product optional)'}
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCreateAction('products')}
                      className="w-full p-4 rounded-2xl border border-neutral-200 hover:border-[#FF5A1F] hover:bg-orange-50/40 flex items-center gap-3.5 text-start cursor-pointer transition-colors"
                    >
                      <span className="w-11 h-11 rounded-xl bg-neutral-100 text-[#111111] flex items-center justify-center shrink-0">
                        <Package className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#111111]">
                          {lang === 'ar'
                            ? 'إضافة منتج جديد'
                            : lang === 'fr'
                              ? 'Ajouter un produit'
                              : 'Upload product'}
                        </p>
                        <p className="text-xs text-neutral-500">
                          {lang === 'ar'
                            ? 'أضف الصور والسعر والعملة والمخزون للسوق'
                            : 'Add photos, pricing, currency, and stock'}
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCreateAction('store')}
                      className="w-full p-4 rounded-2xl border border-neutral-200 hover:border-[#FF5A1F] hover:bg-orange-50/40 flex items-center gap-3.5 text-start cursor-pointer transition-colors"
                    >
                      <span className="w-11 h-11 rounded-xl bg-neutral-100 text-[#111111] flex items-center justify-center shrink-0">
                        <StoreIcon className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#111111]">
                          {lang === 'ar'
                            ? 'إدارة المتجر والفيديوهات'
                            : lang === 'fr'
                              ? 'Gérer la boutique & vidéos'
                              : 'Manage Store & Videos'}
                        </p>
                        <p className="text-xs text-neutral-500">
                          {lang === 'ar'
                            ? 'تحديث الشعار والفيديوهات والمنتجات المرتبطة'
                            : 'Customize store profile, videos, and linked products'}
                        </p>
                      </div>
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200 text-xs text-neutral-600 leading-relaxed">
                  {lang === 'ar'
                    ? 'سجّل الدخول أو أنشئ حساباً جديداً لنشر الفيديوهات القصيرة، العقارات، السيارات أو فتح متجرك.'
                    : 'Sign in or create an account to publish Reels, Real Estate ads, Car ads, or open your Store.'}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCreateMenuOpen(false);
                      navigate('auth');
                    }}
                    className="py-3 px-4 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-xs font-bold cursor-pointer"
                  >
                    {t.nav.login}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCreateMenuOpen(false);
                      navigate('plans');
                    }}
                    className="py-3 px-4 rounded-xl border border-neutral-300 text-[#111111] hover:bg-neutral-100 text-xs font-bold cursor-pointer"
                  >
                    {t.nav.plans}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mobile Floating / Translucent Bottom Navigation (<=64px height) */}
      <nav
        aria-label="Mobile bottom navigation"
        className={`lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 grid grid-cols-5 items-center backdrop-blur-md border-t transition-colors ${
          isFeed
            ? 'bg-black/75 border-white/15 text-white'
            : 'bg-white/95 border-neutral-200 text-[#111111]'
        }`}
      >
        <button
          type="button"
          onClick={() => navigate('feed')}
          className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            page === 'feed' ? 'text-[#FF5A1F]' : isFeed ? 'text-white/75' : 'text-neutral-500'
          }`}
        >
          <Home className="w-5 h-5" strokeWidth={page === 'feed' ? 2.25 : 1.75} />
          <span className="text-[10px] font-semibold truncate max-w-[64px]">{t.nav.home}</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('marketplace')}
          className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            page === 'marketplace' ? 'text-[#FF5A1F]' : isFeed ? 'text-white/75' : 'text-neutral-500'
          }`}
        >
          <Compass className="w-5 h-5" strokeWidth={page === 'marketplace' ? 2.25 : 1.75} />
          <span className="text-[10px] font-semibold truncate max-w-[64px]">{t.nav.explore}</span>
        </button>

        {/* Central "+" Creation Button */}
        <button
          type="button"
          onClick={() => setCreateMenuOpen(true)}
          aria-label={t.nav.add}
          className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 cursor-pointer"
        >
          <span className="w-11 h-8 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white flex items-center justify-center shadow-md">
            <Plus className="w-5 h-5" strokeWidth={2.5} />
          </span>
          <span className="text-[10px] font-bold text-[#FF5A1F] leading-none">{t.nav.add}</span>
        </button>

        <button
          type="button"
          onClick={() => navigate('stores')}
          className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            page === 'stores' ? 'text-[#FF5A1F]' : isFeed ? 'text-white/75' : 'text-neutral-500'
          }`}
        >
          <StoreIcon className="w-5 h-5" strokeWidth={page === 'stores' ? 2.25 : 1.75} />
          <span className="text-[10px] font-semibold truncate max-w-[64px]">{t.nav.stores}</span>
        </button>

        <button
          type="button"
          onClick={() => navigate(primaryAccountPage)}
          className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            page === primaryAccountPage ? 'text-[#FF5A1F]' : isFeed ? 'text-white/75' : 'text-neutral-500'
          }`}
        >
          <User className="w-5 h-5" strokeWidth={page === primaryAccountPage ? 2.25 : 1.75} />
          <span className="text-[10px] font-semibold truncate max-w-[64px]">
            {user ? t.nav.account : t.nav.login}
          </span>
        </button>
      </nav>

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed top-16 lg:top-auto lg:bottom-6 end-4 z-50 flex flex-col gap-2 max-w-sm"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`px-4 py-3 rounded-xl text-sm font-medium shadow-lg border ${
                toast.tone === 'error'
                  ? 'bg-red-950 text-white border-red-800'
                  : toast.tone === 'success'
                    ? 'bg-[#111111] text-white border-[#FF5A1F]'
                    : 'bg-[#111111] text-white border-neutral-800'
              }`}
            >
              {toast.text}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
