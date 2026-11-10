import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowRightLeft,
  Building2,
  Check,
  CircleHelp,
  Clock3,
  Globe2,
  LockKeyhole,
  RotateCcw,
  Save,
  Wallet,
} from 'lucide-react';
import { CurrencyCodeSchema, CurrencyDisplayInputSchema } from '@hotelqr/contracts';
import { ownerApi } from '../api.js';
import { useWorkspace } from './context.js';
import { AdminDialog } from './dialog.js';
import type { Property } from './types.js';
import './currency-settings.css';

const currencyNames: Record<string, string> = {
  NGN: 'Nigerian naira',
  USD: 'US dollar',
  EUR: 'Euro',
  GBP: 'British pound',
  GHS: 'Ghanaian cedi',
  KES: 'Kenyan shilling',
  ZAR: 'South African rand',
};
type Snapshot = { rates: Record<string, string>; updatedAt: string | null; baseCurrency: string };
const snapshot = (property: Property): Snapshot => ({
  rates: { ...property.currencyDisplay?.rates },
  updatedAt: property.currencyDisplay?.updatedAt ?? null,
  baseCurrency: property.baseCurrency,
});
const sameRates = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(a).every(([code, rate]) => b[code] === rate);
const sameSnapshot = (a: Snapshot, b: Snapshot) =>
  a.updatedAt === b.updatedAt && a.baseCurrency === b.baseCurrency && sameRates(a.rates, b.rates);
const rateValid = (rate: string) =>
  CurrencyDisplayInputSchema.safeParse({ rates: { USD: rate.trim() } }).success &&
  Number.isFinite(Number(rate));
function timestamp(value: string | null, timeZone: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'No manual rates saved';
  return new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(value));
}
function money(amount: number, currency: string) {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
  }).format(amount);
}

export function CurrencySettings() {
  const { currentProperty, propertyId, mutate, setDirty } = useWorkspace();
  const client = useQueryClient();
  const [editor, setEditor] = useState(() => {
    const base = snapshot(currentProperty);
    return { base, draft: base.rates, remembered: base.rates };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [help, setHelp] = useState(false);
  const [example, setExample] = useState('10000');
  const submittingRef = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const { base, draft } = editor;
  const dirty = !sameRates(base.rates, draft);
  const conflict = dirty && !sameSnapshot(base, snapshot(currentProperty));
  const busy = submitting || mutate.isPending;
  const alternatives = CurrencyCodeSchema.options.filter((code) => code !== base.baseCurrency);
  const active = alternatives.filter((code) => code in draft);
  useEffect(() => setDirty(dirty), [dirty, setDirty]);
  useEffect(() => {
    const next = snapshot(currentProperty);
    setEditor((previous) =>
      sameRates(previous.base.rates, previous.draft) && !sameSnapshot(previous.base, next)
        ? { base: next, draft: next.rates, remembered: next.rates }
        : previous,
    );
  }, [currentProperty]);
  useEffect(() => {
    const blockNavigation = (event: Event) => {
      if (submittingRef.current) event.preventDefault();
    };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (submittingRef.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('hotelqr:before-admin-navigation', blockNavigation);
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      window.removeEventListener('hotelqr:before-admin-navigation', blockNavigation);
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, []);
  function reveal(element: HTMLElement) {
    const viewport = window.visualViewport;
    const top =
      Math.max(
        viewport?.offsetTop ?? 0,
        document.querySelector('.owner-header')?.getBoundingClientRect().bottom ?? 0,
      ) + 16;
    let bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight) - 16;
    const footer = footerRef.current;
    if (footer && getComputedStyle(footer).position === 'sticky')
      bottom = Math.min(bottom, footer.getBoundingClientRect().top - 16);
    const rect = element.getBoundingClientRect();
    if (rect.top < top || rect.bottom > bottom)
      window.scrollBy({ top: rect.top - top - Math.max(0, (bottom - top - rect.height) / 2) });
  }
  useEffect(() => {
    const viewport = window.visualViewport;
    const adjust = () => {
      const element = document.activeElement;
      if (
        element instanceof HTMLElement &&
        formRef.current?.contains(element) &&
        !footerRef.current?.contains(element)
      )
        reveal(element);
    };
    viewport?.addEventListener('resize', adjust);
    return () => viewport?.removeEventListener('resize', adjust);
  }, []);
  function edit(code: string, value: string | null) {
    setEditor((previous) => {
      const next = { ...previous.draft };
      if (value === null) delete next[code];
      else next[code] = value;
      return {
        ...previous,
        draft: next,
        remembered:
          value === null ? previous.remembered : { ...previous.remembered, [code]: value },
      };
    });
    setErrors((previous) => ({ ...previous, [code]: '' }));
    setError('');
    setSaved(false);
    if (mutate.error) mutate.reset();
  }
  function loadSaved() {
    const next = snapshot(currentProperty);
    setEditor({ base: next, draft: next.rates, remembered: next.rates });
    setErrors({});
    setError('');
    setSaved(false);
    mutate.reset();
  }
  async function save() {
    if (submittingRef.current || mutate.isPending || !dirty || conflict) return;
    const rates = Object.fromEntries(active.map((code) => [code, draft[code].trim()]));
    const issues: Record<string, string> = {};
    for (const [code, value] of Object.entries(rates))
      if (!rateValid(value))
        issues[code] = 'Enter a positive decimal with up to 8 decimal places, such as 0.00065.';
    if (Object.keys(issues).length) {
      setErrors(issues);
      requestAnimationFrame(() => errorRef.current?.focus());
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setError('');
    try {
      // Check the current saved rates before replacing the complete display-currency set.
      const fresh = await ownerApi<Property>(`/api/v1/admin/properties/${propertyId}`);
      client.setQueryData(['admin-property', propertyId], fresh);
      if (!sameSnapshot(base, snapshot(fresh))) {
        setError(
          'Saved rates changed while you were editing. Load the latest saved rates before saving.',
        );
        return;
      }
      const result = await mutate.mutateAsync({
        path: `/api/v1/admin/properties/${propertyId}/currency-display`,
        method: 'PUT',
        body: { rates },
      });
      const accepted =
        result && typeof result === 'object' && 'currencyDisplay' in result
          ? snapshot(result as Property)
          : { ...base, rates };
      setEditor({ base: accepted, draft: accepted.rates, remembered: accepted.rates });
      setErrors({});
      setSaved(true);
    } catch (caught) {
      setError(
        `${caught instanceof Error ? caught.message : 'Unable to save currencies.'} Your changes are still in the form. Try again.`,
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }
  const amountValid = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(example);
  const exampleAmount = amountValid ? Number(example) : null;
  const changed = alternatives.filter((code) => base.rates[code] !== draft[code]);
  return (
    <div className="currency-settings">
      <div className="currency-scope">
        <Building2 aria-hidden="true" />
        <span>
          Managing currencies for <strong>{currentProperty.name}</strong>
        </span>
        <button type="button" className="currency-text-button" onClick={() => setHelp(true)}>
          <CircleHelp aria-hidden="true" /> How currencies work
        </button>
      </div>
      <div className="currency-summary" aria-label="Saved currency overview">
        <section className="currency-settlement">
          <div className="currency-summary-icon">
            <Wallet aria-hidden="true" />
          </div>
          <div>
            <span className="currency-eyebrow">SETTLEMENT CURRENCY</span>
            <h2>
              {base.baseCurrency} <span>{currencyNames[base.baseCurrency]}</span>
            </h2>
            <p>Menu prices, checkout and receipts</p>
          </div>
          <span className="currency-badge">
            <LockKeyhole aria-hidden="true" /> Always active
          </span>
        </section>
        <section className="currency-summary-stat">
          <Globe2 aria-hidden="true" />
          <span>Saved guest currencies</span>
          <strong>
            {1 + Object.keys(base.rates).filter((code) => code !== base.baseCurrency).length}
            <small> / {CurrencyCodeSchema.options.length}</small>
          </strong>
          <p>Includes {base.baseCurrency}</p>
        </section>
        <section className="currency-summary-stat currency-updated">
          <Clock3 aria-hidden="true" />
          <span>Rates last saved</span>
          <strong>{timestamp(base.updatedAt, currentProperty.timeZone)}</strong>
          <p>
            {base.updatedAt
              ? currentProperty.timeZone.replaceAll('_', ' ')
              : 'Manual rates · no automatic feed'}
          </p>
        </section>
      </div>
      <form
        ref={formRef}
        aria-label="Currency settings"
        noValidate
        onFocusCapture={(event) => {
          const element = event.target;
          if (footerRef.current?.contains(element) || !element.matches(':focus-visible')) return;
          requestAnimationFrame(() => {
            if (element === document.activeElement) reveal(element);
          });
        }}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {Object.values(errors).some(Boolean) && (
          <div
            className="currency-feedback currency-error"
            role="alert"
            tabIndex={-1}
            ref={errorRef}
          >
            <AlertCircle aria-hidden="true" />
            <div>
              <strong>Check the highlighted exchange rates</strong>
              <ul>
                {Object.entries(errors)
                  .filter(([, message]) => message)
                  .map(([code, message]) => (
                    <li key={code}>
                      <button
                        type="button"
                        onClick={() => document.getElementById(`currency-rate-${code}`)?.focus()}
                      >
                        {code}: {message}
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          </div>
        )}
        {conflict && (
          <div className="currency-feedback" role="alert">
            <AlertCircle aria-hidden="true" />
            <div>
              <strong>Saved rates have changed</strong>
              <p>
                Your draft is preserved. Load the latest saved rates and review them before making
                changes.
              </p>
              <button
                type="button"
                className="currency-text-button"
                disabled={busy}
                onClick={loadSaved}
              >
                Load latest saved rates
              </button>
            </div>
          </div>
        )}
        <fieldset className="currency-fields" disabled={busy}>
          <div className="currency-layout">
            <section
              className="currency-card currency-library"
              aria-labelledby="currency-library-title"
            >
              <header>
                <div className="currency-section-icon">
                  <Globe2 aria-hidden="true" />
                </div>
                <div>
                  <h2 id="currency-library-title">Guest display currencies</h2>
                  <p>Activate a currency, then set how much 1 {base.baseCurrency} is worth.</p>
                </div>
                <span className="currency-badge">{active.length} additional</span>
              </header>
              <div className="currency-library-note">
                <LockKeyhole aria-hidden="true" />
                <p>
                  {base.baseCurrency} is always available. Additional currencies are estimates for
                  guests; payment stays in {base.baseCurrency}.
                </p>
              </div>
              <div className="currency-options">
                {alternatives.map((code) => {
                  const enabled = code in draft;
                  return (
                    <section
                      key={code}
                      className={`currency-option${enabled ? ' is-active' : ''}`}
                      aria-labelledby={`currency-name-${code}`}
                    >
                      <div className="currency-option-heading">
                        <span className="currency-code">{code}</span>
                        <div>
                          <h3 id={`currency-name-${code}`}>{currencyNames[code]}</h3>
                          <p>
                            {enabled
                              ? !(code in base.rates)
                                ? 'Activates after saving'
                                : base.rates[code] !== draft[code]
                                  ? 'Active · unsaved rate'
                                  : 'Active for guests'
                              : code in base.rates
                                ? 'Deactivates after saving'
                                : 'Hidden from guests'}
                          </p>
                        </div>
                        <label className="currency-switch">
                          <input
                            type="checkbox"
                            role="switch"
                            aria-label={`Enable ${code}`}
                            checked={enabled}
                            onChange={(event) =>
                              edit(
                                code,
                                event.target.checked ? (editor.remembered[code] ?? '') : null,
                              )
                            }
                          />
                          <span aria-hidden="true" />
                        </label>
                      </div>
                      {enabled ? (
                        <div className="currency-rate-field">
                          <label htmlFor={`currency-rate-${code}`}>
                            1 {base.baseCurrency} in {code}
                          </label>
                          <div className="currency-rate-input">
                            <input
                              id={`currency-rate-${code}`}
                              name={code}
                              inputMode="decimal"
                              autoComplete="off"
                              spellCheck={false}
                              value={draft[code]}
                              placeholder="e.g. 0.00065"
                              aria-invalid={Boolean(errors[code])}
                              aria-describedby={`currency-help-${code}${errors[code] ? ` currency-error-${code}` : ''}`}
                              onChange={(event) => edit(code, event.target.value)}
                            />
                            <span aria-hidden="true">{code}</span>
                          </div>
                          <p id={`currency-help-${code}`}>Positive rate · up to 8 decimal places</p>
                          {errors[code] && (
                            <p className="currency-field-error" id={`currency-error-${code}`}>
                              {errors[code]}
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="currency-inactive-note">
                          Turn on to add a manual exchange rate.
                        </p>
                      )}
                    </section>
                  );
                })}
              </div>
            </section>
            <aside className="currency-aside" aria-label="Conversion preview and pricing guidance">
              <section className="currency-card currency-preview">
                <header>
                  <div className="currency-section-icon">
                    <ArrowRightLeft aria-hidden="true" />
                  </div>
                  <div>
                    <h2>Conversion preview</h2>
                    <p>Try an amount with your draft rates.</p>
                  </div>
                </header>
                <div className="currency-preview-body">
                  <label htmlFor="currency-example">Example amount in {base.baseCurrency}</label>
                  <div className="currency-rate-input">
                    <input
                      id="currency-example"
                      inputMode="decimal"
                      autoComplete="off"
                      value={example}
                      aria-invalid={!amountValid}
                      aria-describedby="currency-example-help"
                      onChange={(event) => setExample(event.target.value)}
                    />
                    <span aria-hidden="true">{base.baseCurrency}</span>
                  </div>
                  <p id="currency-example-help">
                    {amountValid
                      ? 'A preview only. This does not change your prices.'
                      : 'Enter an amount from 0 to 999999999999.99 using up to 2 decimal places.'}
                  </p>
                  <dl className="currency-conversions">
                    <div>
                      <dt>
                        <strong>{base.baseCurrency}</strong>
                        <span>Charged at checkout</span>
                      </dt>
                      <dd>
                        {exampleAmount === null ? '—' : money(exampleAmount, base.baseCurrency)}
                      </dd>
                    </div>
                    {active.map((code) => (
                      <div key={code}>
                        <dt>
                          <strong>{code}</strong>
                          <span>Guest estimate</span>
                        </dt>
                        <dd data-currency={code}>
                          {exampleAmount !== null &&
                          rateValid(draft[code]) &&
                          Number.isFinite(exampleAmount * Number(draft[code]))
                            ? money(exampleAmount * Number(draft[code]), code)
                            : 'Enter a valid rate'}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {!active.length && (
                    <p className="currency-preview-empty">
                      Activate another currency to compare guest estimates.
                    </p>
                  )}
                  <p className="currency-preview-note">
                    Estimates use manual rates and round to the currency’s display precision. Guests
                    are charged in {base.baseCurrency}.
                  </p>
                </div>
              </section>
              <section className="currency-guidance">
                <span className="currency-eyebrow">PRICING & PAYMENTS</span>
                <h2>One price. Clear conversions.</h2>
                <ul>
                  <li>
                    <Check aria-hidden="true" />
                    <span>
                      Set menu prices in <strong>{base.baseCurrency}</strong>.
                    </span>
                  </li>
                  <li>
                    <Check aria-hidden="true" />
                    <span>Guests choose from your activated currencies.</span>
                  </li>
                  <li>
                    <Check aria-hidden="true" />
                    <span>
                      Checkout and receipts remain in <strong>{base.baseCurrency}</strong>.
                    </span>
                  </li>
                </ul>
                <p>
                  Rates are managed manually. Review them regularly against your hotel’s approved
                  exchange rates.
                </p>
              </section>
            </aside>
          </div>
        </fieldset>
        <div className="currency-save-area" ref={footerRef}>
          {error && (
            <div className="currency-save-error" role="alert">
              <AlertCircle aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          {dirty && (
            <details className="currency-change-list">
              <summary>
                Review {changed.length} currency {changed.length === 1 ? 'change' : 'changes'}
              </summary>
              <ul>
                {changed.map((code) => (
                  <li key={code}>
                    <strong>{code}</strong>
                    <span>
                      {!(code in draft)
                        ? 'Deactivate guest display'
                        : !(code in base.rates)
                          ? `Activate · 1 ${base.baseCurrency} = ${draft[code] || '…'} ${code}`
                          : `Rate: ${base.rates[code]} → ${draft[code] || '…'}`}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="currency-save-bar">
            <div>
              <span
                className={`currency-save-status${saved && !dirty ? ' form-success' : ''}`}
                role="status"
              >
                {busy ? (
                  <Save aria-hidden="true" />
                ) : dirty ? (
                  <span className="currency-dirty-dot" />
                ) : (
                  <Check aria-hidden="true" />
                )}
                {busy
                  ? 'Saving currency settings…'
                  : dirty
                    ? 'Unsaved changes'
                    : saved
                      ? 'Currency settings saved.'
                      : 'All changes saved'}
              </span>
              <p>
                {dirty
                  ? 'Guest currency choices update when you save.'
                  : 'Your saved currency choices are shown above.'}
              </p>
            </div>
            <div className="currency-save-actions">
              <button
                className="currency-discard"
                type="button"
                disabled={!dirty || busy}
                onClick={loadSaved}
              >
                <RotateCcw aria-hidden="true" />
                Discard changes
              </button>
              <button type="submit" disabled={!dirty || busy || conflict}>
                <Save aria-hidden="true" />
                {busy ? 'Saving…' : 'Save currency settings'}
              </button>
            </div>
          </div>
        </div>
      </form>
      {help && (
        <AdminDialog title="How currencies work" close={() => setHelp(false)}>
          <div className="currency-help">
            <section>
              <h3>Start with the settlement currency</h3>
              <p>
                All menu prices, checkout totals and receipts use {base.baseCurrency}. The base
                currency is read-only on this page.
              </p>
            </section>
            <section>
              <h3>Add guest display currencies</h3>
              <p>
                Switch on a supported currency and enter its rate. For example, a rate of 0.00065
                means 1 {base.baseCurrency} equals 0.00065 units of that currency. Use a decimal
                point and up to eight decimal places.
              </p>
            </section>
            <section>
              <h3>Review and save</h3>
              <p>
                Preview an example amount, review the changes and save. Disabling a currency removes
                it from guest display choices after saving; it does not change stored menu prices or
                past receipts.
              </p>
            </section>
            <section>
              <h3>Keep manual rates current</h3>
              <p>
                There is no automatic exchange-rate feed. Use your hotel’s approved rates and review
                them regularly. The last-saved time shows when rates were saved, not when a market
                rate was verified.
              </p>
            </section>
            <button type="button" onClick={() => setHelp(false)}>
              Got it
            </button>
          </div>
        </AdminDialog>
      )}
    </div>
  );
}
