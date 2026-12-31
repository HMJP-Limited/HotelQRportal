import { ReasonField } from '@hotelqr/report-ui';
import {
  eligibleCharge,
  resolveCharge,
  type PricingPolicy,
  type ChargeLine,
} from '@hotelqr/contracts';
import type { Context, Line } from './page.js';
import { useState } from 'react';

export function menuLines(menu: Context | undefined, lines: Line[]): ChargeLine[] {
  return lines.map((l) => {
    const item = menu?.items.find((i) => i.id === l.outletMenuItemId);
    return { menuSection: item?.menuSection, categoryId: item?.category?.id };
  });
}
export function useCharge(
  base: PricingPolicy | undefined,
  lines: ChargeLine[],
  currency: string,
  manager: boolean,
  locked: boolean,
) {
  const [count, setCount] = useState('1');
  const [reason, waive] = useState<string | null>(null);
  const rate = base?.unitRate;
  const applies = rate && eligibleCharge(rate, lines);
  const units = applies ? Number(count) : undefined;
  const invalid = applies && (!units || units > 99 || units < 1 || !Number.isInteger(units));
  const waiver = manager && reason !== null;
  const pricing = base && resolveCharge(base, lines, invalid ? 1 : units, waiver);
  const title = rate?.type === 'tray' ? 'Trays' : 'People';
  const description = applies
    ? title + ' · ' + count + ' × ' + currency + ' ' + (rate.value / 100).toFixed(2)
    : '';
  const form =
    lines.length > 0 && (applies || manager) ? (
      <div
        style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', fontSize: 12 }}
      >
        {applies && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 5, flex: 1 }}>
            <strong>{title}</strong>
            <input
              aria-label={title}
              type="number"
              inputMode="numeric"
              min={1}
              max={99}
              step={1}
              disabled={locked}
              style={{ width: 64, minWidth: 56, padding: 5 }}
              value={count}
              onChange={(e) => setCount(e.target.value)}
            />
            <span>
              × {currency} {(rate.value / 100).toFixed(2)}
            </span>
          </label>
        )}
        {manager && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <input
              type="checkbox"
              style={{ width: 18, height: 18, minHeight: 18 }}
              disabled={locked}
              checked={waiver}
              onChange={(e) => waive(e.target.checked ? '' : null)}
            />
            Exempt
          </label>
        )}
        {waiver && (
          <ReasonField
            category="waiver"
            style={{ width: '100%' }}
            disabled={locked}
            aria-label="Exemption reason"
            placeholder="Exemption reason (5+ characters)"
            value={reason ?? ''}
            maxLength={200}
            onValueChange={(reasonText) => waive(reasonText)}
          />
        )}
        {invalid && <small role="alert">Enter a whole number from 1 to 99.</small>}
      </div>
    ) : null;
  return {
    form,
    pricing,
    description: waiver ? 'Service charge waived' : description,
    valid: !invalid && (!waiver || reason.trim().length >= 5),
    setCount,
    waive,
    input: {
      ...(applies ? { serviceUnits: units } : {}),
      ...(waiver ? { waiverReason: reason.trim() } : {}),
    },
  };
}
