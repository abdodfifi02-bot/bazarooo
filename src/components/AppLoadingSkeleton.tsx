import React from 'react';
import { BazaroooLogo } from './BazaroooLogo';

export function AppLoadingSkeleton({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <div
        data-testid="route-loading-skeleton"
        aria-busy="true"
        aria-label="Loading view"
        className="max-w-7xl mx-auto px-4 md:px-6 py-8 space-y-6"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="h-7 w-48 rounded-xl skeleton-shimmer" />
          <div className="h-9 w-28 rounded-xl skeleton-shimmer" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="bg-white rounded-2xl border border-neutral-200 p-4 space-y-3">
              <div className="h-40 w-full rounded-xl skeleton-shimmer" />
              <div className="h-4 w-3/4 rounded-lg skeleton-shimmer" />
              <div className="h-4 w-1/2 rounded-lg skeleton-shimmer" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="app-loading-skeleton"
      aria-busy="true"
      aria-label="Loading BAZAROOO"
      className="min-h-screen bg-[#FAFAFA] text-[#111111] flex flex-col"
    >
      {/* Top Navbar Skeleton with Brand Mark */}
      <header className="sticky top-0 z-40 bg-white border-b border-neutral-200 h-14 md:h-16">
        <div className="max-w-7xl mx-auto px-4 md:px-6 h-full flex items-center justify-between gap-4">
          <BazaroooLogo size="md" withText subtitle="Discover · Create · Sell" tone="light" />

          <div className="hidden lg:flex items-center gap-5">
            {[72, 64, 58, 76, 60].map((w, idx) => (
              <div key={idx} style={{ width: w }} className="h-3.5 rounded-full skeleton-shimmer" />
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden sm:block w-24 h-9 rounded-xl skeleton-shimmer" />
            <div className="w-20 h-9 rounded-xl skeleton-shimmer" />
          </div>
        </div>
      </header>

      {/* Main Content Feed Skeleton (Facebook-style shimmer blocks) */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 md:px-6 py-6 space-y-6">
        {/* Stories Strip Skeleton */}
        <div className="bg-white rounded-2xl border border-neutral-200 p-4 flex items-center gap-4 overflow-hidden">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex flex-col items-center gap-2 shrink-0">
              <div className="w-14 h-14 rounded-full p-0.5 border-2 border-neutral-200">
                <div className="w-full h-full rounded-full skeleton-shimmer" />
              </div>
              <div className="w-12 h-2.5 rounded-full skeleton-shimmer" />
            </div>
          ))}
        </div>

        {/* Hero / Featured Card Skeleton */}
        <div className="bg-white rounded-2xl border border-neutral-200 p-4 md:p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full skeleton-shimmer shrink-0" />
            <div className="space-y-2 flex-1">
              <div className="h-3.5 w-40 max-w-full rounded-full skeleton-shimmer" />
              <div className="h-2.5 w-24 rounded-full skeleton-shimmer" />
            </div>
          </div>
          <div className="h-48 md:h-64 w-full rounded-2xl skeleton-shimmer" />
          <div className="flex items-center justify-between pt-1">
            <div className="h-4 w-32 rounded-full skeleton-shimmer" />
            <div className="h-8 w-24 rounded-xl skeleton-shimmer" />
          </div>
        </div>

        {/* Product Grid Skeleton */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="bg-white rounded-2xl border border-neutral-200 overflow-hidden">
              <div className="aspect-square w-full skeleton-shimmer" />
              <div className="p-3.5 space-y-2.5">
                <div className="h-3.5 w-4/5 rounded-full skeleton-shimmer" />
                <div className="h-3 w-1/2 rounded-full skeleton-shimmer" />
                <div className="flex items-center justify-between pt-1">
                  <div className="h-4 w-16 rounded-lg skeleton-shimmer" />
                  <div className="h-3 w-10 rounded-full skeleton-shimmer" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
