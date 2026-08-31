'use client';

import type { AllergenTag, MenuItemDetail, SelectedModifier } from '@hotelqr/contracts';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { GuestClientError, guestClient } from '../../../lib/guest-client';

export function AddToCartForm({ item }: { item: MenuItemDetail }) {
  const router = useRouter();
  const [quantity, setQuantity] = useState(1);
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [notes, setNotes] = useState('');
  const [conflicts, setConflicts] = useState<AllergenTag[]>([]);
  const [acknowledged, setAcknowledged] = useState<AllergenTag[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const selectedModifiers = useMemo<SelectedModifier[]>(
    () =>
      Object.entries(selected).flatMap(([groupId, optionIds]) =>
        optionIds.map((optionId) => ({ groupId, optionId, qty: 1 })),
      ),
    [selected],
  );
  const configuredUnitMinor = useMemo(
    () =>
      Number(item.priceMinor) +
      item.modifierGroups.reduce(
        (sum, group) =>
          sum +
          group.options
            .filter((option) => selected[group.id]?.includes(option.id))
            .reduce((optionSum, option) => optionSum + Number(option.priceDeltaMinor), 0),
        0,
      ),
    [item, selected],
  );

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
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    for (const group of item.modifierGroups) {
      const count = selected[group.id]?.length ?? 0;
      if (count < group.min || (group.max !== null && count > group.max)) {
        setError(`${group.name}: choose between ${group.min} and ${group.max ?? 'any'} options.`);
        return;
      }
    }
    if (conflicts.some((tag) => !acknowledged.includes(tag))) {
      setError('Acknowledge every allergen conflict before adding this item.');
      return;
    }
    setBusy(true);
    try {
      await guestClient('cart/items', {
        method: 'POST',
        body: JSON.stringify({
          outletMenuItemId: item.id,
          quantity,
          selectedModifiers,
          notes: notes.trim() || null,
          allergenAcknowledgements: acknowledged,
        }),
      });
      router.push('/cart');
      router.refresh();
    } catch (caught) {
      if (caught instanceof GuestClientError && caught.code === 'ALLERGEN_ACK_REQUIRED') {
        const values = (caught.details as { conflicts?: AllergenTag[] } | undefined)?.conflicts;
        setConflicts(values ?? []);
        setError(
          'This conflicts with your saved allergen exclusions. Review and acknowledge below.',
        );
      } else {
        setError(caught instanceof Error ? caught.message : 'Could not add item.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="commerce-form" onSubmit={submit}>
      {item.modifierGroups.map((group) => (
        <fieldset className="modifier-picker" key={group.id}>
          <legend>{group.name}</legend>
          <p>
            Choose {group.min}
            {group.max === null || group.max !== group.min ? `–${group.max ?? 'any'}` : ''}
          </p>
          {group.options.map((option) => {
            const checked = selected[group.id]?.includes(option.id) ?? false;
            return (
              <label key={option.id}>
                <input
                  type={group.type === 'single' ? 'radio' : 'checkbox'}
                  name={`modifier-${group.id}`}
                  checked={checked}
                  onChange={(event) =>
                    choose(group.id, option.id, group.type, event.currentTarget.checked)
                  }
                />
                <span>{option.name}</span>
                {option.priceDeltaMinor !== '0' ? (
                  <small>+{money(option.priceDeltaMinor, item.currency)}</small>
                ) : null}
              </label>
            );
          })}
        </fieldset>
      ))}

      <label className="field-label">
        Quantity
        <input
          type="number"
          min="1"
          max="99"
          value={quantity}
          onChange={(event) => setQuantity(Number(event.currentTarget.value))}
        />
      </label>
      <label className="field-label">
        Notes for the kitchen
        <textarea
          maxLength={500}
          value={notes}
          onChange={(event) => setNotes(event.currentTarget.value)}
        />
      </label>

      {conflicts.length > 0 ? (
        <fieldset className="allergen-confirmation">
          <legend>Allergen safety acknowledgement</legend>
          <p>
            This item conflicts with exclusions you saved. The kitchen cannot guarantee an
            allergen-free environment.
          </p>
          {conflicts.map((tag) => (
            <label key={tag}>
              <input
                type="checkbox"
                checked={acknowledged.includes(tag)}
                onChange={(event) =>
                  setAcknowledged((current) =>
                    event.currentTarget.checked
                      ? [...new Set([...current, tag])]
                      : current.filter((value) => value !== tag),
                  )
                }
              />
              I acknowledge the {humanise(tag)} conflict
            </label>
          ))}
        </fieldset>
      ) : null}

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <button
        className="primary-button primary-button--wide"
        type="submit"
        disabled={busy || !item.available}
      >
        {busy
          ? 'Adding…'
          : `Add to cart · ${money(String(configuredUnitMinor * quantity), item.currency)}`}
      </button>
    </form>
  );
}

function money(value: string, currency: string) {
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(
    Number(value) / 100,
  );
}

function humanise(value: string) {
  return value.replaceAll('_', ' ');
}
