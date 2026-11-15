import { QrEntry } from './components/qr-entry';
import { guestPublicBranding, guestPublicAppearance, guestLogoBrand } from './lib/public-branding';
import { guestBrandContext } from './lib/brand-context';

export default async function Home() {
  const context = await guestBrandContext();
  const [brand, appearance] = await Promise.all([
    context ? guestLogoBrand(context) : guestPublicBranding(),
    context ? null : guestPublicAppearance(),
  ]);
  return (
    <QrEntry
      brand={brand ?? { hotelName: 'Your hotel', logoUrl: null }}
      tagline={context?.branding.brandKit?.tagline ?? appearance?.tagline}
    />
  );
}
