'use client';
import { GuestPageAction } from '../../../components/guest-action-layout';

import { journeyError } from '../../../lib/journey-copy';
import { firstItemAdded } from '../../../lib/order-metrics';
import {
  AllergenTagSchema,
  type AllergenTag,
  type LanguageTag,
  type MenuItemDetail,
  type SelectedModifier,
} from '@hotelqr/contracts';
import type { CartResponse } from '@hotelqr/contracts';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { GuestClientError, guestClient } from '../../../lib/guest-client';
import { displayMoney } from '../../../lib/display-money';
import { menuTagLabel } from '../../../lib/guest-copy';
import { itemCopy } from '../item-copy';

export function AddToCartForm({
  item,
  language = 'en',
  cartHref = '/cart',
  onAdded,
  initialConflicts = [],
}: {
  item: MenuItemDetail;
  language?: LanguageTag;
  cartHref?: string;
  onAdded?: (cart: CartResponse) => void;
  initialConflicts?: AllergenTag[];
}) {
  const router = useRouter(),
    id = useId(),
    inFlight = useRef(false);
  const [quantity, setQuantity] = useState('1');
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [notes, setNotes] = useState('');
  const [conflicts, setConflicts] = useState<AllergenTag[]>(initialConflicts);
  const [acknowledged, setAcknowledged] = useState<AllergenTag[]>([]);
  const [error, setError] = useState('');
  const [invalid, setInvalid] = useState<Record<string, boolean>>({});
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);
  const copy = itemCopy(language),
    blocked = !item.available || item.is86d;
  const count = Number(quantity),
    validQuantity = quantity.trim() !== '' && Number.isInteger(count) && count >= 1 && count <= 99;
  const selectedModifiers = useMemo<SelectedModifier[]>(
    () =>
      Object.entries(selected).flatMap(([groupId, optionIds]) =>
        optionIds.map((optionId) => ({ groupId, optionId, qty: 1 })),
      ),
    [selected],
  );
  const unitMinor = useMemo(
    () =>
      BigInt(item.priceMinor) +
      item.modifierGroups.reduce(
        (sum, group) =>
          sum +
          group.options
            .filter((option) => selected[group.id]?.includes(option.id))
            .reduce((total, option) => total + BigInt(option.priceDeltaMinor), 0n),
        0n,
      ),
    [item, selected],
  );
  const subtotal = validQuantity
    ? displayMoney(String(unitMinor * BigInt(count)), item.context, language)
    : '—';
  const [focusTarget, setFocusTarget] = useState<{ key: string } | null>(null);
  useEffect(() => {
    if (!focusTarget) return;
    const target = document.getElementById(`${id}-${focusTarget.key}`);
    target?.focus();
    target?.scrollIntoView({ block: 'center' });
  }, [focusTarget, id]);
  function focus(key: string) {
    setFocusTarget({ key });
  }

  function choose(groupId: string, optionId: string, type: string, checked: boolean) {
    setSelected((current) => {
      const values = current[groupId] ?? [];
      return {
        ...current,
        [groupId]:
          type === 'single'
            ? [optionId]
            : checked
              ? [...new Set([...values, optionId])]
              : values.filter((value) => value !== optionId),
      };
    });
    setInvalid((current) => ({ ...current, [groupId]: false }));
    setConflicts([]);
    setAcknowledged([]);
    setError('');
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (inFlight.current || blocked || expired) return;
    setError('');
    const errors: Record<string, boolean> = {};
    for (const group of item.modifierGroups) {
      const size = selected[group.id]?.length ?? 0;
      if (size < group.min || (group.max !== null && size > group.max)) errors[group.id] = true;
    }
    if (!validQuantity) errors.quantity = true;
    if (conflicts.some((tag) => !acknowledged.includes(tag))) errors.acknowledgement = true;
    setInvalid(errors);
    if (Object.keys(errors).length) {
      setError(errors.acknowledgement ? copy.acknowledgeError : copy.reviewChoices);
      focus(Object.keys(errors)[0]);
      return;
    }
    inFlight.current = true;
    setBusy(true);
    try {
      const cart = await guestClient<CartResponse>('cart/items', {
        method: 'POST',
        body: JSON.stringify({
          outletMenuItemId: item.id,
          quantity: count,
          selectedModifiers,
          notes: notes.trim() || null,
          allergenAcknowledgements: acknowledged,
        }),
      });
      firstItemAdded(cart.cartId);
      if (onAdded) onAdded(cart);
      else {
        router.push(cartHref);
        router.refresh();
      }
    } catch (caught) {
      if (caught instanceof GuestClientError && caught.code === 'ALLERGEN_ACK_REQUIRED') {
        const values = AllergenTagSchema.array().safeParse(
          (caught.details as { conflicts?: unknown } | undefined)?.conflicts,
        );
        setConflicts(values.success ? [...new Set(values.data)] : []);
        setAcknowledged([]);
        setError(copy.conflictError);
        focus(values.success && values.data.length ? 'acknowledgement' : 'error');
      } else {
        const sessionExpired = caught instanceof GuestClientError && caught.status === 401;
        setExpired(sessionExpired);
        setError(
          sessionExpired
            ? copy.sessionExpired
            : caught instanceof Error
              ? journeyError(language, caught)
              : copy.failure,
        );
        focus('error');
      }
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <form
      id={`${id}-form`}
      className="commerce-form guest-item-form"
      onSubmit={submit}
      noValidate
      aria-labelledby={`${id}-heading`}
      aria-busy={busy}
    >
      <header className="guest-item-form-header">
        <h2 id={`${id}-heading`}>{copy.customise}</h2>
        <p>{copy.customiseHint}</p>
      </header>
      {item.modifierGroups.map((group) => {
        const selectedCount = selected[group.id]?.length ?? 0;
        const limit =
          group.max === null
            ? `${copy.choose} ${group.min} ${copy.orMore}`
            : group.min === group.max
              ? `${copy.choose} ${group.min}`
              : group.min === 0
                ? `${copy.choose} ${copy.upTo} ${group.max}`
                : `${copy.choose} ${group.min}–${group.max}`;
        return (
          <fieldset
            className="modifier-picker"
            key={group.id}
            id={`${id}-${group.id}`}
            tabIndex={-1}
            aria-describedby={`${id}-${group.id}-hint${invalid[group.id] ? ` ${id}-${group.id}-error` : ''}`}
            aria-invalid={!!invalid[group.id]}
            disabled={busy || blocked}
          >
            <legend>
              {group.name}{' '}
              <span className="guest-item-requirement">
                {group.min > 0 ? copy.required : copy.optional}
              </span>
            </legend>
            <div className="guest-item-group-meta">
              <p id={`${id}-${group.id}-hint`}>{limit}</p>
              <span>
                {selectedCount} {copy.selected}
              </span>
            </div>
            {group.options.map((option) => {
              const checked = selected[group.id]?.includes(option.id) ?? false;
              const atLimit =
                group.type === 'multiple' &&
                !checked &&
                group.max !== null &&
                selectedCount >= group.max;
              return (
                <label className="guest-item-option" key={option.id} data-selected={checked}>
                  <input
                    type={group.type === 'single' ? 'radio' : 'checkbox'}
                    name={`modifier-${group.id}`}
                    checked={checked}
                    disabled={atLimit}
                    onChange={(event) =>
                      choose(group.id, option.id, group.type, event.currentTarget.checked)
                    }
                  />
                  <span className="guest-item-option-copy">
                    <strong>{option.name}</strong>
                    {item.context.allergensEnabled !== false && option.allergenTags.length > 0 && (
                      <span className="guest-item-option-allergens">
                        {copy.optionAllergens}:{' '}
                        {option.allergenTags.map((tag) => menuTagLabel(tag, language)).join(' · ')}
                      </span>
                    )}
                  </span>
                  <small>
                    {option.priceDeltaMinor === '0'
                      ? copy.included
                      : `+${displayMoney(option.priceDeltaMinor, item.context, language)}`}
                  </small>
                </label>
              );
            })}
            {group.min === 0 && group.type === 'single' && selectedCount > 0 && (
              <button
                className="guest-item-clear"
                type="button"
                onClick={() => {
                  setSelected((current) => ({ ...current, [group.id]: [] }));
                  setConflicts([]);
                  setAcknowledged([]);
                  setError('');
                }}
              >
                {copy.clearChoice}
              </button>
            )}
            {invalid[group.id] && (
              <p className="guest-item-field-error" id={`${id}-${group.id}-error`}>
                {copy.groupError} {limit}
              </p>
            )}
          </fieldset>
        );
      })}
      <section className="guest-item-quantity">
        <div>
          <label htmlFor={`${id}-quantity`}>{copy.quantity}</label>
          <p id={`${id}-quantity-hint`}>{copy.quantityHint}</p>
        </div>
        <div className="guest-item-stepper">
          <button
            type="button"
            aria-label={copy.decrease}
            disabled={busy || blocked || (validQuantity && count <= 1)}
            onClick={() => {
              setQuantity(String(validQuantity ? Math.max(1, count - 1) : 1));
              setInvalid((current) => ({ ...current, quantity: false }));
            }}
          >
            −
          </button>
          <input
            id={`${id}-quantity`}
            type="number"
            inputMode="numeric"
            min="1"
            max="99"
            step="1"
            required
            value={quantity}
            disabled={busy || blocked}
            aria-invalid={!!invalid.quantity}
            aria-describedby={`${id}-quantity-hint${invalid.quantity ? ` ${id}-quantity-error` : ''}`}
            onChange={(event) => {
              setQuantity(event.currentTarget.value);
              setInvalid((current) => ({ ...current, quantity: false }));
            }}
          />
          <button
            type="button"
            aria-label={copy.increase}
            disabled={busy || blocked || (validQuantity && count >= 99)}
            onClick={() => {
              setQuantity(String(validQuantity ? Math.min(99, count + 1) : 1));
              setInvalid((current) => ({ ...current, quantity: false }));
            }}
          >
            +
          </button>
        </div>
        {invalid.quantity && (
          <p className="guest-item-field-error" id={`${id}-quantity-error`}>
            {copy.quantityError}
          </p>
        )}
      </section>
      <div className="guest-item-notes">
        <label htmlFor={`${id}-notes`}>
          {copy.notes} <span>{copy.optional}</span>
        </label>
        <p id={`${id}-notes-hint`}>{copy.notesHint}</p>
        <textarea
          id={`${id}-notes`}
          aria-label={copy.notes}
          rows={3}
          maxLength={500}
          value={notes}
          disabled={busy || blocked}
          aria-describedby={`${id}-notes-hint`}
          placeholder={copy.notesPlaceholder}
          onChange={(event) => setNotes(event.currentTarget.value)}
        />
        <span className="guest-item-note-count">
          {notes.length}/500 {copy.characters}
        </span>
      </div>
      {conflicts.length > 0 && (
        <fieldset
          className="allergen-confirmation"
          id={`${id}-acknowledgement`}
          tabIndex={-1}
          aria-invalid={!!invalid.acknowledgement}
          disabled={busy}
        >
          <legend>{copy.acknowledgement}</legend>
          <p>{copy.conflictHint}</p>
          {conflicts.map((tag) => (
            <label key={tag}>
              <input
                type="checkbox"
                checked={acknowledged.includes(tag)}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setAcknowledged((current) =>
                    checked
                      ? [...new Set([...current, tag])]
                      : current.filter((value) => value !== tag),
                  );
                }}
              />
              {copy.acknowledge} {menuTagLabel(tag, language)}
            </label>
          ))}
        </fieldset>
      )}
      {error && (
        <div className="guest-item-error" role="alert" tabIndex={-1} id={`${id}-error`}>
          <p>{error}</p>
          {expired && <a href="/">{copy.sessionExpired}</a>}
        </div>
      )}
      <p className="guest-action-hint">{copy.totalHint}</p>
      <GuestPageAction language={language} label={copy.add}>
        <footer className="guest-item-action">
          <div className="guest-item-subtotal" role="status" aria-live="polite" aria-atomic="true">
            <span>{copy.subtotal}</span>
            <strong>{subtotal.replace(/\u00a0/g, ' ')}</strong>
          </div>
          <button
            className="primary-button primary-button--wide"
            type="submit"
            form={`${id}-form`}
            disabled={busy || blocked || expired}
          >
            {busy ? copy.adding : blocked ? copy.unavailable : `${copy.add} · ${subtotal}`}
          </button>
        </footer>
      </GuestPageAction>
    </form>
  );
}
