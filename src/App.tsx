import React, { Suspense, lazy } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Navbar } from './components/Navbar';
import { HomeView } from './components/HomeView';
import { VideoFeedView } from './components/VideoFeedView';
import { MarketplaceView } from './components/MarketplaceView';
import { ProductDetailView } from './components/ProductDetailView';
import { StoresView } from './components/StoresAndCreatorsView';
import { PlansAndCheckoutView } from './components/PlansAndCheckoutView';
import { InviteAcceptView } from './components/InviteAcceptView';
import { NotificationsView } from './components/NotificationsView';
import { AuthAndProfileView } from './components/AuthAndProfileView';
import { NotFoundView } from './components/NotFoundView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppLoadingSkeleton } from './components/AppLoadingSkeleton';
import { isAdminUser } from './shared/rbac';
import { PWAInstallBanner } from './components/PWAInstallBanner';
import { BazaroooLogo } from './components/BazaroooLogo';

const AffiliatePortalView = lazy(() =>
  import('./components/AffiliatePortalView').then((m) => ({ default: m.AffiliatePortalView }))
);
const SellerDashboardView = lazy(() =>
  import('./components/SellerDashboardView').then((m) => ({ default: m.SellerDashboardView }))
);
const AdminDashboardView = lazy(() =>
  import('./components/AdminDashboardView').then((m) => ({ default: m.AdminDashboardView }))
);
const EmployeeDashboardView = lazy(() =>
  import('./components/EmployeeDashboardView').then((m) => ({ default: m.EmployeeDashboardView }))
);
const ImmobilierView = lazy(() =>
  import('./components/ImmobilierView').then((m) => ({ default: m.ImmobilierView }))
);
const AutoView = lazy(() =>
  import('./components/AutoView').then((m) => ({ default: m.AutoView }))
);

function BazaroooShell() {
  const { user, page, lang, setLang, navigate, t, bootstrap, isBootstrapping } = useApp();
  const isFeed = page === 'feed';
  const enabledSections = bootstrap?.settings?.enabled_sections || {
    market: true,
    immobilier: true,
    auto: true,
    business: false,
  };

  if (isBootstrapping) {
    return <AppLoadingSkeleton />;
  }

  return (
    <div
      className={`min-h-screen flex flex-col overflow-x-clip ${
        isFeed ? 'bg-[#09090B] text-white' : 'bg-[#FAFAFA] text-[#111111]'
      }`}
    >
      <Navbar />
      <main className="flex-1 min-w-0">
        <Suspense fallback={<AppLoadingSkeleton compact />}>
          {page === 'feed' && <VideoFeedView />}
          {page === 'home' && <HomeView />}
          {page === 'marketplace' && <MarketplaceView />}
          {page === 'immobilier' && <ImmobilierView />}
          {page === 'auto' && <AutoView />}
          {page === 'product' && <ProductDetailView />}
          {page === 'stores' && <StoresView />}
          {page === 'affiliate' && <AffiliatePortalView />}
          {page === 'plans' && <PlansAndCheckoutView />}
          {page === 'seller' && <SellerDashboardView />}
          {page === 'employee' && <EmployeeDashboardView />}
          {page === 'invite' && <InviteAcceptView />}
          {page === 'notifications' && <NotificationsView />}
          {page === 'admin' && <AdminDashboardView />}
          {page === 'auth' && <AuthAndProfileView mode="auth" />}
          {page === 'profile' && <AuthAndProfileView mode="profile" />}
          {page === 'not_found' && <NotFoundView />}
        </Suspense>
      </main>

      <PWAInstallBanner />

      {!isFeed && (
        <footer className="border-t border-neutral-200 bg-white pb-24 lg:pb-8">
          <div className="max-w-7xl mx-auto px-4 md:px-6 py-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <BazaroooLogo size="md" withText subtitle={`${t.tagline} · ${t.taglineEn}`} tone="light" />

            <div className="flex flex-wrap items-center gap-5 text-xs font-medium text-neutral-600">
              <button type="button" onClick={() => navigate('feed')} className="hover:text-[#111111] cursor-pointer min-h-[36px]">
                {t.nav.home}
              </button>
              {enabledSections.market !== false && (
                <button type="button" onClick={() => navigate('marketplace')} className="hover:text-[#111111] cursor-pointer min-h-[36px]">
                  {t.nav.market}
                </button>
              )}
              {enabledSections.immobilier !== false && (
                <button type="button" onClick={() => navigate('immobilier')} className="hover:text-[#111111] cursor-pointer min-h-[36px]">
                  {t.nav.immobilier}
                </button>
              )}
              {enabledSections.auto !== false && (
                <button type="button" onClick={() => navigate('auto')} className="hover:text-[#111111] cursor-pointer min-h-[36px]">
                  {t.nav.auto}
                </button>
              )}
              <button type="button" onClick={() => navigate('stores')} className="hover:text-[#111111] cursor-pointer min-h-[36px]">
                {t.nav.stores}
              </button>
              <button type="button" onClick={() => navigate('plans')} className="hover:text-[#111111] cursor-pointer min-h-[36px]">
                {t.nav.plans}
              </button>
              <button
                type="button"
                data-testid="footer-affiliate-link"
                onClick={() => navigate('affiliate')}
                className="hover:text-[#111111] cursor-pointer min-h-[36px]"
              >
                {t.nav.affiliate}
              </button>
              {isAdminUser(user) && (
                <button type="button" onClick={() => navigate('admin')} className="hover:text-[#111111] cursor-pointer min-h-[36px]">
                  {t.nav.admin}
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {(['ar', 'fr', 'en'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLang(code)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer min-h-[36px] ${
                    lang === code
                      ? 'bg-[#111111] text-white'
                      : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
                  }`}
                >
                  {code === 'ar' ? 'العربية' : code === 'fr' ? 'FR' : 'EN'}
                </button>
              ))}
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <BazaroooShell />
      </AppProvider>
    </ErrorBoundary>
  );
}
