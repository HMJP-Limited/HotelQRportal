import { guestPublicBrandFor } from '../lib/public-branding';
import { guestBrandContext } from '../lib/brand-context';

export async function GET() {
  const context = await guestBrandContext();
  const publicBrand = await guestPublicBrandFor(context);
  const icon = context?.branding.iconUrl ?? publicBrand?.iconUrl;
  const name =
    context?.branding.brandKit?.displayName ??
    context?.propertyName ??
    publicBrand?.hotelName ??
    'Hotel QR Ordering';
  const identity = context?.branding.brandKit;
  return Response.json(
    {
      id: '/',
      name: name,
      short_name: name.slice(0, 32),
      description: identity?.tagline || 'Scan. Order. Enjoy.',
      start_url: '/menu',
      scope: '/',
      display: 'standalone',
      theme_color: context?.branding.primaryColor ?? '#155e45',
      background_color: context?.branding.surfaceColor ?? '#f3f1e9',
      icons: icon
        ? [{ src: icon, sizes: 'any', type: 'image/png', purpose: 'any' }]
        : [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
    },
    {
      headers: {
        'Cache-Control': 'private, no-store',
        Vary: 'Cookie',
        'Content-Type': 'application/manifest+json',
      },
    },
  );
}
