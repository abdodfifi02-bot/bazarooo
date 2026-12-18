import React, { useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import type { Language } from '../shared/types';
import { useApp } from '../context/AppContext';

export interface ReviewItem {
  id: string;
  user_id: string;
  author_name: string;
  rating: number;
  comment: string;
  created_at: string;
  updated_at?: string;
}

export function StarRatingBadge({
  average,
  count,
  size = 'sm',
  dark = false,
  showCount = true,
}: {
  average?: number;
  count?: number;
  size?: 'sm' | 'md';
  dark?: boolean;
  showCount?: boolean;
}) {
  const avg = Number(average || 0);
  const cnt = Number(count || 0);
  const rounded = Math.round(avg);
  const starCls = size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5';

  return (
    <span
      className={`inline-flex items-center gap-1 tabular-nums ${
        dark ? 'text-white/95' : 'text-[#111111]'
      }`}
      aria-label={`Rated ${avg.toFixed(1)} out of 5 from ${cnt} reviews`}
    >
      <span className="inline-flex items-center gap-0.5" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((star) => (
          <Star
            key={star}
            className={`${starCls} ${
              star <= rounded
                ? 'fill-amber-400 text-amber-400'
                : dark
                  ? 'text-white/30'
                  : 'text-neutral-300'
            }`}
          />
        ))}
      </span>
      <span className={`${size === 'md' ? 'text-sm' : 'text-xs'} font-bold font-mono-num`}>
        {avg > 0 ? avg.toFixed(1) : '0.0'}
      </span>
      {showCount && (
        <span className={`${size === 'md' ? 'text-xs' : 'text-[11px]'} ${dark ? 'text-neutral-300' : 'text-neutral-500'} font-mono-num`}>
          ({cnt})
        </span>
      )}
    </span>
  );
}

export function StarRatingBreakdown({
  average,
  count,
  breakdown,
  lang,
}: {
  average: number;
  count: number;
  breakdown?: Record<number, number>;
  lang: Language;
}) {
  const map = breakdown || { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  const total = Math.max(1, count);

  return (
    <div className="bg-neutral-50 border border-neutral-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-5">
      <div className="text-center sm:text-start sm:min-w-[130px] shrink-0">
        <p className="text-3xl font-extrabold text-[#111111] font-mono-num tabular-nums">
          {average > 0 ? average.toFixed(1) : '0.0'}
        </p>
        <div className="flex items-center justify-center sm:justify-start gap-0.5 my-1">
          {[1, 2, 3, 4, 5].map((star) => (
            <Star
              key={star}
              className={`w-4 h-4 ${
                star <= Math.round(average)
                  ? 'fill-amber-400 text-amber-400'
                  : 'text-neutral-300'
              }`}
            />
          ))}
        </div>
        <p className="text-xs text-neutral-500 font-mono-num">
          {count}{' '}
          {lang === 'ar' ? 'تقييم' : lang === 'fr' ? 'avis' : count === 1 ? 'review' : 'reviews'}
        </p>
      </div>

      <div className="flex-1 space-y-1.5">
        {[5, 4, 3, 2, 1].map((star) => {
          const n = map[star] || 0;
          const pct = count > 0 ? Math.round((n / total) * 100) : 0;
          return (
            <div key={star} className="flex items-center gap-2 text-xs">
              <span className="w-8 font-mono-num font-semibold text-neutral-700 flex items-center gap-0.5 shrink-0">
                <span>{star}</span>
                <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
              </span>
              <div className="flex-1 h-2 bg-neutral-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-400 rounded-full transition-all"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="w-8 text-end font-mono-num text-neutral-500 shrink-0">{n}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ReviewsSection({
  title,
  writeTitle,
  placeholder,
  reviews,
  average,
  count,
  breakdown,
  testId = 'reviews-section',
  onSubmitReview,
}: {
  title: string;
  writeTitle: string;
  placeholder: string;
  reviews: ReviewItem[];
  average: number;
  count: number;
  breakdown?: Record<number, number>;
  testId?: string;
  onSubmitReview: (payload: { rating: number; comment: string }) => Promise<void>;
}) {
  const { user, lang, t, navigate } = useApp();
  const existingMine = user ? reviews.find((r) => r.user_id === user.id) : undefined;
  const [rating, setRating] = useState<number>(existingMine?.rating || 5);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [comment, setComment] = useState<string>(existingMine?.comment || '');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (existingMine) {
      setRating(existingMine.rating);
      setComment(existingMine.comment);
    }
  }, [existingMine?.id, existingMine?.rating, existingMine?.comment]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      await onSubmitReview({ rating, comment });
    } finally {
      setSubmitting(false);
    }
  };

  const activeStar = hoverRating || rating;

  return (
    <section
      data-testid={testId}
      className="bg-white rounded-2xl border border-neutral-200 p-5 md:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-extrabold text-[#111111]">{title}</h2>
        <StarRatingBadge average={average} count={count} size="md" />
      </div>

      <StarRatingBreakdown
        average={average}
        count={count}
        breakdown={breakdown}
        lang={lang}
      />

      {user ? (
        <form onSubmit={handleSubmit} className="bg-neutral-50 border border-neutral-200 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-bold text-[#111111]">{writeTitle}</label>
            <span className="text-xs text-neutral-500">{t.ratings.ratingLabel}</span>
          </div>

          <div className="flex items-center gap-1" role="radiogroup" aria-label={t.ratings.ratingLabel}>
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                role="radio"
                aria-checked={rating === star}
                aria-label={`${star} stars`}
                data-testid={`${testId}-star-${star}`}
                onClick={() => setRating(star)}
                onMouseEnter={() => setHoverRating(star)}
                onMouseLeave={() => setHoverRating(0)}
                className="min-w-[44px] min-h-[44px] rounded-xl hover:bg-amber-50 flex items-center justify-center cursor-pointer transition-colors"
              >
                <Star
                  className={`w-6 h-6 transition-transform ${
                    star <= activeStar
                      ? 'fill-amber-400 text-amber-400 scale-105'
                      : 'text-neutral-300'
                  }`}
                />
              </button>
            ))}
            <span className="ms-2 text-xs font-mono-num font-bold text-neutral-700">
              {rating} / 5
            </span>
          </div>

          <textarea
            rows={3}
            required
            minLength={2}
            maxLength={600}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={placeholder}
            data-testid={`${testId}-comment-input`}
            className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-xl bg-white focus:outline-none focus:border-[#111111]"
          />

          <button
            type="submit"
            disabled={submitting || comment.trim().length < 2}
            data-testid={`${testId}-submit`}
            className="px-5 py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] disabled:opacity-50 text-white text-xs font-bold cursor-pointer transition-colors min-h-[40px]"
          >
            {submitting
              ? t.common.loading
              : existingMine
                ? t.ratings.updateReview
                : t.ratings.submitReview}
          </button>
        </form>
      ) : (
        <div className="bg-neutral-50 border border-neutral-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-neutral-600 font-medium">{t.ratings.signInToReview}</p>
          <button
            type="button"
            onClick={() => navigate('auth')}
            className="px-4 py-2 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold cursor-pointer"
          >
            {t.nav.login}
          </button>
        </div>
      )}

      {reviews.length === 0 ? (
        <p className="text-sm text-neutral-500">{t.ratings.noReviews}</p>
      ) : (
        <div className="space-y-3">
          {reviews.map((rev) => (
            <div
              key={rev.id}
              data-testid={`${testId}-item`}
              className="p-4 rounded-xl border border-neutral-200 bg-white space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-full bg-neutral-100 text-[#111111] text-xs font-extrabold flex items-center justify-center shrink-0">
                    {rev.author_name?.trim()?.charAt(0)?.toUpperCase() || 'U'}
                  </span>
                  <span className="text-sm font-bold text-[#111111]">{rev.author_name}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        className={`w-3.5 h-3.5 ${
                          s <= rev.rating ? 'fill-amber-400 text-amber-400' : 'text-neutral-300'
                        }`}
                      />
                    ))}
                  </span>
                  <span className="text-[11px] font-mono-num text-neutral-400">
                    {new Date(rev.updated_at || rev.created_at).toLocaleDateString()}
                  </span>
                </div>
              </div>
              <p className="text-sm text-neutral-700 leading-relaxed whitespace-pre-line">
                {rev.comment}
              </p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
