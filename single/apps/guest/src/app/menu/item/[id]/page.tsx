import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { LanguageTag, MenuItemDetail } from '@hotelqr/contracts';
import { LanguageTagSchema, MenuItemDetailSchema } from '@hotelqr/contracts';
import { guestApi, GuestApiError } from '../../../lib/api';
import { guestCopy } from '../../../lib/guest-copy';
import { AddToCartForm } from './add-to-cart-form';

export const dynamic = 'force-dynamic';

export default async function ItemPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ lang?: string }>;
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
    throw error;
  }

  const copy = guestCopy(language);
  return (
    <main className="guest-shell item-shell">
      <Link className="back-link" href={`/menu?lang=${language}`}>
        ← {copy.backToMenu}
      </Link>
      {item.imageUrl ? (
        <img className="item-hero" src={item.imageUrl} alt="" width="720" height="480" />
      ) : null}
      <article className="item-detail">
        <div className="menu-card__heading">
          <h1>{item.name}</h1>
          <strong>{formatMoney(item.priceMinor, item.currency, language)}</strong>
        </div>
        {!item.available ? <p className="unavailable-badge">{copy.unavailable}</p> : null}
        {item.description ? <p className="item-description">{item.description}</p> : null}
        {item.allergenDisclosure ? (
          <section className="allergen-disclosure" aria-labelledby="allergen-heading">
            <h2 id="allergen-heading">{copy.allergens}</h2>
            <p>{item.allergenDisclosure}</p>
          </section>
        ) : null}
        <AddToCartForm item={item} />
      </article>
    </main>
  );
}

function languageOrDefault(value?: string): LanguageTag {
  const parsed = LanguageTagSchema.safeParse(value ?? 'en');
  return parsed.success ? parsed.data : 'en';
}

function formatMoney(value: string, currency: string, language: string) {
  return new Intl.NumberFormat(language === 'pcm' ? 'en-NG' : language, {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(Number(value) / 100);
}
