'use client';
import { GuestPageAction } from '../components/guest-action-layout';
import {
  AllergenTagSchema,
  CartResponseSchema,
  CartValidationResponseSchema,
  type AllergenTag,
  type CartItem,
  type CartResponse,
  type CartValidationResponse,
  type GuestPropertyContext,
  type UpdateCartItemInput,
} from '@hotelqr/contracts';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { GuestClientError, guestClient } from '../lib/guest-client';
import { displayMoney } from '../lib/display-money';
import { MenuIcon } from '../menu/menu-icon';
import { menuTagLabel } from '../lib/guest-copy';
import { GuestImage } from '../components/guest-image';
import { CartTotals } from './cart-totals';
import { journeyError } from '../lib/journey-copy';
import { cartCopy } from './cart-copy';
import { CartEditor } from './cart-editor';
import { CartDialog } from './cart-dialog';
export function CartActions({
  editLine,
  cart: initialCart,
  context,
}: {
  editLine?: string;
  cart: CartResponse;
  context: GuestPropertyContext;
}) {
  const router = useRouter(),
    copy = cartCopy(context.locale),
    inFlight = useRef(false);
  const [cart, setCart] = useState(initialCart),
    [busy, setBusy] = useState(false),
    [checking, setChecking] = useState(false),
    [stale, setStale] = useState(false),
    [expired, setExpired] = useState(false),
    [error, setError] = useState(''),
    [status, setStatus] = useState(''),
    [validation, setValidation] = useState<CartValidationResponse | null>(null),
    [editor, setEditor] = useState<{ item: CartItem; conflicts: AllergenTag[] } | null>(null),
    [removing, setRemoving] = useState<CartItem | null>(null),
    [removalError, setRemovalError] = useState('');
  useEffect(() => {
    if (!inFlight.current) {
      setCart(initialCart);
      setValidation(null);
    }
  }, [initialCart]);
  useEffect(() => {
    if (!editLine) return;
    const item = initialCart.items.find((line) => line.id === editLine);
    if (item) setEditor({ item, conflicts: [] });
    const url = new URL(window.location.href);
    url.searchParams.delete('edit');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }, [editLine]);
  function failure(caught: unknown) {
    if (caught instanceof GuestClientError && caught.status === 401) {
      setExpired(true);
      return copy.expired;
    }
    if (!(caught instanceof GuestClientError) || caught.status >= 500) setStale(true);
    return caught instanceof GuestClientError
      ? journeyError(context.locale, caught)
      : copy.updateError;
  }
  async function mutate(itemId: string, body?: UpdateCartItemInput) {
    if (inFlight.current) throw Error(copy.updating);
    inFlight.current = true;
    setBusy(true);
    setError('');
    setStatus('');
    setValidation(null);
    try {
      const updated = CartResponseSchema.parse(
        await guestClient(`cart/items/${itemId}`, {
          method: body ? 'PATCH' : 'DELETE',
          signal: AbortSignal.timeout(15000),
          ...(body ? { body: JSON.stringify(body) } : {}),
        }),
      );
      setCart(updated);
      setStale(false);
      setStatus(copy.updated);
    } catch (caught) {
      failure(caught);
      throw caught;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function update(item: CartItem, body: UpdateCartItemInput) {
    try {
      await mutate(item.id, body);
    } catch (caught) {
      setError(failure(caught));
      if (caught instanceof GuestClientError && caught.code === 'ALLERGEN_ACK_REQUIRED') {
        const values = AllergenTagSchema.array().safeParse(
          (caught.details as { conflicts?: unknown } | undefined)?.conflicts,
        );
        setEditor({ item, conflicts: values.success ? values.data : [] });
      }
    }
  }
  async function reload() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const updated = CartResponseSchema.parse(
        await guestClient('cart', { signal: AbortSignal.timeout(15000) }),
      );
      setCart(updated);
      setStale(false);
      setValidation(null);
      setStatus(copy.loaded);
    } catch (caught) {
      setError(failure(caught));
      setStale(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function checkout() {
    if (inFlight.current || stale || expired || editor || removing || !cart.items.length) return;
    inFlight.current = true;
    setChecking(true);
    setError('');
    setValidation(null);
    setStatus('');
    let navigating = false;
    try {
      const result = CartValidationResponseSchema.parse(
        await guestClient('cart/validate', { method: 'POST', signal: AbortSignal.timeout(15000) }),
      );
      if (
        result.valid &&
        !result.errors.length &&
        !result.requiredAllergenAcknowledgements.length
      ) {
        navigating = true;
        router.push('/checkout');
        return;
      }
      setValidation(result);
    } catch (caught) {
      setError(failure(caught));
    } finally {
      if (!navigating) {
        inFlight.current = false;
        setChecking(false);
      }
    }
  }
  useEffect(() => {
    if (validation) {
      const node = document.getElementById('cart-validation');
      node?.focus();
      node?.scrollIntoView({ block: 'center' });
    }
  }, [validation]);
  const locked = busy || checking || expired;
  const count = cart.items.reduce((sum, item) => sum + item.quantity, 0);
  function openEditor(item: CartItem) {
    setEditor({
      item,
      conflicts:
        validation?.requiredAllergenAcknowledgements.find((value) => value.itemId === item.id)
          ?.allergens ?? [],
    });
  }
  const validationIssues = validation
    ? [
        ...validation.errors,
        ...validation.requiredAllergenAcknowledgements
          .filter(
            (value) =>
              !validation.errors.some(
                (error) => error.itemId === value.itemId && error.code === 'ALLERGEN_ACK_REQUIRED',
              ),
          )
          .map((value) => ({
            code: 'ALLERGEN_ACK_REQUIRED',
            message: copy.needsAcknowledgement,
            itemId: value.itemId,
          })),
      ]
    : [];
  const message = (value: string) =>
    value.replace(/(\d+) minor units/g, (_, amount: string) => displayMoney(amount, context));
  return (
    <>
      <div className="guest-cart-feedback" aria-live="polite" role="status">
        {busy ? copy.updating : status}
      </div>
      {error && (
        <div className="guest-cart-error" role="alert">
          <p>{error}</p>
          {expired ? (
            <a href="/">{copy.scan}</a>
          ) : (
            <button type="button" disabled={locked} onClick={() => void reload()}>
              {copy.reload}
            </button>
          )}
        </div>
      )}
      {stale && !expired && <p className="guest-cart-warning">{copy.stale}</p>}
      {validation && (
        <section
          className="guest-cart-validation"
          id="cart-validation"
          tabIndex={-1}
          role="alert"
          aria-labelledby="cart-validation-heading"
        >
          <h2 id="cart-validation-heading">{copy.review}</h2>
          <p>{copy.reviewHint}</p>
          <ul>
            {validationIssues.map((value, index) => {
              const item = cart.items.find((item) => item.id === value.itemId);
              return (
                <li key={`${value.code}-${index}`}>
                  <div>
                    {item && <strong>{item.name}</strong>}
                    <p>{message(value.message)}</p>
                  </div>
                  {item && (
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() =>
                        value.code === 'PRICE_CHANGED'
                          ? void update(item, { quantity: item.quantity })
                          : openEditor(item)
                      }
                    >
                      {value.code === 'PRICE_CHANGED' ? copy.refreshPrice : copy.reviewItem}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {!validationIssues.length && <p>{copy.needsAcknowledgement}</p>}
        </section>
      )}
      {!cart.items.length ? (
        <section className="guest-cart-empty">
          <span aria-hidden="true">＋</span>
          <h2>{copy.emptyTitle}</h2>
          <p>{copy.emptyHint}</p>
          <Link className="primary-link" href={`/menu?lang=${context.locale}`}>
            {copy.browse}
          </Link>
        </section>
      ) : (
        <div className="guest-cart-layout">
          <section className="guest-cart-items" aria-labelledby="cart-items-heading">
            <div className="guest-cart-section-heading">
              <h2 id="cart-items-heading">{copy.eyebrow}</h2>
              <span>
                {count} {copy.items}
              </span>
            </div>
            <div className="cart-lines">
              {cart.items.map((item) => {
                const details = item.selectedModifiers.map((selection) => {
                  const group = item.modifierGroups?.find(
                      (group) => group.id === selection.groupId,
                    ),
                    option = group?.options.find((option) => option.id === selection.optionId);
                  return option
                    ? {
                        ...selection,
                        groupName: group?.name ?? '',
                        name: option.name,
                        allergens: option.allergenTags,
                      }
                    : null;
                });
                const allergens = [
                  ...new Set([
                    ...(item.allergenTags ?? []),
                    ...details.flatMap((value) => value?.allergens ?? []),
                  ]),
                ];
                const acknowledged = item.allergenConflictWarnings.every((tag) =>
                  item.allergenAcknowledgements.includes(tag),
                );
                return (
                  <article
                    className="cart-line guest-cart-line"
                    id={'cart-line-' + item.id}
                    key={item.id}
                  >
                    <GuestImage
                      src={item.imageUrl}
                      alt={item.name}
                      className="commerce-item-photo"
                    />
                    <div className="cart-line__body">
                      <div className="cart-line__heading">
                        <h3>{item.name}</h3>
                        <strong>{displayMoney(item.linePriceMinor, context)}</strong>
                      </div>
                      <p className="guest-cart-unit-price">
                        {displayMoney(item.unitPriceMinor, context)} {copy.each}
                      </p>
                      {item.selectedModifiers.length > 0 && (
                        <div className="guest-cart-modifiers">
                          <h4>{copy.options}</h4>
                          <ul>
                            {details.map((value, index) =>
                              value ? (
                                <li key={`${value.groupId}-${value.optionId}`}>
                                  <span>{value.groupName}: </span>
                                  {value.name}
                                  {value.qty > 1 ? ` ×${value.qty}` : ''}
                                </li>
                              ) : (
                                <li key={index}>
                                  {copy.savedOptions} · {index + 1}
                                </li>
                              ),
                            )}
                          </ul>
                          {details.some((value) => !value) && (
                            <p className="guest-cart-muted">{copy.unresolved}</p>
                          )}
                        </div>
                      )}
                      {item.notes && (
                        <div className="guest-cart-line-notes">
                          <h4>{copy.notes}</h4>
                          <p>{item.notes}</p>
                        </div>
                      )}
                      {context.allergensEnabled !== false &&
                        (allergens.length > 0 || item.allergenDisclosure) && (
                          <div className="guest-cart-allergens">
                            <h4>{copy.allergens}</h4>
                            {allergens.length > 0 && (
                              <ul>
                                {allergens.map((tag) => (
                                  <li key={tag}>{menuTagLabel(tag, context.locale)}</li>
                                ))}
                              </ul>
                            )}
                            {item.allergenDisclosure && <p>{item.allergenDisclosure}</p>}
                          </div>
                        )}
                      {context.allergensEnabled !== false &&
                        item.allergenConflictWarnings.length > 0 && (
                          <div className="guest-cart-warning">
                            <strong>
                              {copy.conflict}:{' '}
                              {item.allergenConflictWarnings
                                .map((tag) => menuTagLabel(tag, context.locale))
                                .join(' · ')}
                            </strong>
                            <p>{acknowledged ? copy.acknowledged : copy.needsAcknowledgement}</p>
                          </div>
                        )}
                      <div className="cart-line__controls">
                        <div
                          className="quantity-stepper"
                          role="group"
                          aria-label={`${copy.quantity}: ${item.name}`}
                        >
                          <button
                            type="button"
                            aria-label={`${copy.decrease} ${item.name}`}
                            disabled={locked || item.quantity <= 1}
                            onClick={() => void update(item, { quantity: item.quantity - 1 })}
                          >
                            −
                          </button>
                          <output aria-label={`${copy.quantity}: ${item.name}`}>
                            {item.quantity}
                          </output>
                          <button
                            type="button"
                            aria-label={`${copy.increase} ${item.name}`}
                            disabled={locked || item.quantity >= 99}
                            onClick={() => void update(item, { quantity: item.quantity + 1 })}
                          >
                            +
                          </button>
                        </div>
                        <div className="guest-cart-line-buttons">
                          <button
                            type="button"
                            className="guest-cart-text-button"
                            aria-label={`${copy.edit}: ${item.name}`}
                            disabled={locked}
                            onClick={() => openEditor(item)}
                          >
                            {copy.edit}
                          </button>
                          <button
                            type="button"
                            className="guest-cart-text-button"
                            aria-label={`${copy.remove}: ${item.name}`}
                            disabled={locked}
                            onClick={() => {
                              setRemovalError('');
                              setRemoving(item);
                            }}
                          >
                            {copy.remove}
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
            <Link className="guest-cart-add-more" href={`/menu?lang=${context.locale}`}>
              ＋ {copy.continueBrowsing}
            </Link>
          </section>
          <aside className="guest-cart-summary" aria-labelledby="cart-summary-heading">
            <h2 id="cart-summary-heading">{copy.summary}</h2>
            <CartTotals cart={cart} context={context} />
            {context.allergensEnabled !== false && (
              <p className="guest-cart-allergen-hint">{copy.allergenHint}</p>
            )}
            <button
              type="button"
              className="guest-cart-secondary"
              disabled={locked}
              onClick={() => void reload()}
            >
              {copy.reload}
            </button>
            <div className="guest-cart-next-step">
              <p className="guest-action-hint">{copy.checkoutHint}</p>
              <GuestPageAction language={context.locale} label={copy.checkout}>
                <div className="guest-cart-checkout">
                  <div>
                    <span className="guest-cart-total-label">
                      <MenuIcon name="basket" /> {copy.total}
                    </span>
                    <strong>
                      {displayMoney(cart.totals.total, context).replace(/\u00a0/g, ' ')}
                    </strong>
                  </div>
                  <button
                    className="primary-button"
                    type="button"
                    disabled={locked || stale || !!editor || !!removing}
                    onClick={() => void checkout()}
                  >
                    <span>{checking ? copy.checking : copy.checkout}</span>
                    <span className="guest-cart-checkout-icon" aria-hidden="true">
                      {checking ? (
                        <i className="guest-cart-checkout-spinner" />
                      ) : (
                        <MenuIcon name="arrow" />
                      )}
                    </span>
                  </button>
                </div>
              </GuestPageAction>
            </div>
          </aside>
        </div>
      )}
      {editor && (
        <CartEditor
          key={editor.item.id}
          item={editor.item}
          context={context}
          busy={busy}
          initialConflicts={editor.conflicts}
          onClose={() => {
            if (!busy) setEditor(null);
          }}
          onSave={async (body) => {
            await mutate(editor.item.id, body);
            setEditor(null);
          }}
        />
      )}
      {removing && (
        <CartDialog
          title={copy.removalTitle}
          closeLabel={copy.close}
          busy={busy}
          onClose={() => {
            if (!busy) setRemoving(null);
          }}
        >
          <div className="guest-cart-removal">
            <strong>{removing.name}</strong>
            <p>{copy.removalHint}</p>
            {removalError && (
              <p className="guest-cart-error" role="alert">
                {removalError}
              </p>
            )}
            <footer>
              <button
                type="button"
                className="guest-cart-secondary"
                disabled={busy}
                onClick={() => setRemoving(null)}
              >
                {copy.cancel}
              </button>
              <button
                type="button"
                className="primary-button"
                disabled={busy}
                onClick={async () => {
                  try {
                    await mutate(removing.id);
                    setRemoving(null);
                  } catch (caught) {
                    setRemovalError(failure(caught));
                  }
                }}
              >
                {copy.confirmRemove}
              </button>
            </footer>
          </div>
        </CartDialog>
      )}
    </>
  );
}
