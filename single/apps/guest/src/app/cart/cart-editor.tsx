'use client';
import {
  AllergenTagSchema,
  type AllergenTag,
  type CartItem,
  type GuestPropertyContext,
  type SelectedModifier,
  type UpdateCartItemInput,
} from '@hotelqr/contracts';
import { useEffect, useId, useState } from 'react';
import { GuestClientError } from '../lib/guest-client';
import { displayMoney } from '../lib/display-money';
import { menuTagLabel } from '../lib/guest-copy';
import { cartCopy } from './cart-copy';
import { CartDialog } from './cart-dialog';
export function CartEditor({
  item,
  context,
  busy,
  initialConflicts = [],
  onClose,
  onSave,
}: {
  item: CartItem;
  context: GuestPropertyContext;
  busy: boolean;
  initialConflicts?: AllergenTag[];
  onClose: () => void;
  onSave: (body: UpdateCartItemInput) => Promise<void>;
}) {
  const copy = cartCopy(context.locale),
    id = useId();
  const [quantity, setQuantity] = useState(String(item.quantity)),
    [notes, setNotes] = useState(item.notes ?? ''),
    [selected, setSelected] = useState<SelectedModifier[]>(item.selectedModifiers),
    [conflicts, setConflicts] = useState(initialConflicts),
    [acks, setAcks] = useState(item.allergenAcknowledgements),
    [expired, setExpired] = useState(false),
    [error, setError] = useState(''),
    [invalid, setInvalid] = useState<Record<string, boolean>>({}),
    [focus, setFocus] = useState<{ key: string } | null>(null);
  const groups = item.modifierGroups;
  const unknown = groups
    ? selected.filter(
        (value) =>
          !groups.some(
            (group) =>
              group.id === value.groupId &&
              group.options.some((option) => option.id === value.optionId),
          ),
      )
    : [];
  useEffect(() => {
    if (!focus || busy) return;
    const node = document.getElementById(`${id}-${focus.key}`);
    node?.focus();
    node?.scrollIntoView({ block: 'center' });
  }, [focus, id, busy]);
  function choose(groupId: string, optionId: string, type: string, checked: boolean) {
    setSelected((current) =>
      type === 'single'
        ? [...current.filter((value) => value.groupId !== groupId), { groupId, optionId, qty: 1 }]
        : checked
          ? [...current, { groupId, optionId, qty: 1 }]
          : current.filter((value) => value.groupId !== groupId || value.optionId !== optionId),
    );
    setInvalid((current) => ({ ...current, [groupId]: false }));
    setConflicts([]);
    setAcks([]);
    setError('');
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || expired) return;
    setError('');
    const errors: Record<string, boolean> = {};
    for (const group of groups ?? []) {
      const count = selected
        .filter((value) => value.groupId === group.id)
        .reduce((sum, value) => sum + value.qty, 0);
      if (count < group.min || (group.max !== null && count > group.max)) errors[group.id] = true;
    }
    if (
      !quantity.trim() ||
      !Number.isInteger(Number(quantity)) ||
      Number(quantity) < 1 ||
      Number(quantity) > 99
    )
      errors.quantity = true;
    if (unknown.length) errors.unknown = true;
    if (conflicts.some((tag) => !acks.includes(tag))) errors.ack = true;
    setInvalid(errors);
    if (Object.keys(errors).length) {
      setError(errors.ack ? copy.ackError : copy.invalidChoices);
      setFocus({ key: Object.keys(errors)[0] });
      return;
    }
    try {
      await onSave({
        quantity: Number(quantity),
        notes: notes.trim() || null,
        ...(groups ? { selectedModifiers: selected } : {}),
        allergenAcknowledgements: acks,
      });
    } catch (caught) {
      if (caught instanceof GuestClientError && caught.code === 'ALLERGEN_ACK_REQUIRED') {
        const tags = AllergenTagSchema.array().safeParse(
          (caught.details as { conflicts?: unknown } | undefined)?.conflicts,
        );
        const values = tags.success ? [...new Set(tags.data)] : [];
        setConflicts(values);
        setAcks((current) => current.filter((tag) => !values.includes(tag)));
        setError(copy.ackError);
        setFocus({ key: values.length ? 'ack' : 'error' });
      } else {
        const ended = caught instanceof GuestClientError && caught.status === 401;
        setExpired(ended);
        setError(
          ended
            ? copy.expired
            : caught instanceof GuestClientError
              ? caught.message
              : copy.updateError,
        );
        setFocus({ key: 'error' });
      }
    }
  }
  return (
    <CartDialog
      title={`${copy.edit}: ${item.name}`}
      closeLabel={copy.close}
      busy={busy}
      onClose={onClose}
    >
      <form className="guest-cart-edit-form" onSubmit={submit} noValidate aria-busy={busy}>
        <p>{copy.editorHint}</p>
        {unknown.length > 0 && (
          <section id={`${id}-unknown`} tabIndex={-1} className="guest-cart-warning">
            <p>{copy.unresolved}</p>
            {unknown.map((value, index) => (
              <button
                type="button"
                key={`${value.groupId}-${value.optionId}`}
                disabled={busy}
                onClick={() => setSelected((current) => current.filter((entry) => entry !== value))}
              >
                {copy.remove} · {copy.savedOptions} {index + 1}
              </button>
            ))}
          </section>
        )}
        {groups?.map((group) => {
          const size = selected
            .filter((value) => value.groupId === group.id)
            .reduce((sum, value) => sum + value.qty, 0);
          const rule =
            group.max === null
              ? `${copy.choose} ${group.min} ${copy.orMore}`
              : group.min === group.max
                ? `${copy.choose} ${group.min}`
                : group.min === 0
                  ? `${copy.choose} ${copy.upTo} ${group.max}`
                  : `${copy.choose} ${group.min}–${group.max}`;
          return (
            <fieldset
              key={group.id}
              id={`${id}-${group.id}`}
              tabIndex={-1}
              disabled={busy}
              aria-invalid={!!invalid[group.id]}
              aria-describedby={`${id}-${group.id}-hint`}
            >
              <legend>
                {group.name} <span>{group.min > 0 ? copy.required : copy.optional}</span>
              </legend>
              <p id={`${id}-${group.id}-hint`}>{rule}</p>
              {group.options.map((option) => {
                const selection = selected.find(
                  (value) => value.groupId === group.id && value.optionId === option.id,
                );
                return (
                  <label className="guest-cart-option" key={option.id} data-selected={!!selection}>
                    <input
                      type={group.type === 'single' ? 'radio' : 'checkbox'}
                      name={`modifier-${group.id}`}
                      checked={!!selection}
                      disabled={
                        group.type === 'multiple' &&
                        !selection &&
                        group.max !== null &&
                        size >= group.max
                      }
                      onChange={(event) =>
                        choose(group.id, option.id, group.type, event.currentTarget.checked)
                      }
                    />
                    <span>
                      <strong>
                        {option.name}
                        {selection && selection.qty > 1 ? ` ×${selection.qty}` : ''}
                      </strong>
                      {context.allergensEnabled !== false && option.allergenTags.length > 0 && (
                        <small>
                          {copy.contains}:{' '}
                          {option.allergenTags
                            .map((tag) => menuTagLabel(tag, context.locale))
                            .join(' · ')}
                        </small>
                      )}
                    </span>
                    <small>
                      {option.priceDeltaMinor === '0'
                        ? copy.included
                        : `+${displayMoney(option.priceDeltaMinor, context)}`}
                    </small>
                  </label>
                );
              })}
              {group.type === 'single' && group.min === 0 && size > 0 && (
                <button
                  type="button"
                  className="guest-cart-text-button"
                  onClick={() => {
                    setSelected((current) => current.filter((value) => value.groupId !== group.id));
                    setConflicts([]);
                    setAcks([]);
                  }}
                >
                  {copy.clearSelection}
                </button>
              )}
              {invalid[group.id] && (
                <p className="guest-cart-field-error">
                  {copy.invalidChoices} {rule}
                </p>
              )}
            </fieldset>
          );
        })}
        <label className="guest-cart-edit-label" htmlFor={`${id}-quantity`}>
          {copy.quantity}
        </label>
        <input
          id={`${id}-quantity`}
          type="number"
          min="1"
          max="99"
          step="1"
          inputMode="numeric"
          required
          value={quantity}
          disabled={busy}
          aria-invalid={!!invalid.quantity}
          onChange={(event) => setQuantity(event.currentTarget.value)}
        />
        {invalid.quantity && <p className="guest-cart-field-error">{copy.invalidQuantity}</p>}
        <label className="guest-cart-edit-label" htmlFor={`${id}-notes`}>
          {copy.notes}
        </label>
        <p>{copy.notesHint}</p>
        <textarea
          id={`${id}-notes`}
          rows={3}
          value={notes}
          maxLength={500}
          disabled={busy}
          onChange={(event) => setNotes(event.currentTarget.value)}
        />
        <small className="guest-cart-note-count">
          {notes.length}/500 {copy.characters}
        </small>
        {conflicts.length > 0 && (
          <fieldset
            className="guest-cart-ack"
            id={`${id}-ack`}
            tabIndex={-1}
            disabled={busy}
            aria-invalid={!!invalid.ack}
          >
            <legend>{copy.ackTitle}</legend>
            <p>{copy.ackHint}</p>
            {conflicts.map((tag) => (
              <label key={tag}>
                <input
                  type="checkbox"
                  checked={acks.includes(tag)}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    setAcks((current) =>
                      checked
                        ? [...new Set([...current, tag])]
                        : current.filter((value) => value !== tag),
                    );
                  }}
                />
                {copy.ack} {menuTagLabel(tag, context.locale)}
              </label>
            ))}
          </fieldset>
        )}
        {error && (
          <p className="guest-cart-error" role="alert" id={`${id}-error`} tabIndex={-1}>
            {error}
          </p>
        )}
        {expired && <a href="/">{copy.scan}</a>}
        <footer>
          <button type="button" className="guest-cart-secondary" disabled={busy} onClick={onClose}>
            {copy.cancel}
          </button>
          <button type="submit" className="primary-button" disabled={busy || expired}>
            {busy ? copy.saving : copy.save}
          </button>
        </footer>
      </form>
    </CartDialog>
  );
}
