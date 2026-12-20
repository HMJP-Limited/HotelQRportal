import { GuestActionLayout } from '../../../components/guest-action-layout';
import Link from 'next/link';
import { MenuPhotoCredits } from '../../photo-credits';
import { cookies } from 'next/headers';
import { redirect, notFound } from 'next/navigation';
import type { LanguageTag, MenuItemDetail } from '@hotelqr/contracts';
import {
  GuestPresentationSchema,
  isRtlLanguage,
  LanguageTagSchema,
  MenuItemDetailSchema,
  textDirection,
} from '@hotelqr/contracts';
import { guestApi, GuestApiError, guestPropertyContext } from '../../../lib/api';
import { GuestLogo } from '../../../components/guest-logo';
import { GuestLocation } from '../../../components/guest-location';
import { guestLogoBrand } from '../../../lib/public-branding';
import { menuTagLabel } from '../../../lib/guest-copy';
import { itemCopy } from '../item-copy';
import { guestCopy } from '../../../lib/guest-copy';
import { ProductGallery } from '../../../components/product-gallery';
import {
  menuCartHref,
  menuFilterHref,
  menuItemHref,
  readMenuQuery,
  type MenuQuery,
} from '../../menu-navigation';
import { GuestImage } from '../../../components/guest-image';
import { AddToCartForm } from './add-to-cart-form';
import { displayMoney, rateDisclosure } from '../../../lib/display-money';

export const dynamic = 'force-dynamic';

export default async function ItemPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<MenuQuery>;
}) {
  const [{ id }, query, cookieStore] = await Promise.all([params, searchParams, cookies()]);
  const sid = cookieStore.get('sid')?.value;
  if (!sid) redirect('/');
  const language = languageOrDefault(query.lang);

  let item: MenuItemDetail;
  try {
    const data = await guestApi<unknown>(
      `/menu/item/${encodeURIComponent(id)}?lang=${encodeURIComponent(language)}`,
      sid,
    );
    const parsed = MenuItemDetailSchema.safeParse(data);
    if (!parsed.success) throw new Error('Menu item contract mismatch');
    item = parsed.data;
  } catch (error) {
    if (error instanceof GuestApiError && error.status === 401) redirect('/');
    if (error instanceof GuestApiError && error.status === 404) notFound();
    throw error;
  }

  const context = await guestPropertyContext(sid);
  item = { ...item, context };
  const browse = readMenuQuery(query, context.allergensEnabled !== false);
  const backToMenu = menuFilterHref(
    language,
    browse.allergens,
    browse.dietary,
    browse.query,
    browse.category,
    browse.section,
  );
  const brand = await guestLogoBrand(context);
  const presentation = context.presentation ?? GuestPresentationSchema.parse({});
  const copy = guestCopy(language),
    detailCopy = itemCopy(language);
  return (
    <main
      className="guest-shell item-shell guest-item"
      data-sticky-action={presentation.stickyBasket}
      lang={language}
      dir={textDirection(language)}
    >
      <GuestActionLayout enabled={presentation.stickyBasket} maxWidth={850}>
        <header className="guest-item-header">
          <Link className="back-link" href={backToMenu}>
            {isRtlLanguage(language) ? `${copy.backToMenu} →` : `← ${copy.backToMenu}`}
          </Link>
          <GuestLogo brand={brand} />
          <Link className="guest-item-cart" href={menuCartHref(backToMenu)}>
            {copy.cart} <span aria-hidden="true">↗</span>
          </Link>
        </header>
        <div className="guest-item-layout">
          <section className="guest-item-overview" aria-labelledby="item-heading">
            <ProductGallery
              key={item.id}
              className="item-hero"
              item={item}
              language={language}
              unavailable={copy.photoUnavailable}
            />
            <div className="guest-item-description">
              <div className="guest-item-eyebrow">{item.category?.name ?? detailCopy.details}</div>
              <h1 id="item-heading">{item.name}</h1>
              <div className="guest-item-price">
                <strong>{displayMoney(item.priceMinor, context, language)}</strong>
                {item.priceMinor !== item.regularPriceMinor && (
                  <del>{displayMoney(item.regularPriceMinor, context, language)}</del>
                )}
                <span>{detailCopy.priceEach}</span>
              </div>
              <div className="guest-item-badges">
                {item.promotion && (
                  <span className="promotion-badge">
                    {copy.promotion}: {item.promotion.name}
                  </span>
                )}
                {(!item.available || item.is86d) && (
                  <span className="unavailable-badge">{copy.unavailable}</span>
                )}
                {presentation.showDietaryTags &&
                  item.dietaryTags.map((tag) => (
                    <span className="guest-item-dietary" key={tag}>
                      {menuTagLabel(tag, language)}
                    </span>
                  ))}
              </div>
              {item.description && <p className="item-description">{item.description}</p>}
              <GuestLocation context={context} language={language} />
              {rateDisclosure(context) && (
                <p className="currency-disclosure">{rateDisclosure(context)}</p>
              )}
              {context.allergensEnabled !== false && (
                <section className="guest-item-allergens" aria-labelledby="allergen-heading">
                  <h2 id="allergen-heading">{copy.allergens}</h2>
                  {item.allergenTags.length > 0 && (
                    <ul>
                      {item.allergenTags.map((tag) => (
                        <li key={tag}>{menuTagLabel(tag, language)}</li>
                      ))}
                    </ul>
                  )}
                  {item.allergenDisclosure && <p>{item.allergenDisclosure}</p>}
                  <p>
                    {item.allergenTags.length ? detailCopy.allergenHint : detailCopy.noAllergens}
                  </p>
                </section>
              )}
            </div>
          </section>
          <AddToCartForm
            key={item.id}
            item={item}
            language={language}
            cartHref={menuCartHref(backToMenu)}
          />
        </div>
        {item.recommendations.length > 0 && (
          <section className="guest-item-recommendations" aria-labelledby="recommendations-heading">
            <div>
              <span className="guest-item-eyebrow">{detailCopy.recommendations}</span>
              <h2 id="recommendations-heading">{copy.youMayAlsoLike}</h2>
            </div>
            <div className="recommendation-grid">
              {item.recommendations.map((recommendation) => (
                <Link
                  key={`${recommendation.type}-${recommendation.item.id}`}
                  href={menuItemHref(recommendation.item.id, backToMenu)}
                >
                  <GuestImage
                    src={recommendation.item.imageUrl}
                    alt=""
                    unavailable={copy.photoUnavailable}
                  />
                  <span>{copy[recommendation.type]}</span>
                  <strong>{recommendation.item.name}</strong>
                  <small>{displayMoney(recommendation.item.priceMinor, context, language)}</small>
                </Link>
              ))}
            </div>
          </section>
        )}
        {item.imageUrl && <MenuPhotoCredits language={language} />}
      </GuestActionLayout>
    </main>
  );
}

function languageOrDefault(value?: string): LanguageTag {
  const parsed = LanguageTagSchema.safeParse(value ?? 'en');
  return parsed.success ? parsed.data : 'en';
}
