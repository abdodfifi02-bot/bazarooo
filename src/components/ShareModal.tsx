import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Instagram,
  MessageCircle,
  Send,
  Share2,
  Smartphone,
  Video,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../lib/api';
import { buildShareLinks } from '../shared/rules';
import type { SharePlatform, ShareTargetType } from '../shared/types';

export interface SharePayload {
  targetType: ShareTargetType;
  targetId: string;
  title: string;
  subtitle?: string;
  path: string;
  countryCode?: string;
}

export function ShareModal({
  payload,
  onClose,
}: {
  payload: SharePayload | null;
  onClose: () => void;
}) {
  const { lang, t, pushToast } = useApp();
  const [copied, setCopied] = useState(false);
  const [hintText, setHintText] = useState<string | null>(null);

  useEffect(() => {
    setCopied(false);
    setHintText(null);
  }, [payload?.targetId, payload?.targetType]);

  useEffect(() => {
    if (!payload) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [payload, onClose]);

  if (!payload) return null;

  const fullUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${payload.path.startsWith('/') ? payload.path : `/${payload.path}`}`
      : payload.path;

  const links = buildShareLinks({
    url: fullUrl,
    title: payload.title,
    text: payload.subtitle,
  });

  const recordShare = (platform: SharePlatform) => {
    apiFetch('/api/shares', {
      method: 'POST',
      body: JSON.stringify({
        target_type: payload.targetType,
        target_id: payload.targetId,
        platform,
        country_code: payload.countryCode || undefined,
      }),
    }).catch(() => {});
  };

  const copyCanonicalUrl = async (platform: SharePlatform = 'copy_link', customHint?: string) => {
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      recordShare(platform);
      if (customHint) {
        setHintText(customHint);
        pushToast(customHint, 'info');
      } else {
        pushToast(t.share.copiedToast, 'success');
      }
      setTimeout(() => setCopied(false), 2500);
    } catch {
      pushToast(fullUrl, 'info');
    }
  };

  const handleNativeShare = async () => {
    recordShare('native');
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: payload.title,
          text: payload.subtitle || payload.title,
          url: fullUrl,
        });
      } catch {
        // user cancelled
      }
    } else {
      await copyCanonicalUrl('native');
    }
  };

  const externalButtons: Array<{
    id: 'whatsapp' | 'facebook' | 'messenger' | 'telegram' | 'x';
    label: string;
    href: string;
    accent: string;
  }> = [
    { id: 'whatsapp', label: 'WhatsApp', href: links.whatsapp, accent: 'bg-emerald-600 text-white' },
    { id: 'facebook', label: 'Facebook', href: links.facebook, accent: 'bg-blue-600 text-white' },
    { id: 'messenger', label: 'Messenger', href: links.messenger, accent: 'bg-sky-500 text-white' },
    { id: 'telegram', label: 'Telegram', href: links.telegram, accent: 'bg-sky-600 text-white' },
    { id: 'x', label: 'X / Twitter', href: links.x, accent: 'bg-[#111111] text-white' },
  ];

  const supportsNative = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.share.title}
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-2xl p-6 space-y-5 border border-neutral-200 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-lg font-extrabold text-[#111111] flex items-center gap-2">
              <Share2 className="w-4 h-4 text-[#FF5A1F]" />
              <span>{t.share.title}</span>
            </h3>
            <p className="text-xs text-neutral-500 mt-1 truncate">{payload.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="w-9 h-9 rounded-lg hover:bg-neutral-100 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Social Platform Grid */}
        <div className="grid grid-cols-2 gap-2.5">
          {externalButtons.map((btn) => (
            <a
              key={btn.id}
              href={btn.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => recordShare(btn.id)}
              className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-neutral-200 hover:border-[#FF5A1F] bg-white text-xs font-bold text-[#111111] transition-colors min-w-0"
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className={`w-6 h-6 rounded-lg flex items-center justify-center text-[11px] font-extrabold shrink-0 ${btn.accent}`}>
                  {btn.id === 'whatsapp' ? (
                    <MessageCircle className="w-3.5 h-3.5" />
                  ) : btn.id === 'telegram' ? (
                    <Send className="w-3.5 h-3.5" />
                  ) : (
                    btn.label.slice(0, 1)
                  )}
                </span>
                <span className="truncate">{btn.label}</span>
              </span>
              <ExternalLink className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
            </a>
          ))}

          {/* Instagram: honest link copy + guide */}
          <button
            type="button"
            onClick={() => copyCanonicalUrl('instagram', t.share.instagramHint)}
            className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-neutral-200 hover:border-[#FF5A1F] bg-white text-xs font-bold text-[#111111] cursor-pointer transition-colors min-w-0"
          >
            <span className="flex items-center gap-2 min-w-0">
              <span className="w-6 h-6 rounded-lg bg-gradient-to-tr from-amber-500 via-pink-600 to-purple-600 text-white flex items-center justify-center shrink-0">
                <Instagram className="w-3.5 h-3.5" />
              </span>
              <span className="truncate">Instagram</span>
            </span>
            <Copy className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
          </button>

          {/* TikTok: honest link copy + guide */}
          <button
            type="button"
            onClick={() => copyCanonicalUrl('tiktok', t.share.tiktokHint)}
            className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-neutral-200 hover:border-[#FF5A1F] bg-white text-xs font-bold text-[#111111] cursor-pointer transition-colors min-w-0"
          >
            <span className="flex items-center gap-2 min-w-0">
              <span className="w-6 h-6 rounded-lg bg-black text-white flex items-center justify-center shrink-0">
                <Video className="w-3.5 h-3.5" />
              </span>
              <span className="truncate">TikTok</span>
            </span>
            <Copy className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
          </button>
        </div>

        {hintText && (
          <div className="p-3 rounded-xl bg-orange-50 border border-orange-200 text-xs text-orange-950 font-medium">
            {hintText}
          </div>
        )}

        {/* Copy Link Bar */}
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              dir="ltr"
              value={fullUrl}
              aria-label="Share URL"
              className="flex-1 px-3 py-2.5 text-xs font-code bg-neutral-100 border border-neutral-200 rounded-xl text-neutral-700 select-all"
            />
            <button
              type="button"
              onClick={() => copyCanonicalUrl('copy_link')}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
                copied
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[#111111] hover:bg-[#FF5A1F] text-white'
              }`}
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? t.common.copied : t.share.copyLink}</span>
            </button>
          </div>

          {supportsNative && (
            <button
              type="button"
              onClick={handleNativeShare}
              className="w-full py-2.5 rounded-xl border border-neutral-200 hover:bg-neutral-50 text-xs font-bold text-[#111111] flex items-center justify-center gap-2 cursor-pointer"
            >
              <Smartphone className="w-4 h-4 text-[#FF5A1F]" />
              <span>{t.share.nativeShare}</span>
            </button>
          )}
        </div>

        <p className="text-[11px] text-neutral-400 text-center">
          {lang === 'ar'
            ? 'يتم تسجيل نقرات المشاركة لتحليل أداء المتاجر والبائعين.'
            : lang === 'fr'
              ? 'Les clics de partage sont enregistrés pour les statistiques vendeur.'
              : 'Share clicks are recorded for seller share analytics.'}
        </p>
      </div>
    </div>
  );
}
