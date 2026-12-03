'use client';
import { useEffect, useId, useRef, useState } from 'react';
import {
  DietaryTagSchema,
  type AllergenTag,
  type DietaryTag,
  type LanguageTag,
} from '@hotelqr/contracts';
import { guestCopy, menuTagLabel } from '../lib/guest-copy';
import { MenuIcon } from './menu-icon';
export function menuFilterHref(
  language: string,
  allergens: string[],
  dietary: string[],
  query = '',
  category = 'all',
) {
  const params = new URLSearchParams({ lang: language });
  if (allergens.length) params.set('filter', allergens.join(','));
  if (dietary.length) params.set('dietary', dietary.join(','));
  if (query) params.set('q', query);
  if (category !== 'all') params.set('category', category);
  return `/menu?${params}`;
}
export function MenuFilters({
  disabled,
  language,
  allergens,
  dietary,
  availableAllergens,
  query,
  category,
}: {
  disabled: boolean;
  language: LanguageTag;
  allergens: AllergenTag[];
  dietary: DietaryTag[];
  availableAllergens: AllergenTag[];
  query: string;
  category: string;
}) {
  const copy = guestCopy(language),
    [open, setOpen] = useState(false),
    id = useId(),
    dialog = useRef<HTMLDialogElement>(null),
    form = useRef<HTMLFormElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const count = allergens.length + dietary.length;
  useEffect(() => {
    if (!open) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    form.current?.reset();
    dialog.current?.showModal();
    return () => {
      dialog.current?.close();
      document.body.style.overflow = overflow;
      trigger.current?.focus({ preventScroll: true });
    };
  }, [open]);
  return (
    <>
      <button
        disabled={disabled}
        className="menu-filter-trigger"
        ref={trigger}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <MenuIcon name="filter" />
        {copy.filters}
        {count > 0 && <span>{count}</span>}
      </button>
      {open && (
        <dialog
          ref={dialog}
          className="menu-filter-drawer"
          aria-labelledby={id}
          dir={language === 'ar' ? 'rtl' : undefined}
          onCancel={(event) => {
            event.preventDefault();
            setOpen(false);
          }}
        >
          <header>
            <div>
              <span>{copy.menu}</span>
              <h2 id={id}>{copy.filters}</h2>
            </div>
            <button type="button" aria-label={copy.closeFilters} onClick={() => setOpen(false)}>
              <MenuIcon name="close" />
            </button>
          </header>
          <form action="/menu" method="get" ref={form}>
            <input type="hidden" name="lang" value={language} />
            {query && <input type="hidden" name="q" value={query} />}
            <input type="hidden" name="category" value={category} />
            <p className="menu-filter-guidance">{copy.filterGuidance}</p>
            <fieldset>
              <legend>{copy.dietaryPreferences}</legend>
              <div className="menu-filter-choices">
                {DietaryTagSchema.options.map((tag) => (
                  <label key={tag}>
                    <input
                      type="checkbox"
                      name="dietary"
                      value={tag}
                      defaultChecked={dietary.includes(tag)}
                    />
                    <span>{menuTagLabel(tag, language)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            {availableAllergens.length > 0 && (
              <fieldset>
                <legend>{copy.excludeAllergens}</legend>
                <div className="menu-filter-choices">
                  {[...new Set([...availableAllergens, ...allergens])].map((tag) => (
                    <label key={tag}>
                      <input
                        type="checkbox"
                        name="filter"
                        value={tag}
                        defaultChecked={allergens.includes(tag)}
                      />
                      <span>{menuTagLabel(tag, language)}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <p className="menu-filter-note">{copy.ingredientGuidance}</p>
            <footer>
              <a href={menuFilterHref(language, [], [], query, category)}>{copy.clearFilters}</a>
              <button type="submit" className="primary-button">
                {copy.applyFilters}
                <MenuIcon name="check" />
              </button>
            </footer>
          </form>
        </dialog>
      )}
    </>
  );
}
