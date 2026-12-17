import React, { useEffect, useRef, useState } from 'react';
import { ChevronUp, ShoppingBag, X } from 'lucide-react';
import { getLocalizedText } from '../lib/i18n';
import { formatMoney } from '../shared/rules';
import type { Currency, Language, Product } from '../shared/types';
import { ProductImage } from './ProductImage';
import { StarRatingBadge } from './StarRating';

export interface FloatingReelProduct extends Product {
  final_price_mad: number;
}

interface Props {
  product: FloatingReelProduct | null | undefined;
  lang: Language;
  currencies: Currency[];
  viewProductLabel: string;
  minimizeLabel: string;
  isActiveSlide: boolean;
  slideKey: string;
  onOpenProduct: (productId: string) => void;
}

export function FloatingReelProductCard({
  product,
  lang,
  currencies,
  viewProductLabel,
  minimizeLabel,
  isActiveSlide,
  slideKey,
  onOpenProduct,
}: Props) {
  const [isExpanded, setIsExpanded] = useState(false);
  const hoverCloseTimer = useRef<number | null>(null);
  const autoCollapseTimer = useRef<number | null>(null);

  const clearHoverTimer = () => {
    if (hoverCloseTimer.current !== null) {
      window.clearTimeout(hoverCloseTimer.current);
      hoverCloseTimer.current = null;
    }
  };

  const resetAutoCollapse = () => {
    if (autoCollapseTimer.current !== null) {
      window.clearTimeout(autoCollapseTimer.current);
      autoCollapseTimer.current = null;
    }
    if (typeof window !== 'undefined' && isExpanded && isActiveSlide && window.innerWidth < 1024) {
      autoCollapseTimer.current = window.setTimeout(() => {
        setIsExpanded(false);
      }, 6000);
    }
  };

  useEffect(() => {
    setIsExpanded(false);
  }, [slideKey]);

  useEffect(() => {
    resetAutoCollapse();
    return () => {
      if (autoCollapseTimer.current !== null) {
        window.clearTimeout(autoCollapseTimer.current);
      }
      clearHoverTimer();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isExpanded, isActiveSlide]);

  if (!product) return null;

  const title = getLocalizedText(lang, product.title_ar, product.title_fr, product.title_en);
  const curCode = product.currency_code || 'MAD';
  const thumb = product.images?.[0] || '/placeholder-product.svg';
  const sizes = Array.isArray(product.sizes) ? product.sizes.slice(0, 3) : [];
  const colors = Array.isArray(product.colors) ? product.colors.slice(0, 3) : [];

  const handleDesktopPointerEnter = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    clearHoverTimer();
    setIsExpanded(true);
  };

  const handleDesktopPointerLeave = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    clearHoverTimer();
    hoverCloseTimer.current = window.setTimeout(() => {
      setIsExpanded(false);
    }, 220);
  };

  if (!isExpanded) {
    return (
      <div
        onPointerEnter={handleDesktopPointerEnter}
        onPointerLeave={handleDesktopPointerLeave}
        className="inline-flex max-w-full"
      >
        <button
          type="button"
          data-testid="reel-product-pill"
          onClick={() => setIsExpanded(true)}
          className="inline-flex items-center gap-2 max-w-[280px] px-2.5 py-1.5 rounded-full bg-black/70 hover:bg-black/85 backdrop-blur-md border border-white/25 text-white shadow-lg transition-all cursor-pointer"
        >
          <span className="w-7 h-7 rounded-full overflow-hidden border border-white/30 bg-neutral-900 shrink-0">
            <ProductImage src={thumb} alt={title} className="w-full h-full object-cover" />
          </span>
          <span className="text-xs font-bold truncate max-w-[115px]">{title}</span>
          <span className="px-2 py-0.5 rounded-full bg-[#FF5A1F] text-white text-[11px] font-extrabold font-mono-num shrink-0">
            {formatMoney(product.final_price_mad, curCode, currencies, lang)}
          </span>
          <ChevronUp className="w-3.5 h-3.5 text-white/80 shrink-0" />
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="reel-product-card-expanded"
      onPointerEnter={handleDesktopPointerEnter}
      onPointerLeave={handleDesktopPointerLeave}
      onPointerDown={resetAutoCollapse}
      onTouchStart={resetAutoCollapse}
      className="w-full max-w-[340px] rounded-2xl bg-black/80 backdrop-blur-md border border-white/25 p-3 text-white shadow-2xl space-y-2.5 transition-all"
    >
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={() => onOpenProduct(product.id)}
          className="w-14 h-14 rounded-xl overflow-hidden bg-neutral-900 border border-white/20 shrink-0 cursor-pointer"
        >
          <ProductImage src={thumb} alt={title} className="w-full h-full object-cover" />
        </button>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-start justify-between gap-2">
            <button
              type="button"
              onClick={() => onOpenProduct(product.id)}
              className="text-start text-sm font-bold text-white line-clamp-2 hover:text-[#FF5A1F] transition-colors cursor-pointer"
            >
              {title}
            </button>
            <button
              type="button"
              data-testid="reel-product-minimize"
              aria-label={minimizeLabel}
              onClick={() => setIsExpanded(false)}
              className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/25 flex items-center justify-center text-white shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="inline-block whitespace-nowrap text-base font-extrabold text-[#FF5A1F] font-mono-num">
              {formatMoney(product.final_price_mad, curCode, currencies, lang)}
            </span>
            {product.discount_percent > 0 && (
              <>
                <span className="inline-block whitespace-nowrap text-[11px] text-neutral-400 line-through font-mono-num">
                  {formatMoney(product.price_mad, curCode, currencies, lang)}
                </span>
                <span
                  dir="ltr"
                  className="inline-block whitespace-nowrap text-[10px] font-extrabold font-mono-num bg-[#FF5A1F]/25 text-[#FF8C61] px-1.5 py-0.5 rounded"
                >
                  -{product.discount_percent}%
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {(sizes.length > 0 || colors.length > 0 || (product.rating_count || 0) > 0) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {(product.rating_count || 0) > 0 && (
            <StarRatingBadge
              average={product.rating_avg}
              count={product.rating_count}
              dark
            />
          )}
          {sizes.map((s) => (
            <span
              key={`sz-${s}`}
              className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] font-mono-num text-white/90"
            >
              {s}
            </span>
          ))}
          {colors.map((c) => (
            <span
              key={`clr-${c}`}
              className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] text-white/90"
            >
              {c}
            </span>
          ))}
        </div>
      )}

      <button
        type="button"
        data-testid="reel-product-view-cta"
        onClick={() => onOpenProduct(product.id)}
        className="w-full py-2 px-3 rounded-xl bg-[#FF5A1F] hover:bg-[#e54b14] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-md cursor-pointer transition-colors"
      >
        <ShoppingBag className="w-3.5 h-3.5" />
        <span>{viewProductLabel}</span>
      </button>
    </div>
  );
}
