import React from 'react';
import { Download, Monitor, Smartphone, WifiOff, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { BazaroooLogo } from './BazaroooLogo';

export function PWAInstallBanner() {
  const { page, t, installGuideOpen, setInstallGuideOpen, pushToast } = useApp();
  const {
    canInstall,
    hasNativePrompt,
    isInstalled,
    isOnline,
    isIOS,
    dismissed,
    promptInstall,
    dismissPrompt,
  } = usePWAInstall();

  const handleInstallAction = async () => {
    if (hasNativePrompt) {
      const outcome = await promptInstall();
      if (outcome === 'accepted') {
        setInstallGuideOpen(false);
        return;
      }
    }
    setInstallGuideOpen(true);
  };

  return (
    <>
      {!isOnline && (
        <div
          role="status"
          className="fixed top-16 inset-x-0 z-50 mx-auto max-w-md px-4 pointer-events-none"
        >
          <div className="bg-[#111111] text-white border border-neutral-800 rounded-xl px-4 py-2.5 flex items-center gap-2.5 text-xs font-semibold shadow-lg pointer-events-auto">
            <WifiOff className="w-4 h-4 text-[#FF5A1F] shrink-0" />
            <span>
              {t.brand}: offline
            </span>
          </div>
        </div>
      )}

      {canInstall && !isInstalled && !dismissed && page !== 'feed' && (
        <div
          data-testid="pwa-install-banner"
          className="lg:hidden fixed bottom-20 start-3 end-3 mx-auto max-w-md z-40 bg-[#111111] text-white border border-neutral-800 rounded-2xl p-3 shadow-xl flex items-center gap-2.5"
        >
          <BazaroooLogo size="lg" className="shrink-0" badgeClassName="w-10 h-10 rounded-xl" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-extrabold">BAZAROOO</p>
            <p className="text-[11px] text-neutral-300 leading-snug line-clamp-2">{t.pwa.bannerDesc}</p>
          </div>
          <button
            type="button"
            onClick={handleInstallAction}
            data-testid="pwa-banner-install-btn"
            className="px-3 py-2 rounded-xl bg-[#FF5A1F] hover:bg-orange-600 text-white text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{t.pwa.installBtn}</span>
          </button>
          <button
            type="button"
            onClick={dismissPrompt}
            aria-label="Dismiss install banner"
            className="p-1.5 text-neutral-400 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {installGuideOpen && !isInstalled && (
        <div
          data-testid="pwa-install-modal"
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setInstallGuideOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white text-[#111111] rounded-t-3xl sm:rounded-3xl p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <BazaroooLogo size="lg" />
                <div>
                  <h2 className="text-base font-extrabold text-[#111111]">{t.pwa.modalTitle}</h2>
                  <p className="text-xs text-neutral-500 mt-0.5">{t.pwa.modalSubtitle}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInstallGuideOpen(false)}
                aria-label={t.pwa.close}
                className="w-10 h-10 rounded-full bg-neutral-100 hover:bg-neutral-200 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {hasNativePrompt ? (
              <div className="p-4 rounded-2xl bg-orange-50 border border-orange-200 space-y-3">
                <p className="text-xs font-semibold text-[#111111]">{t.pwa.readyNow}</p>
                <button
                  type="button"
                  onClick={async () => {
                    const out = await promptInstall();
                    if (out === 'accepted') {
                      pushToast(t.pwa.installNow, 'success');
                    }
                    setInstallGuideOpen(false);
                  }}
                  className="w-full py-3 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>{t.pwa.installNow}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div
                  className={`p-3.5 rounded-2xl border text-xs leading-relaxed flex items-start gap-3 ${
                    isIOS ? 'border-[#FF5A1F] bg-orange-50/50' : 'border-neutral-200 bg-neutral-50'
                  }`}
                >
                  <Smartphone className="w-4 h-4 text-[#FF5A1F] shrink-0 mt-0.5" />
                  <p className="text-neutral-700">{t.pwa.iosSteps}</p>
                </div>
                <div
                  className={`p-3.5 rounded-2xl border text-xs leading-relaxed flex items-start gap-3 ${
                    !isIOS ? 'border-[#FF5A1F] bg-orange-50/50' : 'border-neutral-200 bg-neutral-50'
                  }`}
                >
                  <Monitor className="w-4 h-4 text-[#111111] shrink-0 mt-0.5" />
                  <p className="text-neutral-700">{t.pwa.androidDesktopSteps}</p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setInstallGuideOpen(false)}
              className="w-full py-2.5 rounded-xl border border-neutral-300 text-xs font-bold text-[#111111] hover:bg-neutral-50 cursor-pointer"
            >
              {t.pwa.close}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
