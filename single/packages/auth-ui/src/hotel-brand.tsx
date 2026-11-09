import {
  createContext,
  useContext,
  useEffect,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { useQuery } from '@tanstack/react-query';
import { PublicAuthBrandingSchema, type PublicAuthBranding } from '@hotelqr/contracts';
import './hotel-brand.css';

const Context = createContext<PublicAuthBranding | null>(null);
const managed = (value: string | null | undefined) =>
  value &&
  /^\/api\/v1\/brand-assets\/[0-9a-f-]+\/(logo|logo_dark|icon|favicon)\/[0-9a-f]{64}\.png$/.test(
    value,
  )
    ? value
    : null;
function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => Array.from(word)[0])
      .join('')
      .toUpperCase()
      .replace(/[^\p{L}\p{N}]/gu, '') || 'H'
  );
}

export function HotelBrandProvider({ children, portal }: { children: ReactNode; portal: string }) {
  const branding = useQuery({
    queryKey: ['public-hotel-brand'],
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/v1/auth/branding', { signal, cache: 'no-store' });
      if (!response.ok) throw new Error('Hotel branding is unavailable');
      return PublicAuthBrandingSchema.parse(await response.json());
    },
    staleTime: 30_000,
    retry: 1,
    refetchOnWindowFocus: true,
  });
  useEffect(() => {
    if (!branding.data) return;
    const brand = branding.data;
    document.title = `${brand.hotelName} — ${portal}`;
    const fallback = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#163e34"/><text x="32" y="41" text-anchor="middle" font-family="sans-serif" font-size="26" fill="white">${initials(brand.hotelName)}</text></svg>`)}`;
    const update = (rel: string, href: string | null) => {
      let link = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
      if (!href) {
        link?.remove();
        return;
      }
      if (!link) {
        link = document.createElement('link');
        link.rel = rel;
        document.head.append(link);
      }
      link.href = href;
      if (rel === 'icon') link.type = href.startsWith('data:') ? 'image/svg+xml' : 'image/png';
    };
    update('icon', managed(brand.faviconUrl) || managed(brand.iconUrl) || fallback);
    update('apple-touch-icon', managed(brand.iconUrl) || managed(brand.faviconUrl));
  }, [branding.data, portal]);
  return <Context.Provider value={branding.data ?? null}>{children}</Context.Provider>;
}

export function useHotelBrand() {
  return useContext(Context);
}

export function HotelLogo({
  hotelName = 'Hotel',
  surface = 'light',
  variant = 'logo',
}: {
  hotelName?: string;
  surface?: 'light' | 'dark';
  variant?: 'logo' | 'icon';
}) {
  const brand = useContext(Context);
  const [failed, setFailed] = useState<string[]>([]);
  const name = brand?.hotelName ?? hotelName;
  const options =
    variant === 'icon'
      ? [brand?.iconUrl, brand?.faviconUrl, brand?.logoUrl]
      : surface === 'dark'
        ? [brand?.logoDarkUrl, brand?.logoUrl, brand?.iconUrl]
        : [brand?.logoUrl, brand?.iconUrl];
  const src = options
    .map(managed)
    .find((url): url is string => Boolean(url && !failed.includes(url)));
  const backing = surface === 'dark' && src === brand?.logoUrl;
  return (
    <span
      className="hotel-logo"
      style={{ '--auth-logo-width': `${brand?.authLogoWidth ?? 156}px` } as CSSProperties}
      data-image={Boolean(src)}
      data-variant={variant === 'icon' || (src && src === brand?.iconUrl) ? 'icon' : 'logo'}
      data-surface={surface}
      data-backing={backing || undefined}
    >
      {src ? (
        <img
          key={src}
          src={src}
          alt={`${name} logo`}
          onError={() => setFailed((values) => [...values, src])}
        />
      ) : (
        <span aria-label={`${name} identity`}>{initials(name)}</span>
      )}
    </span>
  );
}
