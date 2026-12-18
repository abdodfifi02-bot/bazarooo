import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Flag,
  Pause,
  Play,
  Plus,
  ShoppingBag,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { getLocalizedText } from '../lib/i18n';
import { formatMoney } from '../shared/rules';
import type { Product, Story } from '../shared/types';
import { ProductImage } from './ProductImage';
import { ReportModal, type ReportTarget } from './ReportModal';

export interface StorySlide extends Story {
  product: (Product & { final_price_mad: number }) | null;
  viewed: boolean;
}

export interface StoryGroup {
  store: {
    id: string;
    name: string;
    slug: string;
    username: string;
    logo_url: string | null;
    is_verified: boolean;
    country_code: string;
    currency_code: string;
  };
  stories: StorySlide[];
  hasUnviewed: boolean;
  latestAt: string;
}

export function getOrCreateViewerKey(): string {
  if (typeof window === 'undefined') return 'ssr-viewer';
  let k = window.localStorage.getItem('bazarooo_viewer_key');
  if (!k) {
    k = `v-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem('bazarooo_viewer_key', k);
  }
  return k;
}

export function StoriesBar({
  groups,
  onSelectGroup,
  onAddStoryClick,
  showAddForSeller = false,
  compact = false,
}: {
  groups: StoryGroup[];
  onSelectGroup: (groupIndex: number) => void;
  onAddStoryClick?: () => void;
  showAddForSeller?: boolean;
  compact?: boolean;
}) {
  const { t } = useApp();

  if (groups.length === 0 && !showAddForSeller) return null;

  return (
    <div
      className={`flex items-center gap-3 overflow-x-auto no-scrollbar ${
        compact ? 'py-1.5 px-3' : 'py-2.5 px-1'
      }`}
      aria-label={t.stories.barTitle}
    >
      {showAddForSeller && onAddStoryClick && (
        <button
          type="button"
          onClick={onAddStoryClick}
          className="flex flex-col items-center gap-1 shrink-0 cursor-pointer group"
        >
          <span
            className={`${
              compact ? 'w-12 h-12' : 'w-14 h-14'
            } rounded-full border-2 border-dashed border-[#FF5A1F] bg-[#FF5A1F]/15 text-[#FF5A1F] flex items-center justify-center group-hover:scale-105 transition-transform`}
          >
            <Plus className="w-5 h-5" />
          </span>
          <span
            className={`text-[10px] font-bold truncate max-w-[60px] ${
              compact ? 'text-white/90' : 'text-[#111111]'
            }`}
          >
            {t.stories.yourStory}
          </span>
        </button>
      )}

      {groups.map((grp, idx) => (
        <button
          key={grp.store.id}
          type="button"
          onClick={() => onSelectGroup(idx)}
          className="flex flex-col items-center gap-1 shrink-0 cursor-pointer group"
        >
          <span
            className={`${compact ? 'w-12 h-12' : 'w-14 h-14'} rounded-full p-[2px] transition-transform group-hover:scale-105 ${
              grp.hasUnviewed
                ? 'bg-gradient-to-tr from-[#FF5A1F] via-amber-400 to-[#FF5A1F]'
                : 'bg-neutral-500/60'
            }`}
          >
            <span className="block w-full h-full rounded-full overflow-hidden border-2 border-[#09090B] bg-neutral-800">
              <ProductImage
                src={grp.store.logo_url}
                alt={grp.store.name}
                className="w-full h-full object-cover"
              />
            </span>
          </span>
          <span
            className={`text-[10px] font-semibold truncate max-w-[60px] ${
              compact ? 'text-white drop-shadow' : 'text-neutral-700'
            }`}
          >
            {grp.store.name}
          </span>
        </button>
      ))}
    </div>
  );
}

export function StoryViewerModal({
  groups,
  initialGroupIndex,
  onClose,
  onStoryViewed,
}: {
  groups: StoryGroup[];
  initialGroupIndex: number | null;
  onClose: () => void;
  onStoryViewed?: (storyId: string, viewsCount: number) => void;
}) {
  const { lang, t, isRtl, bootstrap, navigate } = useApp();
  const [groupIdx, setGroupIdx] = useState<number>(initialGroupIndex ?? 0);
  const [slideIdx, setSlideIdx] = useState<number>(0);
  const [progress, setProgress] = useState<number>(0);
  const [paused, setPaused] = useState<boolean>(false);
  const [muted, setMuted] = useState<boolean>(true);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const currencies = bootstrap?.currencies || [];

  useEffect(() => {
    if (initialGroupIndex !== null) {
      setGroupIdx(initialGroupIndex);
      const grp = groups[initialGroupIndex];
      const firstUnviewed = grp?.stories.findIndex((s) => !s.viewed) ?? -1;
      setSlideIdx(firstUnviewed >= 0 ? firstUnviewed : 0);
      setProgress(0);
      setPaused(false);
    }
  }, [initialGroupIndex, groups]);

  const currentGroup = initialGroupIndex !== null ? groups[groupIdx] : null;
  const currentStory = currentGroup?.stories[slideIdx] || null;

  const goNext = useCallback(() => {
    if (!currentGroup) return;
    if (slideIdx < currentGroup.stories.length - 1) {
      setSlideIdx((s) => s + 1);
      setProgress(0);
    } else if (groupIdx < groups.length - 1) {
      setGroupIdx((g) => g + 1);
      setSlideIdx(0);
      setProgress(0);
    } else {
      onClose();
    }
  }, [currentGroup, slideIdx, groupIdx, groups.length, onClose]);

  const goPrev = useCallback(() => {
    if (slideIdx > 0) {
      setSlideIdx((s) => s - 1);
      setProgress(0);
    } else if (groupIdx > 0) {
      const prevGrp = groups[groupIdx - 1];
      setGroupIdx((g) => g - 1);
      setSlideIdx(Math.max(0, (prevGrp?.stories.length || 1) - 1));
      setProgress(0);
    } else {
      setProgress(0);
    }
  }, [slideIdx, groupIdx, groups]);

  // Record story view once per slide open
  useEffect(() => {
    if (initialGroupIndex === null || !currentStory) return;
    const viewerKey = getOrCreateViewerKey();
    apiFetch<{ views_count: number }>(`/api/stories/${encodeURIComponent(currentStory.id)}/view`, {
      method: 'POST',
      body: JSON.stringify({ viewer_key: viewerKey }),
    })
      .then((res) => {
        onStoryViewed?.(currentStory.id, res.views_count);
      })
      .catch(() => {});
  }, [initialGroupIndex, currentStory?.id]);

  // Auto-advance timer for image stories (video stories advance on timeupdate/ended)
  useEffect(() => {
    if (initialGroupIndex === null || !currentStory || paused || reportTarget) return;
    if (currentStory.media_type === 'video') return;

    const durationMs = 5500;
    const stepMs = 50;
    const timer = window.setInterval(() => {
      setProgress((prev) => {
        const next = prev + (stepMs / durationMs) * 100;
        if (next >= 100) {
          window.clearInterval(timer);
          goNext();
          return 100;
        }
        return next;
      });
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [initialGroupIndex, currentStory, paused, reportTarget, goNext]);

  // Keyboard navigation
  useEffect(() => {
    if (initialGroupIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') isRtl ? goPrev() : goNext();
      else if (e.key === 'ArrowLeft') isRtl ? goNext() : goPrev();
      else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [initialGroupIndex, isRtl, goNext, goPrev, onClose]);

  if (initialGroupIndex === null || !currentGroup || !currentStory) return null;

  const store = currentGroup.store;
  const linkedProduct = currentStory.product;
  const productTitle = linkedProduct
    ? getLocalizedText(lang, linkedProduct.title_ar, linkedProduct.title_fr, linkedProduct.title_en)
    : '';
  const curCode = linkedProduct?.currency_code || store.currency_code || 'MAD';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${store.name} — ${t.stories.barTitle}`}
      className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      {/* Desktop Prev/Next Arrows */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          isRtl ? goNext() : goPrev();
        }}
        aria-label="Previous story"
        className="hidden md:flex w-11 h-11 rounded-full bg-white/10 hover:bg-white/25 text-white items-center justify-center me-4 cursor-pointer"
      >
        <ChevronLeft className="w-6 h-6" />
      </button>

      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full h-full sm:h-[88vh] sm:max-h-[820px] sm:w-auto sm:aspect-[9/16] bg-[#111111] sm:rounded-3xl overflow-hidden shadow-2xl border border-white/10 flex flex-col justify-between"
      >
        {/* Story Media Background */}
        <div className="absolute inset-0 bg-black">
          {currentStory.media_type === 'video' ? (
            <video
              ref={videoRef}
              key={currentStory.id}
              src={currentStory.media_url}
              autoPlay
              muted={muted}
              playsInline
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                if (v.duration > 0) {
                  setProgress((v.currentTime / v.duration) * 100);
                }
              }}
              onEnded={goNext}
              className="w-full h-full object-cover"
            />
          ) : (
            <ProductImage
              src={currentStory.media_url}
              alt={currentStory.caption || store.name}
              className="w-full h-full object-cover"
            />
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/75 via-transparent to-black/85" />
        </div>

        {/* Left / Right Tap Zones */}
        <div className="absolute inset-0 z-10 flex">
          <button
            type="button"
            aria-label="Previous slide"
            onClick={isRtl ? goNext : goPrev}
            className="w-1/3 h-full cursor-pointer focus:outline-none"
          />
          <button
            type="button"
            aria-label={paused ? 'Resume story' : 'Pause story'}
            onClick={() => {
              setPaused((p) => {
                const next = !p;
                if (videoRef.current) {
                  next ? videoRef.current.pause() : videoRef.current.play().catch(() => {});
                }
                return next;
              });
            }}
            className="w-1/3 h-full cursor-pointer focus:outline-none"
          />
          <button
            type="button"
            aria-label="Next slide"
            onClick={isRtl ? goPrev : goNext}
            className="w-1/3 h-full cursor-pointer focus:outline-none"
          />
        </div>

        {/* Top Progress Bars + Store Header */}
        <div className="relative z-20 p-3.5 space-y-3">
          <div className="flex items-center gap-1">
            {currentGroup.stories.map((s, idx) => {
              const fill = idx < slideIdx ? 100 : idx === slideIdx ? progress : 0;
              return (
                <div key={s.id} className="flex-1 h-1 rounded-full bg-white/30 overflow-hidden">
                  <div
                    className="h-full bg-[#FF5A1F] transition-all duration-75"
                    style={{ width: `${Math.min(100, Math.max(0, fill))}%` }}
                  />
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 text-white">
            <button
              type="button"
              onClick={() => {
                onClose();
                navigate('stores', { storeId: store.slug || store.id });
              }}
              className="flex items-center gap-2.5 min-w-0 cursor-pointer"
            >
              <span className="w-9 h-9 rounded-full overflow-hidden border border-white/50 shrink-0 bg-neutral-800">
                <ProductImage src={store.logo_url} alt={store.name} className="w-full h-full object-cover" />
              </span>
              <div className="text-start min-w-0">
                <p className="text-xs font-extrabold flex items-center gap-1 truncate">
                  <span className="truncate">{store.name}</span>
                  {store.is_verified && <CheckCircle2 className="w-3.5 h-3.5 text-[#FF5A1F] shrink-0" />}
                </p>
                <p dir="ltr" className="text-[10px] text-white/75 font-code truncate">
                  @{store.username || store.slug}
                </p>
              </div>
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setPaused((p) => {
                    const next = !p;
                    if (videoRef.current) {
                      next ? videoRef.current.pause() : videoRef.current.play().catch(() => {});
                    }
                    return next;
                  });
                }}
                aria-label={paused ? 'Play' : 'Pause'}
                className="w-8 h-8 rounded-full bg-black/50 hover:bg-black/75 flex items-center justify-center cursor-pointer"
              >
                {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
              </button>
              {currentStory.media_type === 'video' && (
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted ? 'Unmute' : 'Mute'}
                  className="w-8 h-8 rounded-full bg-black/50 hover:bg-black/75 flex items-center justify-center cursor-pointer"
                >
                  {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setPaused(true);
                  setReportTarget({
                    targetType: 'story',
                    targetId: currentStory.id,
                    label: `${store.name} — ${currentStory.caption || t.stories.activeNow}`,
                  });
                }}
                aria-label={t.common.report}
                className="w-8 h-8 rounded-full bg-black/50 hover:bg-black/75 flex items-center justify-center cursor-pointer"
              >
                <Flag className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close story viewer"
                className="w-8 h-8 rounded-full bg-black/50 hover:bg-black/75 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Caption + Interactive Linked Product Sticker */}
        <div className="relative z-20 p-4 space-y-3 text-white">
          {currentStory.caption && (
            <p className="text-sm font-semibold leading-snug drop-shadow bg-black/40 backdrop-blur-xs px-3.5 py-2 rounded-xl border border-white/10">
              {currentStory.caption}
            </p>
          )}

          {linkedProduct && (
            <button
              type="button"
              onClick={() => {
                onClose();
                navigate('product', { productId: linkedProduct.id });
              }}
              className="w-full p-2.5 rounded-2xl bg-white text-[#111111] shadow-xl flex items-center justify-between gap-3 hover:bg-orange-50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-12 h-12 rounded-xl overflow-hidden bg-neutral-100 shrink-0">
                  <ProductImage
                    src={linkedProduct.images?.[0]}
                    alt={productTitle}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="text-start min-w-0">
                  <p className="text-xs font-extrabold truncate">{productTitle}</p>
                  <p className="text-sm font-extrabold text-[#FF5A1F] font-mono-num">
                    {formatMoney(linkedProduct.final_price_mad, curCode, currencies, lang)}
                  </p>
                </div>
              </div>
              <span className="px-3 py-2 rounded-xl bg-[#FF5A1F] text-white text-xs font-bold flex items-center gap-1 shrink-0">
                <ShoppingBag className="w-3.5 h-3.5" />
                <span>{t.stories.viewProductCta}</span>
              </span>
            </button>
          )}

          <div className="flex items-center justify-between text-[11px] text-white/75 font-mono-num">
            <span className="inline-flex items-center gap-1">
              <Eye className="w-3.5 h-3.5" />
              <span>
                {currentStory.views_count} {t.stories.viewsCount}
              </span>
            </span>
            <span>
              {slideIdx + 1} / {currentGroup.stories.length}
            </span>
          </div>
        </div>
      </div>

      {/* Desktop Next Arrow */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          isRtl ? goPrev() : goNext();
        }}
        aria-label="Next story"
        className="hidden md:flex w-11 h-11 rounded-full bg-white/10 hover:bg-white/25 text-white items-center justify-center ms-4 cursor-pointer"
      >
        <ChevronRight className="w-6 h-6" />
      </button>

      <ReportModal target={reportTarget} onClose={() => setReportTarget(null)} />
    </div>
  );
}
