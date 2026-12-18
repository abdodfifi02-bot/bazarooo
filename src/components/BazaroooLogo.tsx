import React from 'react';

export const BAZAROOO_LOGO_SRC =
  '/assets/aistudio/file_0000000002e0821080235386b25ad42b_3dfcc1af.png';

type LogoSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<LogoSize, string> = {
  xs: 'w-6 h-6 rounded-lg',
  sm: 'w-8 h-8 rounded-xl',
  md: 'w-9 h-9 rounded-xl',
  lg: 'w-12 h-12 rounded-2xl',
  xl: 'w-20 h-20 rounded-3xl',
};

const TEXT_CLASSES: Record<LogoSize, string> = {
  xs: 'text-sm',
  sm: 'text-base',
  md: 'text-xl',
  lg: 'text-2xl',
  xl: 'text-3xl',
};

interface BazaroooLogoProps {
  size?: LogoSize;
  withText?: boolean;
  subtitle?: string;
  tone?: 'light' | 'dark';
  className?: string;
  badgeClassName?: string;
}

export function BazaroooLogo({
  size = 'md',
  withText = false,
  subtitle,
  tone = 'light',
  className = '',
  badgeClassName = '',
}: BazaroooLogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 shrink-0 ${className}`}>
      <span
        className={`${SIZE_CLASSES[size]} bg-[#09061A] overflow-hidden inline-flex items-center justify-center shrink-0 ring-1 ${
          tone === 'dark' ? 'ring-white/15' : 'ring-black/10'
        } shadow-xs ${badgeClassName}`}
      >
        <img
          src={BAZAROOO_LOGO_SRC}
          alt={withText ? '' : 'BAZAROOO'}
          aria-hidden={withText ? true : undefined}
          className="w-full h-full object-contain scale-[1.15] select-none pointer-events-none"
        />
      </span>
      {withText && (
        <span className="flex flex-col text-start leading-none">
          <span
            className={`${TEXT_CLASSES[size]} font-extrabold tracking-tight ${
              tone === 'dark' ? 'text-white' : 'text-[#111111]'
            }`}
          >
            BAZAROOO
          </span>
          {subtitle && (
            <span
              className={`text-[10px] font-semibold mt-1 ${
                tone === 'dark' ? 'text-neutral-400' : 'text-neutral-500'
              }`}
            >
              {subtitle}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
