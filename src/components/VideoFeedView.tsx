import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  Compass,
  Copy,
  ExternalLink,
  Flag,
  Heart,
  Link2,
  MessageCircle,
  MoreHorizontal,
  Play,
  Plus,
  Search,
  Share2,
  ShoppingBag,
  Store as StoreIcon,
  Trash2,
  Unlink,
  UserCheck,
  UserPlus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { getLocalizedText } from '../lib/i18n';
import { isAdminUser, isMerchantUser } from '../shared/rbac';
import {
  buildWhatsAppOrderUrl,
  filterFeedVideos,
  formatMoney,
  getCountryFlagEmoji,
} from '../shared/rules';
import type { Category, Product, ProductVideo, Store, VideoComment } from '../shared/types';
import { BazaroooLogo } from './BazaroooLogo';
import { FloatingReelProductCard } from './FloatingReelProductCard';
import { MediaUploadControl } from './MediaUploadControl';
import { ProductImage } from './ProductImage';
import { ReportModal, type ReportTarget } from './ReportModal';
import { ShareModal, type SharePayload } from './ShareModal';
import { StarRatingBadge } from './StarRating';
import {
  getOrCreateViewerKey,
  StoriesBar,
  StoryViewerModal,
  type StoryGroup,
} from './StoriesBarAndViewer';

interface FeedVideoItem extends ProductVideo {
  product: (Product & { final_price_mad: number }) | null;
  store: Store | null;
  category: Category | null;
  comments: VideoComment[];
  liked: boolean;
  saved: boolean;
  following_store: boolean;
}

export function VideoFeedView() {
  const {
    user,
    myStore,
    lang,
    setLang,
    t,
    bootstrap,
    selectedVideoId,
    selectedCountry,
    navigate,
    pushToast,
    dataVersion,
    bumpDataVersion,
    reelUploadModalOpen,
    setReelUploadModalOpen,
  } = useApp();
  const [videos, setVideos] = useState<FeedVideoItem[]>([]);
  const [hasMoreVideos, setHasMoreVideos] = useState(false);
  const [loadingMoreVideos, setLoadingMoreVideos] = useState(false);
  const [loading, setLoading] = useState(true);
  const [feedTab, setFeedTab] = useState<'for_you' | 'following'>('for_you');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [muted, setMuted] = useState(true);
  const [pausedMap, setPausedMap] = useState<Record<string, boolean>>({});
  const [commentDrawerId, setCommentDrawerId] = useState<string | null>(null);
  const [commentText, setCommentText] = useState('');
  const [moreMenuId, setMoreMenuId] = useState<string | null>(null);
  const [sharePayload, setSharePayload] = useState<SharePayload | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [storyGroups, setStoryGroups] = useState<StoryGroup[]>([]);
  const [activeStoryGroupIdx, setActiveStoryGroupIdx] = useState<number | null>(null);
  const [myStoreProducts, setMyStoreProducts] = useState<Product[]>([]);
  const [reelTitleInput, setReelTitleInput] = useState('');
  const [reelDescInput, setReelDescInput] = useState('');
  const [reelVideoUrlInput, setReelVideoUrlInput] = useState('');
  const [reelCoverUrlInput, setReelCoverUrlInput] = useState('');
  const [reelR2KeyInput, setReelR2KeyInput] = useState<string | null>(null);
  const [reelStreamUidInput, setReelStreamUidInput] = useState<string | null>(null);
  const [reelPlaybackUrlInput, setReelPlaybackUrlInput] = useState<string | null>(null);
  const [reelProductIdInput, setReelProductIdInput] = useState('');
  const [publishingReel, setPublishingReel] = useState(false);
  const [confirmDeleteReelId, setConfirmDeleteReelId] = useState<string | null>(null);
  const [reelActionBusy, setReelActionBusy] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});

  const VIDEO_PAGE_SIZE = 8;

  const currencies = bootstrap?.currencies || [];
  const countries = bootstrap?.countries || [];
  const categories = bootstrap?.categories || [];

  useEffect(() => {
    let active = true;
    setLoading(true);
    setActiveIndex(0);
    const viewerKey = encodeURIComponent(getOrCreateViewerKey());
    const cq = selectedCountry && selectedCountry !== 'all' ? `&country=${encodeURIComponent(selectedCountry)}` : '';
    Promise.all([
      apiFetch<{ videos: FeedVideoItem[]; hasMore?: boolean }>(
        `/api/videos?limit=${VIDEO_PAGE_SIZE}&offset=0${cq}`
      ),
      apiFetch<{ storeGroups?: StoryGroup[]; groups?: StoryGroup[] }>(`/api/stories?viewerKey=${viewerKey}`).catch(() => ({
        storeGroups: [],
        groups: [],
      })),
    ])
      .then(([vRes, sRes]) => {
        if (!active) return;
        setVideos(vRes.videos);
        setHasMoreVideos(Boolean(vRes.hasMore));
        setStoryGroups(sRes.storeGroups || sRes.groups || []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [dataVersion, user?.id, selectedCountry]);

  // Load merchant's own products when opening Reel upload modal or owner menu
  useEffect(() => {
    if (!user || (!isMerchantUser(user) && !myStore && !isAdminUser(user))) {
      setMyStoreProducts([]);
      return;
    }
    if (!reelUploadModalOpen && !moreMenuId) return;
    let active = true;
    apiFetch<{ products?: Product[] }>('/api/seller/overview')
      .then((res) => {
        if (active) setMyStoreProducts(res.products || []);
      })
      .catch(() => {
        if (active) setMyStoreProducts([]);
      });
    return () => {
      active = false;
    };
  }, [user, myStore, reelUploadModalOpen, moreMenuId]);

  const loadMoreVideos = async () => {
    if (loadingMoreVideos || !hasMoreVideos) return;
    setLoadingMoreVideos(true);
    try {
      const cq = selectedCountry && selectedCountry !== 'all' ? `&country=${encodeURIComponent(selectedCountry)}` : '';
      const res = await apiFetch<{ videos: FeedVideoItem[]; hasMore?: boolean }>(
        `/api/videos?limit=${VIDEO_PAGE_SIZE}&offset=${videos.length}${cq}`
      );
      setVideos((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        const next = res.videos.filter((x) => !seen.has(x.id));
        return [...prev, ...next];
      });
      setHasMoreVideos(Boolean(res.hasMore));
    } finally {
      setLoadingMoreVideos(false);
    }
  };

  const visibleVideos = useMemo(
    () => filterFeedVideos(videos, { tab: feedTab, query: searchQuery }),
    [videos, feedTab, searchQuery]
  );

  // Reset activeIndex cleanly when switching tabs or searching
  useEffect(() => {
    setActiveIndex(0);
    if (containerRef.current) {
      containerRef.current.scrollTo({ top: 0 });
    }
  }, [feedTab, searchQuery]);

  // Deep-link scroll to shared videoId
  useEffect(() => {
    if (!selectedVideoId || visibleVideos.length === 0) return;
    const idx = visibleVideos.findIndex((v) => v.id === selectedVideoId);
    if (idx >= 0) {
      setActiveIndex(idx);
      const container = containerRef.current;
      const el = container?.querySelector<HTMLElement>(`[data-video-index="${idx}"]`);
      el?.scrollIntoView({ behavior: 'instant' as ScrollBehavior });
    }
  }, [selectedVideoId, visibleVideos]);

  // Autoplay / pause real HTML5 videos when entering or leaving viewport
  useEffect(() => {
    const container = containerRef.current;
    if (!container || visibleVideos.length === 0) return;

    const cards = Array.from(container.querySelectorAll<HTMLElement>('[data-video-index]'));
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const idx = Number(entry.target.getAttribute('data-video-index'));
          const vid = visibleVideos[idx];
          if (!vid) continue;
          const videoEl = videoRefs.current[vid.id];
          if (entry.isIntersecting && entry.intersectionRatio >= 0.65) {
            setActiveIndex(idx);
            apiFetch(`/api/videos/${vid.id}/view`, { method: 'POST' }).catch(() => {});
            if (videoEl && !pausedMap[vid.id]) {
              videoEl.play().catch(() => {});
            }
          } else {
            if (videoEl) {
              videoEl.pause();
            }
          }
        }
      },
      { root: container, threshold: [0.25, 0.65] }
    );

    cards.forEach((c) => observer.observe(c));
    return () => observer.disconnect();
  }, [visibleVideos, pausedMap]);

  useEffect(() => {
    if (hasMoreVideos && !loadingMoreVideos && activeIndex >= visibleVideos.length - 2) {
      loadMoreVideos();
    }
  }, [activeIndex, visibleVideos.length, hasMoreVideos, loadingMoreVideos]);

  const scrollToIndex = (nextIdx: number) => {
    const container = containerRef.current;
    if (!container) return;
    const clamped = Math.max(0, Math.min(visibleVideos.length - 1, nextIdx));
    const el = container.querySelector<HTMLElement>(`[data-video-index="${clamped}"]`);
    el?.scrollIntoView({ behavior: 'smooth' });
  };

  const requireSignIn = () => {
    pushToast(
      lang === 'ar'
        ? 'سجّل الدخول للتفاعل مع الفيديوهات'
        : lang === 'fr'
          ? 'Connectez-vous pour interagir'
          : 'Sign in to interact with videos',
      'info'
    );
    navigate('auth');
  };

  const toggleLike = async (vid: FeedVideoItem) => {
    if (!user) return requireSignIn();
    try {
      const res = await apiFetch<{ liked: boolean; likes_count: number }>(
        `/api/videos/${vid.id}/like`,
        { method: 'POST' }
      );
      setVideos((prev) =>
        prev.map((v) => (v.id === vid.id ? { ...v, liked: res.liked, likes_count: res.likes_count } : v))
      );
    } catch (err: any) {
      pushToast(err?.message || 'Error', 'error');
    }
  };

  const toggleSave = async (vid: FeedVideoItem) => {
    if (!user) return requireSignIn();
    try {
      const res = await apiFetch<{ saved: boolean; saves_count: number }>(
        `/api/videos/${vid.id}/save`,
        { method: 'POST' }
      );
      setVideos((prev) =>
        prev.map((v) => (v.id === vid.id ? { ...v, saved: res.saved, saves_count: res.saves_count } : v))
      );
    } catch (err: any) {
      pushToast(err?.message || 'Error', 'error');
    }
  };

  const toggleFollowStore = async (vid: FeedVideoItem) => {
    if (!user) return requireSignIn();
    if (!vid.store) return;
    try {
      const res = await apiFetch<{ following: boolean; followers_count: number }>(
        `/api/stores/${vid.store.id}/follow`,
        { method: 'POST' }
      );
      setVideos((prev) =>
        prev.map((v) =>
          v.store?.id === vid.store?.id
            ? {
                ...v,
                following_store: res.following,
                store: v.store ? { ...v.store, followers_count: res.followers_count } : null,
              }
            : v
        )
      );
    } catch (err: any) {
      pushToast(err?.message || 'Error', 'error');
    }
  };

  const submitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return requireSignIn();
    if (!commentDrawerId || !commentText.trim()) return;
    try {
      const res = await apiFetch<{ comment: VideoComment; comments_count: number }>(
        `/api/videos/${commentDrawerId}/comments`,
        {
          method: 'POST',
          body: JSON.stringify({ text: commentText }),
        }
      );
      setVideos((prev) =>
        prev.map((v) =>
          v.id === commentDrawerId
            ? {
                ...v,
                comments: [res.comment, ...v.comments],
                comments_count: res.comments_count,
              }
            : v
        )
      );
      setCommentText('');
    } catch (err: any) {
      pushToast(err?.message || 'Error', 'error');
    }
  };

  const handleCopyVideoLink = async (vidId: string) => {
    const url = `${window.location.origin}/video/${encodeURIComponent(vidId)}`;
    try {
      await navigator.clipboard.writeText(url);
      pushToast(t.share.copiedToast, 'success');
    } catch {
      pushToast(url, 'info');
    }
    setMoreMenuId(null);
  };

  const handleOpenPublishReel = () => {
    if (!user) return requireSignIn();
    setReelUploadModalOpen(true);
  };

  const handlePublishReel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return requireSignIn();
    if (!reelVideoUrlInput && !reelPlaybackUrlInput) {
      pushToast(
        lang === 'ar' ? 'يرجى رفع ملف فيديو للريل أولاً' : 'Please upload a video file first',
        'error'
      );
      return;
    }
    setPublishingReel(true);
    try {
      await apiFetch('/api/reels', {
        method: 'POST',
        body: JSON.stringify({
          title_ar: reelTitleInput.trim() || reelDescInput.trim().slice(0, 60) || 'BAZAROOO Reel',
          description_ar: reelDescInput.trim(),
          description_fr: reelDescInput.trim(),
          description_en: reelDescInput.trim(),
          video_url: reelVideoUrlInput || reelPlaybackUrlInput,
          playback_url: reelPlaybackUrlInput,
          r2_key: reelR2KeyInput,
          stream_uid: reelStreamUidInput,
          cover_url: reelCoverUrlInput || null,
          poster_url: reelCoverUrlInput || undefined,
          product_id: reelProductIdInput || null,
        }),
      });
      setReelTitleInput('');
      setReelDescInput('');
      setReelVideoUrlInput('');
      setReelCoverUrlInput('');
      setReelR2KeyInput(null);
      setReelStreamUidInput(null);
      setReelPlaybackUrlInput(null);
      setReelProductIdInput('');
      setReelUploadModalOpen(false);
      pushToast(lang === 'ar' ? 'تم نشر الريل بنجاح!' : 'Reel published!', 'success');
      bumpDataVersion();
    } catch (err: any) {
      pushToast(err?.message || 'Failed to publish reel', 'error');
    } finally {
      setPublishingReel(false);
    }
  };

  const handleUnlinkReelProduct = async (vidId: string) => {
    setReelActionBusy(true);
    try {
      await apiFetch(`/api/reels/${encodeURIComponent(vidId)}`, {
        method: 'PUT',
        body: JSON.stringify({ product_id: null }),
      });
      setVideos((prev) =>
        prev.map((v) =>
          v.id === vidId ? { ...v, product_id: null, product: null } : v
        )
      );
      setMoreMenuId(null);
      pushToast(t.feed.linkedProductRemoved, 'success');
    } catch (err: any) {
      pushToast(err?.message || 'Error', 'error');
    } finally {
      setReelActionBusy(false);
    }
  };

  const handleRelinkReelProduct = async (vidId: string, nextProductId: string) => {
    setReelActionBusy(true);
    try {
      await apiFetch(`/api/reels/${encodeURIComponent(vidId)}`, {
        method: 'PUT',
        body: JSON.stringify({ product_id: nextProductId || null }),
      });
      setMoreMenuId(null);
      pushToast(
        nextProductId
          ? lang === 'ar'
            ? 'تم ربط المنتج بالريل بنجاح'
            : 'Product linked to Reel'
          : t.feed.linkedProductRemoved,
        'success'
      );
      bumpDataVersion();
    } catch (err: any) {
      pushToast(err?.message || 'Error', 'error');
    } finally {
      setReelActionBusy(false);
    }
  };

  const handleConfirmDeleteReel = async () => {
    if (!confirmDeleteReelId) return;
    setReelActionBusy(true);
    try {
      await apiFetch(`/api/reels/${encodeURIComponent(confirmDeleteReelId)}`, {
        method: 'DELETE',
      });
      setVideos((prev) => prev.filter((v) => v.id !== confirmDeleteReelId));
      setConfirmDeleteReelId(null);
      setMoreMenuId(null);
      pushToast(lang === 'ar' ? 'تم حذف الريل' : 'Reel deleted', 'success');
    } catch (err: any) {
      pushToast(err?.message || 'Error', 'error');
    } finally {
      setReelActionBusy(false);
    }
  };

  const currentVideo = visibleVideos[activeIndex] || null;
  const activeCommentVideo = videos.find((v) => v.id === commentDrawerId) || null;
  const activeMoreVideo = videos.find((v) => v.id === moreMenuId) || null;

  return (
    <div className="relative bg-[#09090B] h-[100dvh] lg:h-[calc(100dvh-4rem)] w-full overflow-hidden flex items-center justify-center">
      <div className="w-full max-w-7xl mx-auto h-full lg:px-6 flex items-center justify-center gap-6 xl:gap-10">
        {/* Desktop Left Discovery Panel (surrounding space without stretching the 9:16 reel) */}
        <aside className="hidden xl:flex flex-col justify-between w-64 h-[calc(100%-3rem)] py-4 shrink-0 text-white">
          <div className="space-y-6">
            <div>
              <p className="text-[11px] uppercase tracking-widest text-neutral-400 font-semibold mb-2">
                {t.feed.title}
              </p>
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => setFeedTab('for_you')}
                  className={`w-full text-start px-3.5 py-2.5 rounded-xl text-sm font-bold flex items-center justify-between cursor-pointer transition-colors ${
                    feedTab === 'for_you'
                      ? 'bg-[#FF5A1F] text-white'
                      : 'bg-white/5 text-neutral-300 hover:bg-white/10'
                  }`}
                >
                  <span>{t.feed.forYou}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFeedTab('following')}
                  className={`w-full text-start px-3.5 py-2.5 rounded-xl text-sm font-bold flex items-center justify-between cursor-pointer transition-colors ${
                    feedTab === 'following'
                      ? 'bg-[#FF5A1F] text-white'
                      : 'bg-white/5 text-neutral-300 hover:bg-white/10'
                  }`}
                >
                  <span>{t.feed.followingTab}</span>
                </button>
              </div>
            </div>

            <div>
              <p className="text-[11px] uppercase tracking-widest text-neutral-400 font-semibold mb-2">
                {t.nav.explore}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {categories.slice(0, 8).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => navigate('marketplace')}
                    className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-xs text-neutral-200 cursor-pointer transition-colors"
                  >
                    {getLocalizedText(lang, cat.name_ar, cat.name_fr, cat.name_en)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <BazaroooLogo size="xs" withText tone="dark" />
              <div className="flex items-center gap-1">
                {(['ar', 'fr', 'en'] as const).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setLang(code)}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                      lang === code ? 'bg-[#FF5A1F] text-white' : 'bg-white/10 text-neutral-300'
                    }`}
                  >
                    {code.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-xs text-neutral-400 leading-relaxed">
              {t.tagline} · {t.taglineEn}
            </p>
            <button
              type="button"
              onClick={handleOpenPublishReel}
              data-testid="feed-publish-reel-desktop-btn"
              className="w-full py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{t.feed.publishReel}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('marketplace')}
              className="w-full py-2 rounded-xl bg-white text-[#111111] hover:bg-neutral-100 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>{t.browseMarket}</span>
            </button>
          </div>
        </aside>

        {/* Center 9:16 Vertical Video Stage */}
        <div className="relative w-full h-full lg:h-[calc(100%-2rem)] lg:max-h-[840px] lg:w-auto lg:aspect-[9/16] lg:max-w-[440px] bg-black lg:rounded-3xl overflow-hidden lg:border lg:border-white/15 shadow-2xl shrink-0">
          {/* Transparent Overlaid Feed Header: BAZAROOO logo | Following | For You | Search + Stories Bar */}
          <div className="absolute top-0 inset-x-0 z-30 pt-3 px-4 pb-5 bg-gradient-to-b from-black/85 via-black/45 to-transparent pointer-events-none">
            <div className="flex items-center justify-between gap-2 pointer-events-auto">
              <button
                type="button"
                onClick={() => {
                  setFeedTab('for_you');
                  setSearchQuery('');
                  scrollToIndex(0);
                }}
                className="flex items-center cursor-pointer drop-shadow-sm shrink-0"
              >
                <BazaroooLogo size="xs" withText tone="dark" badgeClassName="w-7 h-7 rounded-lg" />
              </button>

              <div
                role="tablist"
                aria-label="Video feed mode"
                className="flex items-center gap-5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={feedTab === 'following'}
                  onClick={() => setFeedTab('following')}
                  className={`relative py-1 text-sm transition-colors cursor-pointer drop-shadow-sm ${
                    feedTab === 'following'
                      ? 'text-white font-extrabold'
                      : 'text-white/70 font-semibold hover:text-white'
                  }`}
                >
                  <span>{t.feed.followingTab}</span>
                  {feedTab === 'following' && (
                    <span className="absolute bottom-0 inset-x-1 h-0.5 rounded-full bg-[#FF5A1F]" />
                  )}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={feedTab === 'for_you'}
                  onClick={() => setFeedTab('for_you')}
                  className={`relative py-1 text-sm transition-colors cursor-pointer drop-shadow-sm ${
                    feedTab === 'for_you'
                      ? 'text-white font-extrabold'
                      : 'text-white/70 font-semibold hover:text-white'
                  }`}
                >
                  <span>{t.feed.forYou}</span>
                  {feedTab === 'for_you' && (
                    <span className="absolute bottom-0 inset-x-1 h-0.5 rounded-full bg-[#FF5A1F]" />
                  )}
                </button>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleOpenPublishReel}
                  data-testid="feed-publish-reel-btn"
                  aria-label={t.feed.publishReel}
                  className="w-9 h-9 rounded-full bg-[#FF5A1F] hover:bg-[#e54b14] text-white flex items-center justify-center shadow cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted ? 'Unmute' : 'Mute'}
                  className="w-9 h-9 rounded-full bg-black/45 hover:bg-black/65 text-white flex items-center justify-center backdrop-blur-xs cursor-pointer"
                >
                  {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => setSearchOpen((o) => !o)}
                  aria-label={t.feed.searchLabel}
                  className="w-9 h-9 rounded-full bg-black/45 hover:bg-black/65 text-white flex items-center justify-center backdrop-blur-xs cursor-pointer"
                >
                  <Search className="w-4 h-4" />
                </button>
              </div>
            </div>

            {searchOpen && (
              <div className="mt-2.5 flex items-center gap-2 pointer-events-auto">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-neutral-300 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t.common.searchPlaceholder}
                    className="w-full ps-9 pe-3 py-2 rounded-xl bg-black/75 border border-white/25 text-white placeholder:text-neutral-300 text-xs focus:outline-none focus:border-[#FF5A1F] backdrop-blur-md"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => navigate('marketplace')}
                  className="px-3 py-2 rounded-xl bg-[#FF5A1F] text-white text-xs font-bold whitespace-nowrap cursor-pointer"
                >
                  {t.nav.explore}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSearchOpen(false);
                  }}
                  aria-label="Close search"
                  className="w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Horizontal Store Stories Bar inside top overlay */}
            {(storyGroups.length > 0 || isMerchantUser(user) || isAdminUser(user)) && (
              <div className="mt-2 -mx-2 pointer-events-auto">
                <StoriesBar
                  groups={storyGroups}
                  compact
                  showAddForSeller={isMerchantUser(user) || isAdminUser(user)}
                  onAddStoryClick={() => navigate('seller', { sellerTab: 'stories' })}
                  onSelectGroup={(idx) => setActiveStoryGroupIdx(idx)}
                />
              </div>
            )}
          </div>

          {loading ? (
            <div className="w-full h-full flex items-center justify-center text-white text-sm">
              {t.common.loading}
            </div>
          ) : visibleVideos.length === 0 ? (
            <div
              data-testid="video-feed-empty"
              className="w-full h-full flex flex-col items-center justify-center px-6 text-center text-white space-y-5 bg-gradient-to-b from-neutral-950 via-[#09090B] to-black"
            >
              <div className="w-16 h-16 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center">
                <ShoppingBag className="w-8 h-8 text-[#FF5A1F]" />
              </div>
              <div className="space-y-2 max-w-xs">
                <h2 className="text-lg font-extrabold text-white">
                  {feedTab === 'following'
                    ? lang === 'ar'
                      ? 'لا توجد فيديوهات من متاجر متابَعة'
                      : lang === 'fr'
                        ? 'Aucune vidéo suivie'
                        : 'No followed store videos yet'
                    : lang === 'ar'
                      ? 'لا توجد فيديوهات منشورة حالياً'
                      : lang === 'fr'
                        ? 'Aucune vidéo publiée pour le moment'
                        : 'No product reels published yet'}
                </h2>
                <p className="text-xs text-neutral-300 leading-relaxed">
                  {feedTab === 'following'
                    ? lang === 'ar'
                      ? 'تابع متاجرك المفضلة أو انتقل إلى تبويب «لك» وتصفح السوق.'
                      : 'Follow your favorite stores, switch to For You, or browse the marketplace.'
                    : lang === 'ar'
                      ? 'استكشف المنتجات والمتاجر الحقيقية مباشرة أو ابدأ بنشر أول فيديو لمتجرك.'
                      : 'Explore live products and verified stores in the marketplace, or publish a reel from your seller studio.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {feedTab === 'following' && (
                  <button
                    type="button"
                    onClick={() => setFeedTab('for_you')}
                    className="px-5 py-2.5 min-h-[40px] rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-xs font-bold cursor-pointer transition-colors"
                  >
                    {t.feed.forYou}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate('marketplace')}
                  className="px-5 py-2.5 min-h-[40px] rounded-xl bg-white hover:bg-neutral-100 text-[#111111] text-xs font-bold cursor-pointer transition-colors"
                >
                  {t.browseMarket}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('stores')}
                  className="px-5 py-2.5 min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  {t.nav.stores}
                </button>
                {(isMerchantUser(user) || isAdminUser(user)) && (
                  <button
                    type="button"
                    onClick={() => navigate('seller', { sellerTab: 'videos' })}
                    className="px-5 py-2.5 min-h-[40px] rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-xs font-bold cursor-pointer transition-colors"
                  >
                    {lang === 'ar' ? 'نشر فيديو منتج' : 'Publish Video'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div
              ref={containerRef}
              className="w-full h-full overflow-y-scroll snap-y snap-mandatory touch-pan-y no-scrollbar"
            >
              {visibleVideos.map((vid, idx) => {
                const isPaused = Boolean(pausedMap[vid.id]);
                const shouldPreloadAuto = idx === activeIndex;
                const shouldPreloadMeta = Math.abs(idx - activeIndex) === 1;
                const productTitle = vid.product
                  ? getLocalizedText(lang, vid.product.title_ar, vid.product.title_fr, vid.product.title_en)
                  : getLocalizedText(lang, vid.title_ar, vid.title_fr, vid.title_en);
                const productDesc = vid.product
                  ? getLocalizedText(
                      lang,
                      vid.product.description_ar,
                      vid.product.description_fr,
                      vid.product.description_en
                    )
                  : '';
                const curCode = vid.product?.currency_code || vid.store?.currency_code || 'MAD';
                const storePrefix =
                  countries.find((c) => c.code === vid.store?.country_code)?.phone_prefix || '212';
                const productThumb = vid.product?.images?.[0] || vid.poster_url;

                const playableUrl = vid.playback_url || vid.video_url;
                const posterSrc = vid.cover_url || vid.poster_url;
                const reelDesc = getLocalizedText(
                  lang,
                  vid.description_ar || '',
                  vid.description_fr || '',
                  vid.description_en || ''
                );

                return (
                  <div
                    key={vid.id}
                    data-video-index={idx}
                    className="relative w-full h-full snap-start snap-always overflow-hidden bg-black"
                  >
                    {playableUrl ? (
                      <video
                        ref={(el) => {
                          videoRefs.current[vid.id] = el;
                        }}
                        src={playableUrl}
                        poster={posterSrc}
                        preload={shouldPreloadAuto ? 'auto' : shouldPreloadMeta ? 'metadata' : 'none'}
                        loop
                        muted={muted}
                        playsInline
                        onClick={() => {
                          const el = videoRefs.current[vid.id];
                          if (!el) return;
                          if (el.paused) {
                            el.play().catch(() => {});
                            setPausedMap((p) => ({ ...p, [vid.id]: false }));
                          } else {
                            el.pause();
                            setPausedMap((p) => ({ ...p, [vid.id]: true }));
                          }
                        }}
                        className="w-full h-full object-cover cursor-pointer"
                      />
                    ) : (
                      <div
                        onClick={() => setPausedMap((p) => ({ ...p, [vid.id]: !isPaused }))}
                        className="w-full h-full relative cursor-pointer overflow-hidden"
                      >
                        <ProductImage
                          src={posterSrc}
                          alt={productTitle}
                          className={`w-full h-full object-cover ${isPaused ? '' : 'animate-reel-motion'}`}
                        />
                      </div>
                    )}

                    {/* Center Pause Indicator */}
                    {isPaused && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-10">
                        <span className="w-16 h-16 rounded-full bg-black/55 backdrop-blur-sm text-white flex items-center justify-center">
                          <Play className="w-7 h-7 fill-current ms-0.5" />
                        </span>
                      </div>
                    )}

                    {/* Bottom & Top Contrast Gradient Scrim */}
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-black/35" />

                    {/* Right/End-Side Engagement Interaction Bar */}
                    <div className="absolute bottom-24 lg:bottom-8 end-3 flex flex-col items-center gap-3.5 text-white z-20">
                      {/* 1 & 2. Store / Creator Avatar + Follow Button */}
                      <div className="relative mb-1 flex flex-col items-center">
                        <button
                          type="button"
                          onClick={() =>
                            vid.store &&
                            navigate('stores', { storeId: vid.store.slug || vid.store.id })
                          }
                          aria-label={vid.store?.name || vid.author_name || 'Creator'}
                          className="w-11 h-11 rounded-full overflow-hidden border-2 border-white bg-neutral-800 cursor-pointer shadow-lg"
                        >
                          <ProductImage
                            src={vid.store?.logo_url || productThumb}
                            alt={vid.store?.name || vid.author_name || 'Creator'}
                            className="w-full h-full object-cover"
                          />
                        </button>
                        {vid.store && (
                          <button
                            type="button"
                            onClick={() => toggleFollowStore(vid)}
                            aria-label={vid.following_store ? t.common.following : t.common.follow}
                            className={`-mt-2.5 w-6 h-6 rounded-full flex items-center justify-center border border-black shadow cursor-pointer ${
                              vid.following_store
                                ? 'bg-emerald-500 text-white'
                                : 'bg-[#FF5A1F] text-white'
                            }`}
                          >
                            {vid.following_store ? (
                              <UserCheck className="w-3.5 h-3.5" />
                            ) : (
                              <UserPlus className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </div>

                      {/* 3. Like + Count */}
                      <button
                        type="button"
                        onClick={() => toggleLike(vid)}
                        aria-label={t.feed.like}
                        className="flex flex-col items-center gap-0.5 cursor-pointer min-w-[44px]"
                      >
                        <span
                          className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-sm transition-colors ${
                            vid.liked ? 'bg-[#FF5A1F] text-white' : 'bg-black/50 hover:bg-black/70 text-white'
                          }`}
                        >
                          <Heart className={`w-5 h-5 ${vid.liked ? 'fill-current' : ''}`} />
                        </span>
                        <span className="text-[11px] font-mono-num font-bold drop-shadow">
                          {vid.likes_count}
                        </span>
                      </button>

                      {/* 4. Comment + Count */}
                      <button
                        type="button"
                        onClick={() => setCommentDrawerId(vid.id)}
                        aria-label={t.feed.comment}
                        className="flex flex-col items-center gap-0.5 cursor-pointer min-w-[44px]"
                      >
                        <span className="w-11 h-11 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center backdrop-blur-sm">
                          <MessageCircle className="w-5 h-5" />
                        </span>
                        <span className="text-[11px] font-mono-num font-bold drop-shadow">
                          {vid.comments_count}
                        </span>
                      </button>

                      {/* 5. Favorite / Save + Count */}
                      <button
                        type="button"
                        onClick={() => toggleSave(vid)}
                        aria-label={t.feed.save}
                        className="flex flex-col items-center gap-0.5 cursor-pointer min-w-[44px]"
                      >
                        <span
                          className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-sm transition-colors ${
                            vid.saved ? 'bg-[#FF5A1F] text-white' : 'bg-black/50 hover:bg-black/70 text-white'
                          }`}
                        >
                          <Bookmark className={`w-5 h-5 ${vid.saved ? 'fill-current' : ''}`} />
                        </span>
                        <span className="text-[11px] font-mono-num font-bold drop-shadow">
                          {vid.saves_count}
                        </span>
                      </button>

                      {/* 6. Share */}
                      <button
                        type="button"
                        onClick={() =>
                          setSharePayload({
                            targetType: 'video',
                            targetId: vid.id,
                            title: getLocalizedText(lang, vid.title_ar, vid.title_fr, vid.title_en),
                            subtitle: vid.product
                              ? `${productTitle} · ${formatMoney(vid.product.final_price_mad, curCode, currencies, lang)}`
                              : vid.store?.name || 'BAZAROOO',
                            path: `/video/${vid.id}`,
                            countryCode: vid.store?.country_code,
                          })
                        }
                        aria-label={t.feed.share}
                        className="flex flex-col items-center gap-0.5 cursor-pointer min-w-[44px]"
                      >
                        <span className="w-11 h-11 rounded-full bg-black/50 hover:bg-[#FF5A1F] flex items-center justify-center backdrop-blur-sm transition-colors">
                          <Share2 className="w-5 h-5" />
                        </span>
                        <span className="text-[11px] font-semibold drop-shadow font-mono-num">
                          {(vid.shares_count ?? 0) > 0 ? vid.shares_count : t.feed.share}
                        </span>
                      </button>

                      {/* 7. More Options */}
                      <button
                        type="button"
                        onClick={() => setMoreMenuId(vid.id)}
                        aria-label={t.feed.moreOptions}
                        className="flex flex-col items-center gap-0.5 cursor-pointer min-w-[44px]"
                      >
                        <span className="w-10 h-10 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center backdrop-blur-sm">
                          <MoreHorizontal className="w-5 h-5" />
                        </span>
                      </button>
                    </div>

                    {/* Bottom Product & Store Overlay (kept safely above mobile bottom nav) */}
                    <div className="absolute bottom-20 lg:bottom-5 start-4 end-16 text-white z-20 space-y-2.5">
                      {/* Store Name & Creator Handle */}
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            vid.store &&
                            navigate('stores', { storeId: vid.store.slug || vid.store.id })
                          }
                          className={`text-sm font-extrabold flex items-center gap-1.5 drop-shadow ${
                            vid.store ? 'hover:underline cursor-pointer' : 'cursor-default'
                          }`}
                        >
                          <span>{vid.store?.name || vid.author_name || 'BAZAROOO'}</span>
                          {vid.store?.country_code && (
                            <span className="text-xs">{getCountryFlagEmoji(vid.store.country_code)}</span>
                          )}
                        </button>
                        {vid.media_kind === 'reel' && (
                          <span className="px-1.5 py-0.5 rounded bg-[#FF5A1F] text-[10px] font-bold uppercase text-white">
                            REEL
                          </span>
                        )}
                      </div>

                      {reelDesc && (
                        <p className="text-xs text-neutral-100 leading-snug line-clamp-2 drop-shadow">
                          {reelDesc}
                        </p>
                      )}

                      {Array.isArray(vid.hashtags) && vid.hashtags.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {vid.hashtags.slice(0, 4).map((tag) => (
                            <span
                              key={tag}
                              dir="ltr"
                              className="text-[11px] font-semibold text-white/90 bg-white/10 backdrop-blur-xs px-2 py-0.5 rounded-full"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Compact Floating Product Pill -> Expands into Blurred Card (hidden when !vid.product) */}
                      {vid.product ? (
                        <FloatingReelProductCard
                          product={vid.product}
                          lang={lang}
                          currencies={currencies}
                          viewProductLabel={t.officialTeam.viewProductPill}
                          minimizeLabel={t.officialTeam.minimizeCard}
                          isActiveSlide={idx === activeIndex}
                          slideKey={`${vid.id}-${activeIndex}`}
                          onOpenProduct={(productId) => navigate('product', { productId })}
                        />
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          {vid.store && (
                            <button
                              type="button"
                              onClick={() =>
                                navigate('stores', { storeId: vid.store!.slug || vid.store!.id })
                              }
                              className="px-4 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-xs font-extrabold flex items-center gap-1.5 shadow-lg cursor-pointer transition-colors"
                            >
                              <StoreIcon className="w-4 h-4" />
                              <span>{t.feed.viewStore}</span>
                            </button>
                          )}
                          {vid.store?.whatsapp_phone && (
                            <a
                              href={buildWhatsAppOrderUrl(
                                vid.store.whatsapp_phone,
                                vid.store.name,
                                0,
                                vid.store.name,
                                vid.affiliate_code,
                                curCode,
                                storePrefix
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3.5 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold backdrop-blur-xs"
                            >
                              {t.common.whatsappSeller}
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Desktop Right Control & Quick Product Panel */}
        <aside className="hidden md:flex flex-col items-center justify-center gap-4 shrink-0">
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => scrollToIndex(activeIndex - 1)}
              disabled={activeIndex === 0}
              aria-label="Previous video"
              className="w-11 h-11 rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-30 flex items-center justify-center cursor-pointer"
            >
              <ChevronUp className="w-5 h-5" />
            </button>
            <span className="text-xs text-neutral-400 text-center font-mono-num">
              {visibleVideos.length > 0 ? `${activeIndex + 1}/${visibleVideos.length}` : '0/0'}
            </span>
            <button
              type="button"
              onClick={() => scrollToIndex(activeIndex + 1)}
              disabled={activeIndex >= visibleVideos.length - 1}
              aria-label="Next video"
              className="w-11 h-11 rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-30 flex items-center justify-center cursor-pointer"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
          </div>

          {currentVideo?.product && (
            <div className="hidden lg:block w-56 p-4 rounded-2xl bg-white/5 border border-white/10 text-white space-y-3 mt-4">
              <div className="aspect-square rounded-xl overflow-hidden bg-neutral-900">
                <ProductImage
                  src={currentVideo.product.images?.[0] || currentVideo.poster_url}
                  alt={getLocalizedText(
                    lang,
                    currentVideo.product.title_ar,
                    currentVideo.product.title_fr,
                    currentVideo.product.title_en
                  )}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-bold line-clamp-2">
                  {getLocalizedText(
                    lang,
                    currentVideo.product.title_ar,
                    currentVideo.product.title_fr,
                    currentVideo.product.title_en
                  )}
                </p>
                {(currentVideo.product.rating_count || 0) > 0 && (
                  <StarRatingBadge
                    average={currentVideo.product.rating_avg}
                    count={currentVideo.product.rating_count}
                    dark
                  />
                )}
                <p className="text-sm font-extrabold text-[#FF5A1F] font-mono-num">
                  {formatMoney(
                    currentVideo.product.final_price_mad,
                    currentVideo.product.currency_code || currentVideo.store?.currency_code || 'MAD',
                    currencies,
                    lang
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('product', { productId: currentVideo.product!.id })}
                className="w-full py-2 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-xs font-bold cursor-pointer"
              >
                {t.common.viewProduct}
              </button>
            </div>
          )}
        </aside>
      </div>

      {/* Comments Drawer */}
      {activeCommentVideo && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-end md:items-center justify-center p-0 md:p-4"
          onClick={() => setCommentDrawerId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white text-[#111111] w-full max-w-md rounded-t-3xl md:rounded-2xl p-5 max-h-[75vh] flex flex-col"
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-200">
              <h3 className="text-base font-bold text-[#111111]">
                {t.feed.comment} ({activeCommentVideo.comments_count})
              </h3>
              <button
                type="button"
                onClick={() => setCommentDrawerId(null)}
                aria-label="Close comments"
                className="w-9 h-9 rounded-lg hover:bg-neutral-100 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto py-3 space-y-3">
              {activeCommentVideo.comments.length === 0 ? (
                <p className="text-sm text-neutral-500 text-center py-8">{t.common.noResults}</p>
              ) : (
                activeCommentVideo.comments.map((c) => (
                  <div key={c.id} className="pb-2.5 border-b border-neutral-100">
                    <p className="text-xs font-bold text-[#111111]">{c.author_name}</p>
                    <p className="text-sm text-neutral-700 mt-0.5">{c.text}</p>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={submitComment} className="pt-3 border-t border-neutral-200 flex gap-2">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder={t.feed.addComment}
                className="flex-1 px-3 py-2 text-sm border border-neutral-300 rounded-xl focus:outline-none focus:border-[#FF5A1F]"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#111111] text-white text-sm font-semibold hover:bg-[#FF5A1F] cursor-pointer"
              >
                {t.feed.send}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* More Options Action Sheet */}
      {activeMoreVideo && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-end md:items-center justify-center p-0 md:p-4"
          onClick={() => setMoreMenuId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white text-[#111111] w-full max-w-sm rounded-t-3xl md:rounded-2xl p-5 space-y-2.5"
          >
            <div className="flex items-center justify-between pb-2 border-b border-neutral-200">
              <p className="text-sm font-extrabold">{t.feed.moreOptions}</p>
              <button
                type="button"
                onClick={() => setMoreMenuId(null)}
                aria-label="Close options"
                className="w-8 h-8 rounded-lg hover:bg-neutral-100 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {activeMoreVideo.product && (
              <button
                type="button"
                onClick={() => {
                  const id = activeMoreVideo.product!.id;
                  setMoreMenuId(null);
                  navigate('product', { productId: id });
                }}
                className="w-full px-3.5 py-3 rounded-xl hover:bg-neutral-100 text-sm font-semibold flex items-center gap-3 cursor-pointer"
              >
                <ShoppingBag className="w-4 h-4 text-[#FF5A1F]" />
                <span>{t.common.viewProduct}</span>
              </button>
            )}
            {activeMoreVideo.store && (
              <button
                type="button"
                onClick={() => {
                  const sSlug = activeMoreVideo.store!.slug || activeMoreVideo.store!.id;
                  setMoreMenuId(null);
                  navigate('stores', { storeId: sSlug });
                }}
                className="w-full px-3.5 py-3 rounded-xl hover:bg-neutral-100 text-sm font-semibold flex items-center gap-3 cursor-pointer"
              >
                <StoreIcon className="w-4 h-4 text-[#111111]" />
                <span>{t.feed.viewStore}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleCopyVideoLink(activeMoreVideo.id)}
              className="w-full px-3.5 py-3 rounded-xl hover:bg-neutral-100 text-sm font-semibold flex items-center gap-3 cursor-pointer"
            >
              <Copy className="w-4 h-4 text-neutral-600" />
              <span>{t.feed.copyLink}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const targetTitle = getLocalizedText(
                  lang,
                  activeMoreVideo.title_ar,
                  activeMoreVideo.title_fr,
                  activeMoreVideo.title_en
                );
                const id = activeMoreVideo.id;
                setMoreMenuId(null);
                setReportTarget({
                  targetType: 'video',
                  targetId: id,
                  label: targetTitle,
                });
              }}
              className="w-full px-3.5 py-3 rounded-xl hover:bg-red-50 text-red-600 text-sm font-semibold flex items-center gap-3 cursor-pointer"
            >
              <Flag className="w-4 h-4" />
              <span>{t.common.report}</span>
            </button>
            {activeMoreVideo.store?.whatsapp_phone && activeMoreVideo.product && (
              <a
                href={buildWhatsAppOrderUrl(
                  activeMoreVideo.store.whatsapp_phone,
                  getLocalizedText(
                    lang,
                    activeMoreVideo.product.title_ar,
                    activeMoreVideo.product.title_fr,
                    activeMoreVideo.product.title_en
                  ),
                  activeMoreVideo.product.final_price_mad,
                  activeMoreVideo.store.name,
                  activeMoreVideo.affiliate_code,
                  activeMoreVideo.product.currency_code || activeMoreVideo.store.currency_code || 'MAD',
                  countries.find((c) => c.code === activeMoreVideo.store?.country_code)?.phone_prefix || '212'
                )}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMoreMenuId(null)}
                className="w-full px-3.5 py-3 rounded-xl hover:bg-neutral-100 text-sm font-semibold flex items-center gap-3"
              >
                <ExternalLink className="w-4 h-4 text-emerald-600" />
                <span>{t.common.whatsappSeller}</span>
              </a>
            )}

            {/* Owner / Admin Reel Management Actions */}
            {user && (user.id === activeMoreVideo.seller_id || isAdminUser(user)) && (
              <div className="pt-2 border-t border-neutral-200 space-y-2">
                {activeMoreVideo.product_id && (
                  <button
                    type="button"
                    disabled={reelActionBusy}
                    data-testid="feed-unlink-product-btn"
                    onClick={() => handleUnlinkReelProduct(activeMoreVideo.id)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-sm font-bold flex items-center gap-2.5 cursor-pointer"
                  >
                    <Unlink className="w-4 h-4" />
                    <span>{t.feed.removeLinkedProduct}</span>
                  </button>
                )}

                {myStoreProducts.length > 0 && (
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-neutral-500 px-1">
                      {t.feed.linkProductAction}
                    </label>
                    <div className="flex items-center gap-2">
                      <Link2 className="w-4 h-4 text-[#FF5A1F] shrink-0" />
                      <select
                        value={activeMoreVideo.product_id || ''}
                        disabled={reelActionBusy}
                        onChange={(e) => handleRelinkReelProduct(activeMoreVideo.id, e.target.value)}
                        className="flex-1 px-2.5 py-2 text-xs border border-neutral-300 rounded-xl bg-white"
                      >
                        <option value="">
                          {lang === 'ar' ? 'بدون منتج مرتبط' : 'No linked product'}
                        </option>
                        {myStoreProducts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {getLocalizedText(lang, p.title_ar, p.title_fr, p.title_en)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  disabled={reelActionBusy}
                  onClick={() => setConfirmDeleteReelId(activeMoreVideo.id)}
                  className="w-full px-3.5 py-2.5 rounded-xl hover:bg-red-50 text-red-600 text-sm font-semibold flex items-center gap-2.5 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{t.feed.deleteReelConfirmTitle}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Publish Reel Modal (Available to Any Logged-in User) */}
      {reelUploadModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
          onClick={() => setReelUploadModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            data-testid="publish-reel-modal"
            className="bg-white text-[#111111] w-full max-w-lg rounded-t-3xl md:rounded-3xl p-5 md:p-6 max-h-[90vh] overflow-y-auto space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-neutral-200">
              <h2 className="text-base font-extrabold text-[#111111]">
                {t.feed.publishReelTitle}
              </h2>
              <button
                type="button"
                onClick={() => setReelUploadModalOpen(false)}
                aria-label="Close modal"
                className="w-9 h-9 rounded-full hover:bg-neutral-100 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handlePublishReel} className="space-y-4">
              <MediaUploadControl
                kind="reel"
                accept="video/mp4,video/webm,video/quicktime"
                allowCamera
                testId="feed-reel-video-upload"
                label={lang === 'ar' ? 'رفع فيديو الريل (MP4/WebM/MOV)' : 'Upload Reel Video (MP4/WebM/MOV)'}
                previewUrl={reelPlaybackUrlInput || reelVideoUrlInput || undefined}
                previewType="video"
                onUploaded={(res) => {
                  setReelVideoUrlInput(res.url);
                  setReelR2KeyInput(res.r2Key || null);
                  setReelStreamUidInput(res.streamUid || null);
                  setReelPlaybackUrlInput(res.playbackUrl || null);
                }}
                onClear={() => {
                  setReelVideoUrlInput('');
                  setReelR2KeyInput(null);
                  setReelStreamUidInput(null);
                  setReelPlaybackUrlInput(null);
                }}
              />

              <input
                type="text"
                value={reelTitleInput}
                onChange={(e) => setReelTitleInput(e.target.value)}
                placeholder={t.feed.reelTitleOptional}
                className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl"
              />

              <textarea
                rows={2}
                value={reelDescInput}
                onChange={(e) => setReelDescInput(e.target.value)}
                placeholder={t.feed.reelDescPlaceholder}
                className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl"
              />

              {myStoreProducts.length > 0 && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-[#111111]">
                    {t.feed.linkProductOptional}
                  </label>
                  <select
                    value={reelProductIdInput}
                    onChange={(e) => setReelProductIdInput(e.target.value)}
                    data-testid="feed-reel-product-select"
                    className="w-full px-3 py-2.5 text-xs border border-neutral-300 rounded-xl bg-white"
                  >
                    <option value="">
                      {lang === 'ar' ? 'بدون منتج مرتبط (اختياري)' : 'No linked product (optional)'}
                    </option>
                    {myStoreProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {getLocalizedText(lang, p.title_ar, p.title_fr, p.title_en)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <MediaUploadControl
                kind="product_image"
                accept="image/jpeg,image/png,image/webp"
                label={lang === 'ar' ? 'صورة غلاف (اختياري)' : 'Cover Image (Optional)'}
                previewUrl={reelCoverUrlInput || undefined}
                previewType="image"
                onUploaded={(res) => setReelCoverUrlInput(res.url)}
                onClear={() => setReelCoverUrlInput('')}
              />

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReelUploadModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-neutral-300 text-xs font-bold cursor-pointer"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={publishingReel || (!reelVideoUrlInput && !reelPlaybackUrlInput)}
                  data-testid="feed-reel-submit-btn"
                  className="flex-1 py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-orange-600 disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
                >
                  {publishingReel ? t.common.loading : t.feed.publishReel}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* In-app Delete Reel Confirmation Modal */}
      {confirmDeleteReelId && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setConfirmDeleteReelId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white text-[#111111] w-full max-w-sm rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <h3 className="text-base font-extrabold text-[#111111]">
              {t.feed.deleteReelConfirmTitle}
            </h3>
            <p className="text-xs text-neutral-600 leading-relaxed">
              {t.feed.deleteReelConfirmDesc}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteReelId(null)}
                className="px-4 py-2 rounded-xl border border-neutral-300 text-xs font-bold cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                disabled={reelActionBusy}
                onClick={handleConfirmDeleteReel}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
              >
                {t.common.delete}
              </button>
            </div>
          </div>
        </div>
      )}

      <ShareModal payload={sharePayload} onClose={() => setSharePayload(null)} />
      <ReportModal target={reportTarget} onClose={() => setReportTarget(null)} />
      <StoryViewerModal
        groups={storyGroups}
        initialGroupIndex={activeStoryGroupIdx}
        onClose={() => setActiveStoryGroupIdx(null)}
        onStoryViewed={(storyId, viewsCount) => {
          setStoryGroups((prev) =>
            prev.map((grp) => {
              const stories = grp.stories.map((s) =>
                s.id === storyId ? { ...s, viewed: true, views_count: viewsCount } : s
              );
              return { ...grp, stories, hasUnviewed: stories.some((s) => !s.viewed) };
            })
          );
        }}
      />
    </div>
  );
}
