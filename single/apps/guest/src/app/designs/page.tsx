import { cookies } from 'next/headers';
import { GUEST_DESIGNS, GuestDesignSchema, MenuResponseSchema } from '@hotelqr/contracts';
import { guestApi, guestPropertyContext } from '../lib/api';
import { GuestLogo } from '../components/guest-logo';
import { guestPublicBranding, guestLogoBrand } from '../lib/public-branding';
import { GuestImage } from '../components/guest-image';

export const dynamic = 'force-dynamic';

export default async function DesignGallery() {
  const sid = (await cookies()).get('sid')?.value;
  const context = sid ? await guestPropertyContext(sid).catch(() => null) : null;
  const brand = context ? await guestLogoBrand(context) : await guestPublicBranding();
  const menu = sid
    ? await guestApi('/menu', sid)
        .then((value) => MenuResponseSchema.parse(value))
        .catch(() => null)
    : null;
  const configuredAdmin = process.env.SUPERADMIN_PUBLIC_ORIGIN;
  const adminUrl = configuredAdmin?.startsWith('https://')
    ? new URL('/configuration', configuredAdmin).toString()
    : null;
  const photo = menu?.items.find((item) => item.imageUrl)?.imageUrl;
  return (
    <main className="guest-shell guest-design-gallery">
      <header>
        {brand && <GuestLogo brand={brand} />}

        <span className="eyebrow eyebrow--dark">{context?.propertyName ?? 'HotelQR'}</span>
        <h1>Try all ten ordering designs</h1>
        <p>
          Choose a design to explore the live menu, item photos, basket, checkout and order
          tracking.
        </p>
        <p>
          Previewing changes the appearance in this browser for one hour. Your hotel’s saved design
          stays unchanged. Orders placed here are real hotel orders.
        </p>
      </header>
      {!context ? (
        <p className="pause-notice">
          Scan a hotel QR code first, then open this gallery to try the designs with that outlet’s
          menu.
        </p>
      ) : (
        <>
          <div className="guest-design-gallery__grid">
            {GuestDesignSchema.options.map((design) => (
              <a key={design} href={`/designs/${design}`} className="guest-design-gallery__card">
                <GuestImage src={photo} alt="" />
                <div>
                  <h2>{GUEST_DESIGNS[design].name}</h2>
                  <p>{GUEST_DESIGNS[design].description}</p>
                  <strong>Try {GUEST_DESIGNS[design].name} →</strong>
                </div>
              </a>
            ))}
          </div>
          <a className="primary-link" href="/designs/hotel">
            Use the hotel’s saved design
          </a>
          {adminUrl ? (
            <p>
              <a href={adminUrl}>Open Hotel Super Admin settings</a>
            </p>
          ) : null}
        </>
      )}
    </main>
  );
}
