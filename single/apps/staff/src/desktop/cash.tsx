import { useState } from 'react';
import { Calculator, Delete } from 'lucide-react';
import { Modal } from './desk.js';

export function CashKeys({
  amount,
  currency,
  tender,
  busy,
}: {
  amount: string;
  currency: string;
  tender: (s: string) => void;
  busy: boolean;
}) {
  const [digits, setDigits] = useState<string | null>(null);
  const valid = /^\d+(\.\d{1,2})?$/.test(amount) && Number(amount) > 0;
  return (
    <div className="pos-cash-keys">
      <button
        className="ops-button"
        disabled={busy || !valid}
        type="button"
        onClick={() => tender(amount)}
      >
        Exact cash
      </button>
      <button className="ops-button" disabled={busy} type="button" onClick={() => setDigits('')}>
        <Calculator size={17} />
        Keypad
      </button>
      {digits !== null && (
        <Modal title="Cash received" close={() => setDigits(null)}>
          <div className="pos-numberpad">
            <output>
              {currency} {digits || '0.00'}
            </output>
            {[...'7894561230.', 'Delete'].map((key) => (
              <button
                type="button"
                aria-label={key}
                key={key}
                onClick={() => {
                  if (key === 'Delete') return setDigits(digits.slice(0, -1));
                  const next = digits === '' && key === '.' ? '0.' : digits + key;
                  if (/^\d{1,8}(\.\d{0,2})?$/.test(next)) setDigits(next);
                }}
              >
                {key === 'Delete' ? <Delete /> : key}
              </button>
            ))}
            <button type="button" onClick={() => setDigits('')}>
              Clear
            </button>
            <button
              type="button"
              className="pos-action"
              disabled={!Number(digits)}
              onClick={() => {
                tender(digits.replace(/\.$/, ''));
                setDigits(null);
              }}
            >
              Use amount
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

export function CashTabs({ tab, select }: { tab: string; select: (id: string) => void }) {
  return (
    <nav className="pos-cash-tabs" aria-label="Cashier tasks">
      {Object.entries({ cash: 'Cash till', manual: 'POS & transfer', print: 'Print receipt' }).map(
        ([id, label]) => (
          <button
            className="ops-button"
            aria-pressed={tab === id}
            key={id}
            onClick={() => select(id)}
          >
            {label}
          </button>
        ),
      )}
    </nav>
  );
}
