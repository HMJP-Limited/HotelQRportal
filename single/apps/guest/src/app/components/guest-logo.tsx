'use client';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
export type GuestLogoBrand = {
  hotelName: string;
  logoUrl: string | null;
  logoDarkUrl?: string | null;
  iconUrl?: string | null;
  authLogoWidth?: number;
};
function safeSource(value: string | null | undefined) {
  if (!value) return null;
  if (
    /^\/api\/v1\/brand-assets\/[0-9a-f-]+\/(logo|logo_dark|icon)\/[0-9a-f]{64}\.(png|webp)$/i.test(
      value,
    )
  )
    return value;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? value : null;
  } catch {
    return null;
  }
}
export function GuestLogo({
  brand,
  surface = 'light',
}: {
  brand: GuestLogoBrand;
  surface?: 'light' | 'dark';
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const options =
    surface === 'dark'
      ? [brand.logoDarkUrl, brand.logoUrl, brand.iconUrl]
      : [brand.logoUrl, brand.logoDarkUrl, brand.iconUrl];
  const src = options
    .map(safeSource)
    .find((url): url is string => Boolean(url && !failed.includes(url)));
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    // A server-rendered image can fail before React attaches its error listener.
    if (src && image.current?.complete && !image.current.naturalWidth)
      setFailed((values) => (values.includes(src) ? values : [...values, src]));
  }, [src]);
  const backing =
    src &&
    (surface === 'dark' && src === brand.logoUrl
      ? 'light'
      : surface === 'light' && src === brand.logoDarkUrl
        ? 'dark'
        : undefined);
  const width = Math.min(400, Math.max(64, brand.authLogoWidth ?? 200));
  return (
    <span
      className="guest-hotel-logo"
      style={{ '--guest-logo-width': `${width}px` } as CSSProperties}
      data-surface={surface}
      data-backing={backing}
    >
      {src ? (
        <img
          ref={image}
          key={src}
          src={src}
          alt={`${brand.hotelName} logo`}
          width={width}
          height={64}
          onError={() => setFailed((values) => (values.includes(src) ? values : [...values, src]))}
        />
      ) : (
        <span className="guest-hotel-logo__fallback">
          <span aria-hidden="true">
            {brand.hotelName
              .split(/\s+/)
              .filter(Boolean)
              .slice(0, 2)
              .map((w) => Array.from(w)[0])
              .join('')
              .toUpperCase() || 'H'}
          </span>
          <strong>{brand.hotelName}</strong>
        </span>
      )}
    </span>
  );
}
