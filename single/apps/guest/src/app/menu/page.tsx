import Link from 'next/link';
import { MenuPhotoCredits } from './photo-credits';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  AllergenTagSchema,
  DietaryTagSchema,
  LanguageTagSchema,
  MenuResponseSchema,
  textDirection,
} from '@hotelqr/contracts';
import type { MenuResponse } from '@hotelqr/contracts';
import { guestApi, GuestApiError } from '../lib/api';
import { guestCopy } from '../lib/guest-copy';
import { LanguageSwitcher } from './language-switcher';
import { PreferenceSync } from './preference-sync';
import { CurrencySwitcher } from './currency-switcher';
import { displayMoney, rateDisclosure } from '../lib/display-money';
import { ServiceRequests } from './service-requests';
import { ReservationHandoff } from './reservation-handoff';

export const dynamic = 'force-dynamic';

interface MenuPageProps {
  searchParams: Promise<{
    lang?: string;
    filter?: string | string[];
    dietary?: string | string[];
  }>;
}

export default async function MenuPage({ searchParams }: MenuPageProps) {
  const [queryParams, cookieStore] = await Promise.all([searchParams, cookies()]);
  const sid = cookieStore.get('sid')?.value;
  if (!sid) redirect('/');

  const query = new URLSearchParams();
  if (queryParams.lang && LanguageTagSchema.safeParse(queryParams.lang).success)
    query.set('lang', queryParams.lang);
  const filterQuery = queryList(queryParams.filter);
  const dietaryQuery = queryList(queryParams.dietary);
  if (filterQuery) query.set('filter', filterQuery);
  if (dietaryQuery) query.set('dietary', dietaryQuery);

  let menu: MenuResponse;
  try {
    const data = await guestApi<unknown>(`/menu?${query}`, sid);
    const parsed = MenuResponseSchema.safeParse(data);
    if (!parsed.success) throw new Error('Menu contract mismatch');
    menu = parsed.data;
  } catch (error) {
    if (error instanceof GuestApiError && error.status === 401) redirect('/');
    throw error;
  }

  const copy = guestCopy(menu.language);
  const selectedAllergens = validList(queryParams.filter, AllergenTagSchema);
  const selectedDietary = validList(queryParams.dietary, DietaryTagSchema);
  const populatedCategories = menu.categories.filter((category) =>
    menu.items.some((item) => item.category?.id === category.id),
  );
  const uncategorised = menu.items.filter((item) => !item.category);

  return (
    <main className="guest-shell" lang={menu.language} dir={textDirection(menu.language)}>
      <PreferenceSync allergens={selectedAllergens} dietary={selectedDietary} />
      <header
        className="menu-hero"
        style={
          menu.context.branding.heroImageUrl
            ? {
                backgroundImage: `linear-gradient(120deg, color-mix(in srgb, var(--brand) 94%, transparent), color-mix(in srgb, var(--brand-dark) 90%, transparent)), url(${JSON.stringify(menu.context.branding.heroImageUrl)})`,
              }
            : undefined
        }
      >
        <div className="menu-hero__topline">
          <div className="property-mark">
            {menu.context.branding.logoUrl ? (
              <img
                src={menu.context.branding.logoDarkUrl ?? menu.context.branding.logoUrl}
                alt=""
                width="120"
                height="44"
                style={{
                  objectFit: 'contain',
                  backgroundColor: menu.context.branding.logoDarkUrl ? 'transparent' : '#ffffff',
                  padding: 4,
                  borderRadius: 6,
                }}
              />
            ) : null}
            <span className="eyebrow">
              {menu.context.branding.brandKit?.displayName ?? menu.context.propertyName} ·{' '}
              {menu.outletName}
            </span>
          </div>
          <div className="menu-preferences">
            <CurrencySwitcher
              currency={menu.context.displayCurrency}
              currencies={menu.context.displayCurrencies}
            />
            <LanguageSwitcher language={menu.language} languages={menu.languages} />
          </div>
        </div>
        <h1>{copy.menu}</h1>
        {menu.context.branding.brandKit?.tagline && <p>{menu.context.branding.brandKit.tagline}</p>}
        <p className="daypart-pill">{copy[menu.daypart]}</p>
        <Link className="hero-cart-link" href="/cart">
          Cart
        </Link>
      </header>

      {rateDisclosure(menu.context) ? (
        <p className="currency-disclosure">{rateDisclosure(menu.context)}</p>
      ) : null}

      {menu.paused ? (
        <section className="pause-notice" role="status">
          <strong>{copy.orderPaused}</strong>
          <span>
            {menu.pausedReason}. {copy.menuStillAvailable}
          </span>
        </section>
      ) : null}

      <ServiceRequests />

      {menu.context.reservationHandoffAvailable ? (
        <ReservationHandoff label={copy.bookAnotherStay} guidance={copy.bookingHandoff} />
      ) : null}

      <details
        className="filter-panel"
        open={selectedAllergens.length + selectedDietary.length > 0}
      >
        <summary>Filters</summary>
        <form method="get" className="filter-form">
          {queryParams.lang ? <input type="hidden" name="lang" value={queryParams.lang} /> : null}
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
            <Link
              href={
                queryParams.lang ? `/menu?lang=${encodeURIComponent(queryParams.lang)}` : '/menu'
              }
            >
              {copy.clear}
            </Link>
          </div>
        </form>
      </details>

      {populatedCategories.length ? (
        <nav className="menu-category-nav" aria-label="Menu categories">
          {populatedCategories.map((category) => (
            <a key={category.id} href={`#category-${category.code}`}>
              {category.name}
            </a>
          ))}
          {uncategorised.length ? <a href="#category-more">More</a> : null}
        </nav>
      ) : null}

      <section className="menu-sections" aria-live="polite">
        {menu.items.length === 0 ? <p className="empty-state">{copy.noItems}</p> : null}
        {populatedCategories.map((category, categoryIndex) => (
          <section
            key={category.id}
            id={`category-${category.code}`}
            className="menu-category-section"
          >
            <header>
              <span>{String(categoryIndex + 1).padStart(2, '0')}</span>
              <div>
                <h2>{category.name}</h2>
                {category.description ? <p>{category.description}</p> : null}
              </div>
            </header>
            <div className="menu-list">
              {menu.items
                .filter((item) => item.category?.id === category.id)
                .map((item, index) => (
                  <MenuCard
                    key={item.id}
                    item={item}
                    eager={categoryIndex === 0 && index < 2}
                    menu={menu}
                    copy={copy}
                  />
                ))}
            </div>
          </section>
        ))}
        {uncategorised.length ? (
          <section id="category-more" className="menu-category-section">
            <header>
              <span>•</span>
              <div>
                <h2>{populatedCategories.length ? 'More' : copy.menu}</h2>
              </div>
            </header>
            <div className="menu-list">
              {uncategorised.map((item, index) => (
                <MenuCard
                  key={item.id}
                  item={item}
                  eager={populatedCategories.length === 0 && index < 2}
                  menu={menu}
                  copy={copy}
                />
              ))}
            </div>
          </section>
        ) : null}
      </section>
      {menu.items.some((item) => item.imageUrl) ? (
        <MenuPhotoCredits language={menu.language} />
      ) : null}
    </main>
  );
}

function MenuCard({
  item,
  eager,
  menu,
  copy,
}: {
  item: MenuResponse['items'][number];
  eager: boolean;
  menu: MenuResponse;
  copy: ReturnType<typeof guestCopy>;
}) {
  return (
    <article className="menu-card">
      {item.imageUrl ? (
        <img
          src={item.imageUrl}
          alt=""
          width="320"
          height="220"
          loading={eager ? 'eager' : 'lazy'}
          className="menu-card__image"
        />
      ) : (
        <div className="menu-card__image menu-card__image--placeholder" aria-hidden="true">
          ✦
        </div>
      )}
      <div className="menu-card__body">
        <div className="menu-card__heading">
          <h3>{item.name}</h3>
          <Price
            price={item.priceMinor}
            regular={item.regularPriceMinor}
            language={menu.language}
            context={menu.context}
          />
        </div>
        {item.featured ? <span className="featured-badge">{copy.featured}</span> : null}
        {item.promotion ? (
          <span className="promotion-badge">
            {copy.promotion}: {item.promotion.name}
          </span>
        ) : null}
        {item.description ? <p>{item.description}</p> : null}
        <TagList label={copy.dietary} values={item.dietaryTags} tone="positive" />
        <TagList label={copy.allergens} values={item.allergenTags} tone="warning" />
        <Link className="detail-link" href={`/menu/item/${item.id}?lang=${menu.language}`}>
          {copy.viewDetails} <span aria-hidden="true">→</span>
        </Link>
      </div>
    </article>
  );
}

function Price({
  price,
  regular,
  language,
  context,
}: {
  price: string;
  regular: string;
  language: string;
  context: MenuResponse['context'];
}) {
  return (
    <span className="price-stack">
      <strong>{displayMoney(price, context, language)}</strong>
      {price !== regular ? <del>{displayMoney(regular, context, language)}</del> : null}
    </span>
  );
}

function FilterChip({ name, value, checked }: { name: string; value: string; checked: boolean }) {
  return (
    <label className="filter-chip">
      <input type="checkbox" name={name} value={value} defaultChecked={checked} />
      <span>{humanise(value)}</span>
    </label>
  );
}

function TagList({ label, values, tone }: { label: string; values: string[]; tone: string }) {
  if (values.length === 0) return null;
  return (
    <div className={`tag-list tag-list--${tone}`} aria-label={label}>
      {values.map((value) => (
        <span key={value}>{humanise(value)}</span>
      ))}
    </div>
  );
}

function validList<T extends string>(
  value: string | string[] | undefined,
  schema: { safeParse: (input: unknown) => { success: boolean; data?: T } },
): T[] {
  if (!value) return [];
  return queryList(value)
    .split(',')
    .flatMap((entry) => {
      const parsed = schema.safeParse(entry);
      return parsed.success && parsed.data ? [parsed.data] : [];
    });
}

function queryList(value: string | string[] | undefined) {
  return (Array.isArray(value) ? value : [value ?? ''])
    .flatMap((entry) => entry.split(','))
    .map((entry) => entry.trim())
    .filter(Boolean)
    .join(',');
}

function humanise(value: string) {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}
