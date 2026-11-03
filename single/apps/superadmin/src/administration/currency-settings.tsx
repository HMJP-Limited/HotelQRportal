import { useState } from 'react';
import { CurrencyCodeSchema } from '@hotelqr/contracts';

const currencyNames: Record<string, string> = {
  NGN: 'Nigerian naira',
  USD: 'US dollar',
  EUR: 'Euro',
  GBP: 'British pound',
  GHS: 'Ghanaian cedi',
  KES: 'Kenyan shilling',
  ZAR: 'South African rand',
};

export function CurrencySettings({
  baseCurrency,
  rates,
  pending,
  save,
}: {
  baseCurrency: string;
  rates: Record<string, string>;
  pending: boolean;
  save: (rates: Record<string, string>) => void;
}) {
  const [enabled, setEnabled] = useState<string[]>(Object.keys(rates));
  const [draftRates, setDraftRates] = useState(rates);
  return (
    <form
      className="compact-form currency-settings"
      aria-label="Currency settings"
      onSubmit={(event) => {
        event.preventDefault();
        save(
          Object.fromEntries(
            enabled
              .filter((currency) => currency !== baseCurrency)
              .map((currency) => [currency, draftRates[currency]?.trim() ?? '']),
          ),
        );
      }}
    >
      <div className="span-2">
        <h3>Currency settings</h3>
        <p className="form-guidance">
          Activate the currencies guests can view. Menu prices, checkout and receipts use{' '}
          {baseCurrency}; other activated currencies are converted using the rates below.
        </p>
      </div>
      <div className="span-2 currency-settings__choices">
        {CurrencyCodeSchema.options.map((currency) => {
          const base = currency === baseCurrency;
          const active = base || enabled.includes(currency);
          return (
            <label className="check-label" key={currency}>
              <input
                type="checkbox"
                checked={active}
                disabled={base || pending}
                onChange={(event) => {
                  setEnabled((previous) =>
                    event.target.checked
                      ? [...previous, currency]
                      : previous.filter((value) => value !== currency),
                  );
                }}
              />
              <span>
                {currency} · {currencyNames[currency]}
                {base ? ' (base · always active)' : ''}
              </span>
            </label>
          );
        })}
      </div>
      {enabled
        .filter((currency) => currency !== baseCurrency)
        .map((currency) => (
          <label key={currency}>
            1 {baseCurrency} in {currency}
            <input
              name={currency}
              type="number"
              min="0.00000001"
              step="0.00000001"
              required
              value={draftRates[currency] ?? ''}
              placeholder="Enter a positive rate"
              disabled={pending}
              onChange={(event) =>
                setDraftRates((previous) => ({ ...previous, [currency]: event.target.value }))
              }
            />
          </label>
        ))}
      <button disabled={pending}>Save currency settings</button>
    </form>
  );
}
