import Link from 'next/link';
import { guestLogoBrand } from '../lib/public-branding';
import { GuestLogo } from '../components/guest-logo';
import { MenuPhotoCredits } from './photo-credits';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  AllergenTagSchema,
  CartResponseSchema,
  DietaryTagSchema,
  GuestPresentationSchema,
  LanguageTagSchema,
  MenuResponseSchema,
  textDirection,
} from '@hotelqr/contracts';
import type { MenuResponse } from '@hotelqr/contracts';
import { guestApi, GuestApiError, guestPropertyContext } from '../lib/api';
import { guestCopy } from '../lib/guest-copy';
import { featuredMenuItem, guestWelcome } from '../lib/guest-presentation';
import { displayMoney, rateDisclosure } from '../lib/display-money';
import { GuestImage } from '../components/guest-image';
import { GuestLocation } from '../components/guest-location';
import { LanguageSwitcher } from './language-switcher';
import { PreferenceSync } from './preference-sync';
import { CurrencySwitcher } from './currency-switcher';
import { ServiceRequests } from './service-requests';
import { ReservationHandoff } from './reservation-handoff';
import { MenuBrowser } from './menu-browser';
import { OrderDock, OrderPanelProvider } from './order-dock';

export const dynamic = 'force-dynamic';

interface MenuPageProps {
  searchParams: Promise<{
    lang?: string;
    filter?: string | string[];
    dietary?: string | string[];
    q?: string;
    category?: string;
  }>;
}

export default async function MenuPage({ searchParams }: MenuPageProps) {
  const [params, cookieStore] = await Promise.all([searchParams, cookies()]);
  const sid = cookieStore.get('sid')?.value;
  if (!sid) redirect('/');
  const context = await guestPropertyContext(sid);
  const query = new URLSearchParams();
  if (params.lang && LanguageTagSchema.safeParse(params.lang).success)
    query.set('lang', params.lang);
  const selectedAllergens =
    context.allergensEnabled === false ? [] : validList(params.filter, AllergenTagSchema);
  const selectedDietary = validList(params.dietary, DietaryTagSchema);
  if (selectedAllergens.length) query.set('filter', selectedAllergens.join(','));
  if (selectedDietary.length) query.set('dietary', selectedDietary.join(','));
  let menu: MenuResponse;
  try {
    menu = MenuResponseSchema.parse(await guestApi(`/menu?${query}`, sid));
  } catch (error) {
    if (error instanceof GuestApiError && error.status === 401) redirect('/');
    throw error;
  }
  const [cart] = await Promise.all([
    guestApi('/cart', sid)
      .then((value) => CartResponseSchema.parse(value))
      .catch(() => null),
  ]);
  // Share the request's session context with the root layout, including outlet design and location.
  menu = { ...menu, context };
  const logoBrand = await guestLogoBrand(context);
  const presentation = context.presentation ?? GuestPresentationSchema.parse({});
  const copy = guestCopy(menu.language),
    welcome = guestWelcome(presentation, menu);
  const quantity = cart?.items.reduce((sum, item) => sum + item.quantity, 0);
  return (
    <main
      className="guest-shell menu-shell guest-menu"
      lang={menu.language}
      dir={textDirection(menu.language)}
      data-sticky-basket={presentation.stickyBasket}
    >
      <OrderPanelProvider>
        <div className="guest-menu-scroll">
          <PreferenceSync allergens={selectedAllergens} dietary={selectedDietary} />
          <header
            className="menu-hero guest-menu-hero"
            style={
              context.branding.heroImageUrl
                ? {
                    backgroundImage: `linear-gradient(120deg, color-mix(in srgb, var(--surface) 92%, transparent), color-mix(in srgb, var(--surface) 72%, transparent)), url(${JSON.stringify(context.branding.heroImageUrl)})`,
                  }
                : undefined
            }
          >
            <div className="menu-hero__topline">
              <div className="property-mark">
                <GuestLogo brand={logoBrand} />
                <span className="eyebrow">
                  {context.branding.brandKit?.displayName ?? context.propertyName} ·{' '}
                  {menu.outletName}
                </span>
              </div>
              <div className="menu-preferences" role="group" aria-label={copy.menuPreferences}>
                <CurrencySwitcher
                  currency={context.displayCurrency}
                  currencies={context.displayCurrencies}
                />
                <LanguageSwitcher language={menu.language} languages={menu.languages} />
              </div>
            </div>
            <GuestLocation context={context} language={menu.language} />
            {presentation.design === 'resort' ? (
              <GuestImage
                src={featuredMenuItem(menu.items, presentation.featuredMenuItemId)?.imageUrl}
                alt=""
                className="guest-resort-photo"
                unavailable={copy.photoUnavailable}
                loading="eager"
              />
            ) : null}
            <h1>
              <span className="desktop-menu-title">{welcome.heading}</span>
              <span className="mobile-outlet-title">{menu.outletName}</span>
            </h1>
            {context.branding.brandKit?.tagline && <p>{context.branding.brandKit.tagline}</p>}
            {welcome.subheading ? <p className="guest-menu-welcome">{welcome.subheading}</p> : null}
            <div className="guest-menu-meta">
              <span className="daypart-pill">{copy[menu.daypart]}</span>
              <Link className="hero-cart-link" href="/cart">
                {copy.cart}
                {quantity !== undefined ? ` (${quantity})` : ''}
              </Link>
            </div>
          </header>
          {rateDisclosure(context) ? (
            <p className="currency-disclosure">{rateDisclosure(context)}</p>
          ) : null}
          {menu.paused ? (
            <section className="pause-notice" role="status">
              <strong>{copy.orderPaused}</strong>
              <span>
                {menu.pausedReason}. {copy.menuStillAvailable}
              </span>
            </section>
          ) : null}
          <MenuBrowser
            menu={menu}
            presentation={presentation}
            allergens={selectedAllergens}
            dietary={selectedDietary}
            initialSearch={typeof params.q === 'string' ? params.q.slice(0, 100) : ''}
            initialCategory={typeof params.category === 'string' ? params.category : ''}
          />
          {menu.items.some((item) => item.imageUrl) ? (
            <MenuPhotoCredits language={menu.language} />
          ) : null}
          {presentation.showServices ? <ServiceRequests /> : null}
          {presentation.showReservationLink && context.reservationHandoffAvailable ? (
            <ReservationHandoff label={copy.bookAnotherStay} guidance={copy.bookingHandoff} />
          ) : null}
        </div>
        <OrderDock
          language={menu.language}
          sticky={presentation.stickyBasket}
          quantity={quantity}
          total={cart ? displayMoney(cart.totals.total, context, menu.language) : undefined}
        />
      </OrderPanelProvider>
    </main>
  );
}

function queryList(value: string | string[] | undefined) {
  return (Array.isArray(value) ? value : [value ?? ''])
    .flatMap((entry) => entry.split(','))
    .map((entry) => entry.trim())
    .filter(Boolean)
    .join(',');
}

function validList<T extends string>(
  value: string | string[] | undefined,
  schema: { safeParse: (input: unknown) => { success: boolean; data?: T } },
): T[] {
  return [
    ...new Set(
      queryList(value)
        .split(',')
        .flatMap((entry) => {
          const parsed = schema.safeParse(entry);
          return parsed.success && parsed.data ? [parsed.data] : [];
        }),
    ),
  ];
}
