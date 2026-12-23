import React from 'react';

interface BrandLogoProps {
  showText?: boolean;
  size?: 'sm' | 'md';
  textClassName?: string;
}

export function BrandLogo({
  showText = true,
  size = 'md',
  textClassName = 'text-sm font-semibold tracking-tight text-primaryText',
}: BrandLogoProps) {
  const dimension = size === 'sm' ? 'h-5 w-5' : 'h-7 w-7';
  const px = size === 'sm' ? 20 : 28;

  return (
    <span className="inline-flex items-center gap-2 overflow-hidden">
      <img
        src="/ts_logo.png"
        alt={showText ? '' : 'ThreeShots'}
        aria-hidden={showText ? true : undefined}
        width={px}
        height={px}
        decoding="async"
        className={`${dimension} shrink-0 rounded border border-border bg-card object-contain`}
      />
      {showText && <span className={`truncate ${textClassName}`}>ThreeShots</span>}
    </span>
  );
}
