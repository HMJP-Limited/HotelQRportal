'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { GuestPresentation, MenuResponse } from '@hotelqr/contracts';
import { GuestImage } from '../components/guest-image';
import { guestCopy } from '../lib/guest-copy';
import { displayMoney } from '../lib/display-money';
import { featuredMenuItem, searchMenu } from '../lib/guest-presentation';

type MenuItem = MenuResponse['items'][number];

export function MenuBrowser({
  menu,
  presentation,
}: {
  menu: MenuResponse;
  presentation: GuestPresentation;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const copy = guestCopy(menu.language);
  const categories = menu.categories.filter((entry) =>
    menu.items.some((item) => item.category?.id === entry.id),
  );
  const uncategorised = menu.items.some((item) => !item.category);
  const filtered = searchMenu(menu.items, query).filter(
    (item) =>
      category === 'all' || (category === 'more' ? !item.category : item.category?.id === category),
  );
  const featured = featuredMenuItem(filtered, presentation.featuredMenuItemId);
  const ordered =
    featured && ['gallery', 'mosaic'].includes(presentation.design)
      ? [featured, ...filtered.filter((item) => item.id !== featured.id)]
      : filtered;
  const focused = filtered.find((item) => item.id === focusedId) ?? featured;
  const focusedIndex = focused ? filtered.findIndex((item) => item.id === focused.id) : -1;
  const thumbnailStart = Math.max(0, Math.min(focusedIndex - 2, filtered.length - 6));
  const selectedCategory = categories.find((entry) => entry.id === category);
  const navigate = (id: string) => {
    setCategory(id);
    setFocusedId(null);
  };
  const categoryOptions = [
    { id: 'all', name: copy.allItems },
    ...categories,
    ...(uncategorised ? [{ id: 'more', name: copy.more }] : []),
  ];

  function price(item: MenuItem) {
    return (
      <span className="price-stack">
        <strong>{displayMoney(item.priceMinor, menu.context, menu.language)}</strong>
        {item.priceMinor !== item.regularPriceMinor ? (
          <del>{displayMoney(item.regularPriceMinor, menu.context, menu.language)}</del>
        ) : null}
      </span>
    );
  }

  function tags(item: MenuItem) {
    return (
      <>
        {presentation.showDietaryTags && item.dietaryTags.length ? (
          <div className="tag-list tag-list--positive" aria-label={copy.dietary}>
            {item.dietaryTags.map((tag) => (
              <span key={tag}>{tag.replaceAll('_', ' ')}</span>
            ))}
          </div>
        ) : null}
        {item.allergenTags.length ? (
          <div className="tag-list tag-list--warning" aria-label={copy.allergens}>
            {item.allergenTags.map((tag) => (
              <span key={tag}>{tag.replaceAll('_', ' ')}</span>
            ))}
          </div>
        ) : null}
      </>
    );
  }

  function card(item: MenuItem, index: number, spotlight = false) {
    const href = `/menu/item/${item.id}?lang=${encodeURIComponent(menu.language)}`;
    return (
      <article className={`menu-card${spotlight ? ' menu-card--spotlight' : ''}`} key={item.id}>
        <Link className="menu-card__photo-link" href={href} aria-label={item.name}>
          <GuestImage
            src={item.imageUrl}
            alt=""
            unavailable={copy.photoUnavailable}
            loading={index < 2 ? 'eager' : 'lazy'}
            className="menu-card__image"
          />
        </Link>
        <div className="menu-card__body">
          <div className="menu-card__heading">
            <h3>{item.name}</h3>
            {price(item)}
          </div>
          {!item.available ? <span className="unavailable-badge">{copy.unavailable}</span> : null}
          {item.featured ? <span className="featured-badge">{copy.featured}</span> : null}
          {item.promotion ? (
            <span className="promotion-badge">
              {copy.promotion}: {item.promotion.name}
            </span>
          ) : null}
          {presentation.showDescriptions && item.description ? <p>{item.description}</p> : null}
          {tags(item)}
          <Link className="detail-link" href={href}>
            {copy.viewDetails} <span aria-hidden="true">→</span>
          </Link>
        </div>
      </article>
    );
  }

  const navigation = (
    <nav
      className={presentation.design === 'market' ? 'guest-category-rail' : 'menu-category-nav'}
      aria-label={copy.categories}
    >
      {categoryOptions.map((entry) => (
        <button
          key={entry.id}
          type="button"
          aria-pressed={entry.id === category}
          onClick={() => navigate(entry.id)}
        >
          {entry.name}
        </button>
      ))}
    </nav>
  );

  return (
    <section className="guest-menu-browser" aria-label={copy.menu}>
      {presentation.showSearch ? (
        <label className="guest-menu-search">
          <span>{copy.searchMenu}</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={copy.searchPlaceholder}
            maxLength={100}
          />
        </label>
      ) : null}
      {presentation.design === 'concierge' ? (
        <nav className="guest-photo-categories" aria-label={copy.categories}>
          {categoryOptions.map((entry) => {
            const item = menu.items.find(
              (candidate) =>
                entry.id === 'all' ||
                (entry.id === 'more' ? !candidate.category : candidate.category?.id === entry.id),
            );
            return (
              <button
                type="button"
                key={entry.id}
                aria-pressed={category === entry.id}
                onClick={() => navigate(entry.id)}
              >
                {item ? (
                  <GuestImage src={item.imageUrl} alt="" unavailable={copy.photoUnavailable} />
                ) : null}
                <span>{entry.name}</span>
              </button>
            );
          })}
        </nav>
      ) : presentation.design !== 'market' ? (
        navigation
      ) : null}
      <div className={presentation.design === 'market' ? 'guest-market-layout' : undefined}>
        {presentation.design === 'market' ? navigation : null}
        <div className="guest-menu-results">
          <header className="guest-menu-results__heading">
            <div>
              <h2>{selectedCategory?.name ?? copy.menu}</h2>
              {selectedCategory?.description ? <p>{selectedCategory.description}</p> : null}
            </div>
            <span role="status">
              {filtered.length} {copy.items}
            </span>
          </header>
          {!filtered.length ? (
            <div className="empty-state">
              <p>{copy.noItems}</p>
              {query ? (
                <button type="button" className="secondary-button" onClick={() => setQuery('')}>
                  {copy.clearSearch}
                </button>
              ) : null}
            </div>
          ) : presentation.design === 'spotlight' && focused ? (
            <>
              {card(focused, 0, true)}
              <div className="guest-spotlight-navigation">
                <button
                  type="button"
                  disabled={focusedIndex <= 0}
                  onClick={() => setFocusedId(filtered[focusedIndex - 1].id)}
                  aria-label={copy.previousDish}
                >
                  ←
                </button>
                <span>
                  {focusedIndex + 1} / {filtered.length}
                </span>
                <button
                  type="button"
                  disabled={focusedIndex >= filtered.length - 1}
                  onClick={() => setFocusedId(filtered[focusedIndex + 1].id)}
                  aria-label={copy.nextDish}
                >
                  →
                </button>
              </div>
              <div className="guest-spotlight-thumbnails" aria-label={copy.chooseDish}>
                {filtered.slice(thumbnailStart, thumbnailStart + 6).map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    aria-pressed={item.id === focused.id}
                    onClick={() => setFocusedId(item.id)}
                  >
                    <GuestImage src={item.imageUrl} alt="" unavailable={copy.photoUnavailable} />
                    <span>{item.name}</span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="menu-list" data-item-count={ordered.length}>
              {ordered.map((item, index) => card(item, index))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
