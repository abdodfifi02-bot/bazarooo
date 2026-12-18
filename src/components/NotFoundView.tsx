import React from 'react';
import { Compass, Home, ShoppingBag, Store } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BazaroooLogo } from './BazaroooLogo';

export function NotFoundView() {
  const { lang, navigate } = useApp();

  return (
    <div className="max-w-2xl mx-auto px-4 py-16 md:py-24 text-center space-y-6">
      <div className="flex flex-col items-center gap-3">
        <BazaroooLogo size="lg" />
        <span className="px-3 py-1 rounded-full bg-[#111111] text-white font-mono-num text-xs font-black">
          404
        </span>
      </div>
      <div className="space-y-2">
        <p className="text-xs font-bold text-[#FF5A1F] tracking-widest uppercase">
          BAZAROOO · PAGE NOT FOUND
        </p>
        <h1 className="text-2xl md:text-3xl font-extrabold text-[#111111]">
          {lang === 'ar'
            ? 'عذراً، الصفحة غير موجودة'
            : lang === 'fr'
              ? 'Page introuvable'
              : 'Page not found'}
        </h1>
        <p className="text-sm text-neutral-500 max-w-md mx-auto">
          {lang === 'ar'
            ? 'الرابط الذي طلبته غير متاح أو تم نقله. يمكنك العودة إلى الرئيسية أو تصفح السوق والمتاجر.'
            : lang === 'fr'
              ? 'La page demandée est introuvable. Retournez à l’accueil ou explorez le marketplace.'
              : 'The page you requested could not be found. Return home or browse the marketplace.'}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
        <button
          type="button"
          onClick={() => navigate('home')}
          className="px-5 py-2.5 rounded-xl bg-[#111111] hover:bg-[#FF5A1F] text-white text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors"
        >
          <Home className="w-4 h-4" />
          <span>{lang === 'ar' ? 'الرئيسية' : lang === 'fr' ? 'Accueil' : 'Home'}</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('marketplace')}
          className="px-5 py-2.5 rounded-xl border border-neutral-200 bg-white hover:border-[#FF5A1F] text-xs font-bold flex items-center gap-2 cursor-pointer"
        >
          <ShoppingBag className="w-4 h-4 text-[#FF5A1F]" />
          <span>{lang === 'ar' ? 'السوق' : lang === 'fr' ? 'Marketplace' : 'Marketplace'}</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('feed')}
          className="px-5 py-2.5 rounded-xl border border-neutral-200 bg-white hover:border-[#FF5A1F] text-xs font-bold flex items-center gap-2 cursor-pointer"
        >
          <Compass className="w-4 h-4 text-[#FF5A1F]" />
          <span>{lang === 'ar' ? 'الفيديوهات' : 'Feed'}</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('stores')}
          className="px-5 py-2.5 rounded-xl border border-neutral-200 bg-white hover:border-[#FF5A1F] text-xs font-bold flex items-center gap-2 cursor-pointer"
        >
          <Store className="w-4 h-4 text-[#FF5A1F]" />
          <span>{lang === 'ar' ? 'المتاجر' : lang === 'fr' ? 'Boutiques' : 'Stores'}</span>
        </button>
      </div>
    </div>
  );
}
