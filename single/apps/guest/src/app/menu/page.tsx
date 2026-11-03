import Link from 'next/link';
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

export const dynamic = 'force-dynamic';

interface MenuPageProps {
  searchParams: Promise<{ lang?: string; filter?: string | string[]; dietary?: string | string[] }>;
}

export default async function MenuPage({ searchParams }: MenuPageProps) {
  const [params, cookieStore] = await Promise.all([searchParams, cookies()]);
  const sid = cookieStore.get('sid')?.value;
  if (!sid) redirect('/');
  const query = new URLSearchParams();
  if (params.lang && LanguageTagSchema.safeParse(params.lang).success)
    query.set('lang', params.lang);
  const filterQuery = queryList(params.filter),
    dietaryQuery = queryList(params.dietary);
  if (filterQuery) query.set('filter', filterQuery);
  if (dietaryQuery) query.set('dietary', dietaryQuery);
  let menu: MenuResponse;
  try {
    menu = MenuResponseSchema.parse(await guestApi(`/menu?${query}`, sid));
  } catch (error) {
    if (error instanceof GuestApiError && error.status === 401) redirect('/');
    throw error;
  }
  const [context, cart] = await Promise.all([
    guestPropertyContext(sid),
    guestApi('/cart', sid)
      .then((value) => CartResponseSchema.parse(value))
      .catch(() => null),
  ]);
  // Share the request's session context with the root layout, including outlet design and location.
  menu = { ...menu, context };
  const presentation = context.presentation ?? GuestPresentationSchema.parse({});
  const copy = guestCopy(menu.language),
    welcome = guestWelcome(presentation, menu);
  const selectedAllergens = validList(params.filter, AllergenTagSchema);
  const selectedDietary = validList(params.dietary, DietaryTagSchema);
  const quantity = cart?.items.reduce((sum, item) => sum + item.quantity, 0);
  return (
    <main
      className="guest-shell menu-shell"
      lang={menu.language}
      dir={textDirection(menu.language)}
      data-sticky-basket={presentation.stickyBasket}
    >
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
            {context.branding.logoUrl ? (
              <img
                src={context.branding.logoUrl}
                alt=""
                width="120"
                height="44"
                style={{ objectFit: 'contain' }}
              />
            ) : null}
            <span className="eyebrow">
              {context.branding.brandKit?.displayName ?? context.propertyName} · {menu.outletName}
            </span>
          </div>
          <div className="menu-preferences">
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
        <h1>{welcome.heading}</h1>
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
      <details
        className="filter-panel"
        open={selectedAllergens.length + selectedDietary.length > 0}
      >
        <summary>{copy.filters}</summary>
        <form method="get" className="filter-form">
          {params.lang ? <input type="hidden" name="lang" value={params.lang} /> : null}
          <fieldset>
            <legend>{copy.dietaryPreferences}</legend>
            <div className="chip-grid">
              {DietaryTagSchema.options.map((tag) => (
                <FilterChip
                  key={tag}
                  name="dietary"
                  value={tag}
                  checked={selectedDietary.includes(tag)}
                />
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>{copy.excludeAllergens}</legend>
            <div className="chip-grid">
              {menu.allergenPolicy.tags.map((tag) => (
                <FilterChip
                  key={tag}
                  name="filter"
                  value={tag}
                  checked={selectedAllergens.includes(tag)}
                />
              ))}
            </div>
          </fieldset>
          <div className="filter-actions">
            <button type="submit" className="primary-button">
              {copy.applyFilters}
            </button>
            <Link href={params.lang ? `/menu?lang=${encodeURIComponent(params.lang)}` : '/menu'}>
              {copy.clear}
            </Link>
          </div>
        </form>
      </details>
      <MenuBrowser menu={menu} presentation={presentation} />
      {menu.items.some((item) => item.imageUrl) ? (
        <MenuPhotoCredits language={menu.language} />
      ) : null}
      {presentation.showServices ? <ServiceRequests /> : null}
      {presentation.showReservationLink && context.reservationHandoffAvailable ? (
        <ReservationHandoff label={copy.bookAnotherStay} guidance={copy.bookingHandoff} />
      ) : null}
      <Link className="guest-basket-bar" data-sticky={presentation.stickyBasket} href="/cart">
        <span>
          {copy.viewOrder}
          {quantity !== undefined ? ` (${quantity})` : ''}
          <small>{cart ? copy.totalIncludesCharges : copy.totalAtCheckout}</small>
        </span>
        {cart ? (
          <strong>
            {displayMoney(cart.totals.total, context, menu.language)}{' '}
            <span aria-hidden="true">→</span>
          </strong>
        ) : (
          <span aria-hidden="true">→</span>
        )}
      </Link>
    </main>
  );
}

function FilterChip({ name, value, checked }: { name: string; value: string; checked: boolean }) {
  return (
    <label className="filter-chip">
      <input type="checkbox" name={name} value={value} defaultChecked={checked} />
      <span>{value.replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase())}</span>
    </label>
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
  return queryList(value)
    .split(',')
    .flatMap((entry) => {
      const parsed = schema.safeParse(entry);
      return parsed.success && parsed.data ? [parsed.data] : [];
    });
}
