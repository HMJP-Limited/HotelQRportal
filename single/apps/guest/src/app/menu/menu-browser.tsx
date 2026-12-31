'use client';

import { firstItemAdded } from '../lib/order-metrics';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { allergenConflicts } from '@hotelqr/contracts/guest-menu';
import { GuestClientError, guestClient } from '../lib/guest-client';
import { AddToCartForm } from './item/[id]/add-to-cart-form';
import { journeyError } from '../lib/journey-copy';
import { itemCopy } from './item/item-copy';
import type {
  CartItem,
  CartResponse,
  AllergenTag,
  DietaryTag,
  GuestMenuSection,
  GuestPresentation,
  MenuResponse,
} from '@hotelqr/contracts';
import { ProductGallery } from '../components/product-gallery';
import { GuestImage } from '../components/guest-image';
import { MenuFilters } from './menu-filters';
import { MenuSwitcher } from './menu-switcher';
import {
  availableMenus,
  initialMenu,
  itemsInMenu,
  menuCartHref,
  menuFilterHref,
  menuItemHref,
} from './menu-navigation';
import { CategoryPicker } from './category-picker';
import { ReopenOrderPanel, useOrderPanel } from './order-dock';
import { MenuIcon } from './menu-icon';
import { guestCopy, menuTagLabel } from '../lib/guest-copy';
import { displayMoney } from '../lib/display-money';
import { featuredMenuItem, searchMenu } from '../lib/guest-presentation';

type MenuItem = MenuResponse['items'][number];

const desktopSpotlight = '(min-width: 768px)';
function subscribeToWidth(update: () => void) {
  const size = window.matchMedia(desktopSpotlight);
  size.addEventListener('change', update);
  return () => size.removeEventListener('change', update);
}
const isDesktop = () => window.matchMedia(desktopSpotlight).matches;
const serverWidth = () => false;

export function MenuBrowser({
  menu,
  presentation,
  allergens = [],
  dietary = [],
}: {
  menu: MenuResponse;
  presentation: GuestPresentation;
  allergens?: AllergenTag[];
  dietary?: DietaryTag[];
}) {
  const [interactive, setInteractive] = useState(false);
  useEffect(() => setInteractive(true), []);
  const wide = useSyncExternalStore(subscribeToWidth, isDesktop, serverWidth);
  const params = useSearchParams();
  const query = params.get('q')?.slice(0, 100) ?? '';
  const requestedCategory = params.get('category');
  const sections = availableMenus(menu);
  const section = initialMenu(menu, presentation, params.get('menu'), requestedCategory);
  const sectionItems = itemsInMenu(menu, section);
  const category =
    requestedCategory &&
    (requestedCategory === 'more' || menu.categories.some((c) => c.id === requestedCategory))
      ? requestedCategory
      : 'all';
  const currentMenuHref = menuFilterHref(
    menu.language,
    allergens,
    dietary,
    query,
    category,
    section,
  );
  const otherSection = sections.find((entry) => entry !== section);
  const alternateMatch =
    otherSection && query.trim() && searchMenu(itemsInMenu(menu, otherSection), query).length > 0
      ? otherSection
      : undefined;
  const categories = menu.categories.filter(
    (entry) => entry.id === category || sectionItems.some((item) => item.category?.id === entry.id),
  );
  const uncategorised = category === 'more' || sectionItems.some((item) => !item.category);
  const root = useRef<HTMLElement>(null),
    discovery = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = discovery.current;
    if (!node) return;
    const update = () =>
      root.current?.style.setProperty('--menu-discovery-height', `${node.offsetHeight}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const copy = guestCopy(menu.language);
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const adding = useRef(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ item: MenuItem; conflicts: AllergenTag[] } | null>(null);
  const [notice, setNotice] = useState('');
  const { cart, setCart } = useOrderPanel();
  const linesByProduct = new Map<string, CartItem[]>();
  for (const line of cart?.items ?? []) {
    const lines = linesByProduct.get(line.outletMenuItemId) ?? [];
    lines.push(line);
    linesByProduct.set(line.outletMenuItemId, lines);
  }
  async function changeQuantity(line: CartItem, delta: number) {
    if (adding.current) return;
    const quantity = line.quantity + delta;
    adding.current = true;
    setBusy(true);
    setNotice('');
    try {
      const next = await guestClient<CartResponse>(
        'cart/items/' + line.id,
        quantity ? { method: 'PATCH', body: JSON.stringify({ quantity }) } : { method: 'DELETE' },
      );
      setCart(next);
    } catch (error) {
      setNotice(journeyError(menu.language, error));
      router.refresh();
    } finally {
      adding.current = false;
      setBusy(false);
    }
  }
  const labels = itemCopy(menu.language);
  const closePreview = () => dialog.current?.close();
  useEffect(() => {
    if (preview && !dialog.current?.open) dialog.current?.showModal();
  }, [preview]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 5500);
    return () => window.clearTimeout(timer);
  }, [notice]);
  function added(item: MenuItem) {
    setNotice(
      menu.language === 'ar'
        ? 'أضيف إلى السلة · ' + item.name
        : menu.language === 'pcm'
          ? item.name + ' don enter your basket.'
          : item.name + ' added to cart.',
    );
  }
  async function quickAdd(item: MenuItem) {
    if (adding.current || menu.paused || !item.available) return;
    setNotice('');
    if (item.modifierGroups.some((g) => g.min > 0)) {
      setPreview({ item, conflicts: [] });
      return;
    }
    adding.current = true;
    setBusy(true);
    try {
      const next = await guestClient<CartResponse>('cart/items', {
        method: 'POST',
        body: JSON.stringify({
          outletMenuItemId: item.id,
          quantity: 1,
          selectedModifiers: [],
          notes: null,
          allergenAcknowledgements: [],
        }),
      });
      setCart(next);
      firstItemAdded(next.cartId);
      added(item);
    } catch (e) {
      if (e instanceof GuestClientError && e.code === 'ALLERGEN_ACK_REQUIRED') {
        const tags = allergenConflicts(
          (e.details as { conflicts?: unknown } | undefined)?.conflicts,
        );
        setPreview({ item, conflicts: tags });
      } else setNotice(journeyError(menu.language, e));
    } finally {
      adding.current = false;
      setBusy(false);
    }
  }
  const matching = searchMenu(sectionItems, query);
  const filtered = matching.filter(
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
  const menuName = (menuSection: GuestMenuSection) =>
    menuSection === 'food' ? copy.foodMenu : copy.drinksMenu;
  const switchMenu = (next: GuestMenuSection) => {
    if (next === section) return;
    setFocusedId(null);
    history.pushState(
      null,
      '',
      menuFilterHref(menu.language, allergens, dietary, query, 'all', next),
    );
  };
  const setQuery = (text: string) => {
    setFocusedId(null);
    history.replaceState(
      null,
      '',
      menuFilterHref(menu.language, allergens, dietary, text, category, section),
    );
  };
  const navigate = (id: string) => {
    setFocusedId(null);
    history.replaceState(
      null,
      '',
      menuFilterHref(menu.language, allergens, dietary, query, id, section),
    );
  };
  const categoryOptions = [
    { id: 'all', name: copy.allItems },
    ...categories,
    ...(uncategorised ? [{ id: 'more', name: copy.more }] : []),
  ];

  const categoryCounts: Record<string, number> = { all: matching.length };
  for (const item of matching) {
    const key = item.category?.id ?? 'more';
    categoryCounts[key] = (categoryCounts[key] ?? 0) + 1;
  }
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
              <span key={tag}>{menuTagLabel(tag, menu.language)}</span>
            ))}
          </div>
        ) : null}
        {menu.context.allergensEnabled !== false && item.allergenTags.length ? (
          <div className="tag-list tag-list--warning" aria-label={copy.allergens}>
            {item.allergenTags.map((tag) => (
              <span key={tag}>{menuTagLabel(tag, menu.language)}</span>
            ))}
          </div>
        ) : null}
      </>
    );
  }

  function card(item: MenuItem, index: number, spotlight = false) {
    const lines = linesByProduct.get(item.id) ?? [];
    const qty = lines.reduce((sum, l) => sum + l.quantity, 0);
    const editable =
      lines.length === 1 &&
      !lines[0].notes &&
      !lines[0].selectedModifiers.length &&
      !item.modifierGroups.length;
    const requiresOptions = item.modifierGroups.some((group) => group.min > 0);
    const actionLabel = requiresOptions
      ? menu.language === 'ar'
        ? 'اختر الخيارات'
        : menu.language === 'pcm'
          ? 'Pick options'
          : 'Choose options'
      : menu.language === 'ar'
        ? 'أضف'
        : 'Add';
    const href = menuItemHref(item.id, currentMenuHref);
    return (
      <article
        className={`menu-card${spotlight ? ' menu-card--spotlight' : ''}`}
        data-available={item.available}
        data-menu-section={item.menuSection}
        key={item.id}
      >
        {/* Keep the filtered menu in browser history and load the item directly.
            A client navigation can stall while the search URL is being replaced. */}
        <a className="menu-card__photo-link" href={href} aria-label={item.name}>
          <GuestImage
            src={item.imageUrl}
            alt={item.photos?.[0]?.alt || ''}
            fit={item.photoFit}
            unavailable={copy.photoUnavailable}
            loading={index < 2 ? 'eager' : 'lazy'}
            className="menu-card__image"
          />
        </a>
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
          {presentation.showDescriptions && item.description ? (
            <p className="product-excerpt">{item.description}</p>
          ) : null}
          {tags(item)}
          {menu.context.allergensEnabled !== false && item.allergenDisclosure && (
            <p className="menu-card__allergen-note">{item.allergenDisclosure}</p>
          )}
          <div className="menu-quick-actions">
            <button
              type="button"
              aria-haspopup="dialog"
              disabled={!interactive || busy}
              title={copy.viewDetails}
              aria-label={
                copy.viewDetails +
                ' · ' +
                item.name +
                ((item.photos?.length ?? 0) > 1
                  ? ' · ' + item.photos!.length + (menu.language === 'ar' ? ' صور' : ' photos')
                  : '')
              }
              onClick={() => {
                setNotice('');
                setPreview({ item, conflicts: [] });
              }}
            >
              <MenuIcon name="eye" />
              {(item.photos?.length ?? 0) > 1 && (
                <span className="photo-total">{item.photos!.length}</span>
              )}
            </button>
            {qty && editable ? (
              <div className="menu-stepper">
                <button
                  type="button"
                  disabled={!interactive || busy}
                  aria-label={labels.decrease + ' · ' + item.name}
                  onClick={() => void changeQuantity(lines[0], -1)}
                >
                  −
                </button>
                <output aria-live="polite">{qty}</output>
                <button
                  type="button"
                  disabled={!interactive || busy || menu.paused || !item.available || qty >= 99}
                  aria-label={labels.increase + ' · ' + item.name}
                  onClick={() => void changeQuantity(lines[0], 1)}
                >
                  +
                </button>
              </div>
            ) : qty ? (
              <Link
                className="menu-edit-choices"
                href={menuCartHref(currentMenuHref, lines[0].id, lines.length === 1)}
              >
                {menu.language === 'ar'
                  ? 'تعديل الخيارات'
                  : menu.language === 'pcm'
                    ? 'Change choices'
                    : 'Edit choices'}{' '}
                ({qty})
              </Link>
            ) : (
              <button
                type="button"
                disabled={!interactive || busy || menu.paused || !item.available}
                className="product-add"
                title={labels.add}
                aria-label={
                  (requiresOptions ? actionLabel + ' · ' + labels.add : labels.add) +
                  ' · ' +
                  item.name
                }
                onClick={() => void quickAdd(item)}
              >
                <MenuIcon name="cartPlus" />
                <span>{actionLabel}</span>
              </button>
            )}
          </div>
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
          <span>{entry.name}</span>
          <small aria-hidden="true">{categoryCounts[entry.id] ?? 0}</small>
        </button>
      ))}
    </nav>
  );

  return (
    <section className="guest-menu-browser" aria-label={copy.menu} ref={root}>
      <dialog
        ref={dialog}
        className="menu-preview"
        aria-labelledby="menu-preview-title"
        onClose={() => setPreview(null)}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            const r = e.currentTarget.getBoundingClientRect();
            if (
              e.clientX < r.left ||
              e.clientX > r.right ||
              e.clientY < r.top ||
              e.clientY > r.bottom
            )
              closePreview();
          }
        }}
      >
        {preview && (
          <>
            <header>
              <h2 id="menu-preview-title">{preview.item.name}</h2>
              <button
                type="button"
                autoFocus
                aria-label={menu.language === 'ar' ? 'إغلاق' : 'Close quick view'}
                onClick={closePreview}
              >
                <MenuIcon name="close" />
              </button>
            </header>
            <div className="menu-preview-content">
              {preview.item.imageUrl && (
                <ProductGallery
                  key={preview.item.id}
                  item={preview.item}
                  language={menu.language}
                  unavailable={copy.photoUnavailable}
                />
              )}
              {price(preview.item)}
              {preview.item.description && <p>{preview.item.description}</p>}
              {tags(preview.item)}
              {menu.context.allergensEnabled !== false && (
                <p>
                  {preview.item.allergenDisclosure ||
                    (preview.item.allergenTags.length ? labels.allergenHint : labels.noAllergens)}
                </p>
              )}
              <AddToCartForm
                key={preview.item.id}
                item={{
                  ...preview.item,
                  context: menu.context,
                  is86d: false,
                  available: preview.item.available && !menu.paused,
                }}
                language={menu.language}
                initialConflicts={preview.conflicts}
                onAdded={(cart) => {
                  setCart(cart);
                  added(preview.item);
                  closePreview();
                }}
              />
            </div>
          </>
        )}
      </dialog>
      <div className="menu-discovery" ref={discovery}>
        {notice && (
          <div className="menu-action-feedback" role="status">
            {notice} <Link href={menuCartHref(currentMenuHref)}>{copy.cart}</Link>{' '}
            <button
              type="button"
              aria-label={menu.language === 'ar' ? 'إغلاق' : 'Dismiss'}
              onClick={() => setNotice('')}
            >
              <MenuIcon name="close" />
            </button>
          </div>
        )}

        <MenuSwitcher
          layout={presentation.menuSwitcher}
          sections={sections}
          section={section}
          language={menu.language}
          disabled={!interactive}
          onChange={switchMenu}
        />
        <div className="menu-toolbar" data-search={presentation.showSearch}>
          {presentation.showSearch ? (
            <div className="guest-menu-search">
              <MenuIcon name="search" />
              <input
                type="search"
                disabled={!interactive}
                aria-label={copy.searchMenu}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={section === 'food' ? copy.searchFood : copy.searchDrinks}
                maxLength={100}
              />
              {query && (
                <button type="button" aria-label={copy.clearSearch} onClick={() => setQuery('')}>
                  <MenuIcon name="close" />
                </button>
              )}
            </div>
          ) : null}
          <CategoryPicker
            disabled={!interactive}
            language={menu.language}
            options={categoryOptions}
            counts={categoryCounts}
            selected={category}
            select={navigate}
          />
          <MenuFilters
            disabled={!interactive}
            language={menu.language}
            allergens={allergens}
            dietary={dietary}
            availableAllergens={
              menu.context.allergensEnabled !== false ? menu.allergenPolicy.tags : allergens
            }
            query={query}
            category={category}
            section={section}
          />
          {presentation.stickyBasket && <ReopenOrderPanel language={menu.language} />}
        </div>
        {allergens.length + dietary.length > 0 && (
          <div className="menu-active-filters" aria-label={copy.activeFilters}>
            {dietary.map((tag) => (
              <a
                key={`diet-${tag}`}
                href={menuFilterHref(
                  menu.language,
                  allergens,
                  dietary.filter((value) => value !== tag),
                  query,
                  category,
                  section,
                )}
                aria-label={`${copy.clearFilters}: ${menuTagLabel(tag, menu.language)}`}
              >
                {menuTagLabel(tag, menu.language)}
                <MenuIcon name="close" />
              </a>
            ))}
            {allergens.map((tag) => (
              <a
                key={tag}
                href={menuFilterHref(
                  menu.language,
                  allergens.filter((value) => value !== tag),
                  dietary,
                  query,
                  category,
                  section,
                )}
                aria-label={`${copy.clearFilters}: ${menuTagLabel(tag, menu.language)}`}
              >
                <MenuIcon name="minus" />
                {menuTagLabel(tag, menu.language)}
                <MenuIcon name="close" />
              </a>
            ))}
            <a href={menuFilterHref(menu.language, [], [], query, category, section)}>
              {copy.clearFilters}
            </a>
          </div>
        )}
        {presentation.design === 'concierge' ? (
          <nav className="guest-photo-categories" aria-label={copy.categories}>
            {categoryOptions.map((entry) => {
              const item = sectionItems.find(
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
      </div>
      <div className={presentation.design === 'market' ? 'guest-market-layout' : undefined}>
        {presentation.design === 'market' ? navigation : null}
        <div className="guest-menu-results">
          <header className="guest-menu-results__heading">
            <div>
              <h2>
                {category === 'more' ? copy.more : (selectedCategory?.name ?? menuName(section))}
              </h2>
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
              {alternateMatch && (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => switchMenu(alternateMatch)}
                >
                  {menuName(alternateMatch)}
                </button>
              )}
              <a
                className="secondary-button"
                href={menuFilterHref(menu.language, [], [], '', 'all', section)}
              >
                {copy.resetMenu}
              </a>
            </div>
          ) : presentation.design === 'spotlight' && wide && focused ? (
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
