import { QrEntry } from './components/qr-entry';
import { guestPublicBranding } from './lib/public-branding';

export default async function Home() {
  const brand = await guestPublicBranding();
  return <QrEntry brand={brand ?? { hotelName: 'Hotel', logoUrl: null }} />;
}
