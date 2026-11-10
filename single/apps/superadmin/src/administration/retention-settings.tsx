import { useRef, useState } from 'react';
import {
  Archive,
  AlertCircle,
  Check,
  Clock3,
  Database,
  History,
  RotateCcw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  DEFAULT_RETENTION_POLICY,
  RetentionPolicySchema,
  type RetentionPolicy,
} from '@hotelqr/contracts';
import { useWorkspace } from './context.js';
import type { Property } from './types.js';
import { usePolicyEditor } from './policy-editor.js';
import { PolicyCard, PolicyConflict, PolicyForm, PolicySaveBar, PolicyScope } from './policy-ui.js';
import { FinancialArchives } from './retention-archives.js';

export const retentionFields = [
  {
    key: 'guestContactDays',
    label: 'Guest SMS contact',
    description: 'Contact details used for guest order updates.',
    min: 1,
    max: 365,
  },
  {
    key: 'deliveryProofDays',
    label: 'Delivery proof photos',
    description: 'Photos captured as proof of delivery.',
    min: 1,
    max: 365,
  },
  {
    key: 'abandonedCartDays',
    label: 'Abandoned carts',
    description: 'Inactive open carts and their items.',
    min: 1,
    max: 365,
  },
  {
    key: 'pushSubscriptionDays',
    label: 'Push subscriptions',
    description: 'Guest push notification subscriptions.',
    min: 1,
    max: 730,
  },
  {
    key: 'financialRecordDays',
    label: 'Financial records',
    description: 'Retention period used for new annual financial archives.',
    min: 365,
    max: 7300,
  },
  {
    key: 'auditLogDays',
    label: 'Audit logs',
    description: 'Configured retention window for audit history.',
    min: 365,
    max: 7300,
  },
] as const;
type Field = keyof RetentionPolicy;
type Draft = Record<Field, string>;
const read = (property: Property): Draft => {
  const policy = property.retentionPolicy ?? DEFAULT_RETENTION_POLICY;
  return Object.fromEntries(retentionFields.map(({ key }) => [key, String(policy[key])])) as Draft;
};
const equal = (a: Draft, b: Draft) => retentionFields.every(({ key }) => a[key] === b[key]);
const patch = (result: unknown, submitted: Draft): Partial<Property> => ({
  retentionPolicy: RetentionPolicySchema.parse(
    RetentionPolicySchema.safeParse(result).success
      ? result
      : Object.fromEntries(retentionFields.map(({ key }) => [key, Number(submitted[key])])),
  ),
});
export function RetentionSettings() {
  const { currentProperty, financialArchives } = useWorkspace();
  const editor = usePolicyEditor({ read, equal, patch, endpoint: 'retention-policy' });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const errorRef = useRef<HTMLDivElement>(null);
  const changed = retentionFields.filter(({ key }) => editor.draft[key] !== editor.base[key]);
  const shortened = changed.filter(
    ({ key }) =>
      /^\d+$/.test(editor.draft[key]) && Number(editor.draft[key]) < Number(editor.base[key]),
  );
  function reset() {
    editor.reset();
    setErrors({});
  }
  function save() {
    const problems: Partial<Record<Field, string>> = {};
    for (const field of retentionFields) {
      const value = editor.draft[field.key];
      if (!/^\d+$/.test(value) || Number(value) < field.min || Number(value) > field.max)
        problems[field.key] =
          `Enter a whole number from ${field.min.toLocaleString('en-GB')} to ${field.max.toLocaleString('en-GB')} days.`;
    }
    setErrors(problems);
    if (Object.keys(problems).length) {
      requestAnimationFrame(() => errorRef.current?.focus());
      return;
    }
    const body = RetentionPolicySchema.parse(
      Object.fromEntries(retentionFields.map(({ key }) => [key, Number(editor.draft[key])])),
    );
    const normalized = Object.fromEntries(
      retentionFields.map(({ key }) => [key, String(body[key])]),
    ) as Draft;
    void editor.submit(body, normalized);
  }
  const field = (info: (typeof retentionFields)[number]) => (
    <div className="retention-field" key={info.key}>
      <div className="policy-label-row">
        <label htmlFor={`retention-${info.key}`}>{info.label}</label>
        <span>
          {info.min.toLocaleString('en-GB')}–{info.max.toLocaleString('en-GB')} days
        </span>
      </div>
      <p id={`retention-${info.key}-help`}>{info.description}</p>
      <div className="policy-number-input">
        <input
          id={`retention-${info.key}`}
          name={info.key}
          inputMode="numeric"
          autoComplete="off"
          value={editor.draft[info.key]}
          aria-invalid={Boolean(errors[info.key])}
          aria-describedby={`retention-${info.key}-help${errors[info.key] ? ` retention-${info.key}-error` : ''}`}
          onChange={(event) => {
            editor.change({ ...editor.draft, [info.key]: event.target.value });
            setErrors((previous) => ({ ...previous, [info.key]: '' }));
          }}
        />
        <span aria-hidden="true">days</span>
      </div>
      {errors[info.key] && (
        <p className="policy-field-error" id={`retention-${info.key}-error`}>
          {errors[info.key]}
        </p>
      )}
    </div>
  );
  return (
    <div className="policy-settings retention-settings">
      <PolicyScope name={currentProperty.name}>
        <span className="policy-badge">
          <Clock3 aria-hidden="true" />
          All periods in days
        </span>
      </PolicyScope>
      <div className="policy-overview">
        <section className="policy-hero">
          <span className="policy-hero-icon">
            <Database aria-hidden="true" />
          </span>
          <div>
            <span className="policy-eyebrow">SAVED RETENTION POLICY</span>
            <h2>{currentProperty.retentionPolicy ? 'Hotel policy' : 'Platform defaults'}</h2>
            <p>Six record classes · one property policy</p>
          </div>
        </section>
        <section className="policy-stat">
          <Archive aria-hidden="true" />
          <span>Financial archives</span>
          <strong>
            {financialArchives.isError
              ? 'Unavailable'
              : financialArchives.data
                ? financialArchives.data.length
                : 'Loading…'}
          </strong>
          <p>Completed annual archives recorded</p>
        </section>
      </div>
      <PolicyForm
        label="Data retention policy"
        submit={(event) => {
          event.preventDefault();
          save();
        }}
        footer={
          <PolicySaveBar
            {...editor}
            reset={reset}
            label="Save retention policy"
            detail={
              editor.dirty
                ? `${changed.length} retention ${changed.length === 1 ? 'period' : 'periods'} changed`
                : 'Saved periods apply to this hotel.'
            }
          />
        }
      >
        {editor.conflict && <PolicyConflict reset={reset} busy={editor.busy} />}
        {Object.values(errors).some(Boolean) && (
          <div className="policy-feedback policy-error" tabIndex={-1} role="alert" ref={errorRef}>
            <AlertCircle aria-hidden="true" />
            <div>
              <strong>Check the highlighted retention periods</strong>
              <ul>
                {retentionFields
                  .filter(({ key }) => errors[key])
                  .map(({ key, label }) => (
                    <li key={key}>
                      <button
                        type="button"
                        className="policy-text-button"
                        onClick={() => document.getElementById(`retention-${key}`)?.focus()}
                      >
                        {label}: {errors[key]}
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          </div>
        )}
        <fieldset className="policy-fields" disabled={editor.busy}>
          <div className="policy-layout">
            <div className="policy-sections">
              <PolicyCard
                title="Guest & service data"
                description="Manage the operational records collected during guest service."
                icon={Users}
              >
                <div className="retention-field-grid">{retentionFields.slice(0, 4).map(field)}</div>
              </PolicyCard>
              <PolicyCard
                title="Financial records & audit"
                description="Maintain longer retention windows for accountability."
                icon={ShieldCheck}
              >
                <div className="retention-field-grid">{retentionFields.slice(4).map(field)}</div>
                <p className="policy-inline-note">
                  <History aria-hidden="true" />
                  <span>
                    Existing financial archives keep their recorded retention dates. New archives
                    use the saved financial-record period.
                  </span>
                </p>
              </PolicyCard>
            </div>
            <aside className="policy-aside" aria-label="Saved retention periods and guidance">
              <section className="policy-saved-card">
                <span className="policy-eyebrow">CURRENTLY SAVED</span>
                <h2>Retention periods</h2>
                <dl className="policy-saved-values">
                  {retentionFields.map(({ key, label }) => (
                    <div key={key}>
                      <dt>{label}</dt>
                      <dd>{Number(read(currentProperty)[key]).toLocaleString('en-GB')} days</dd>
                    </div>
                  ))}
                </dl>
                <p className="policy-aside-note">
                  This summary shows saved values. Form edits apply when you save.
                </p>
              </section>
              <section className="policy-guidance">
                <span className="policy-eyebrow">MANAGE WITH INTENT</span>
                <h2>Keep a considered policy.</h2>
                <ul>
                  <li>
                    <Check aria-hidden="true" />
                    <span>Use whole days within each field’s supported range.</span>
                  </li>
                  <li>
                    <Check aria-hidden="true" />
                    <span>Review shorter periods before saving.</span>
                  </li>
                  <li>
                    <Check aria-hidden="true" />
                    <span>Archive creation is separate from policy changes.</span>
                  </li>
                </ul>
                <button
                  className="policy-secondary"
                  type="button"
                  onClick={() => {
                    editor.change(read({ ...currentProperty, retentionPolicy: null }));
                    setErrors({});
                  }}
                  disabled={equal(
                    editor.draft,
                    read({ ...currentProperty, retentionPolicy: null }),
                  )}
                >
                  <RotateCcw aria-hidden="true" />
                  Use platform defaults
                </button>
                <p>Loads the platform’s default periods into your draft. Save to apply them.</p>
              </section>
            </aside>
          </div>
        </fieldset>
        {shortened.length > 0 && (
          <div className="policy-feedback" role="note">
            <AlertCircle aria-hidden="true" />
            <div>
              <strong>
                {shortened.length} shorter retention {shortened.length === 1 ? 'period' : 'periods'}
              </strong>
              <p>
                Shorter periods can make records eligible for earlier cleanup. Existing
                guest-contact and delivery-proof expiry dates may be brought forward; longer periods
                do not extend those existing expiry dates.
              </p>
            </div>
          </div>
        )}
        {changed.length > 0 && (
          <details className="policy-change-review">
            <summary>Review retention changes</summary>
            <div className="retention-change-values">
              {changed.map(({ key, label }) => (
                <p key={key}>
                  <strong>{label}</strong>
                  <span>
                    {editor.base[key]} → {editor.draft[key] || '…'} days
                  </span>
                </p>
              ))}
            </div>
          </details>
        )}
      </PolicyForm>
      <FinancialArchives policyDirty={editor.dirty} policyBusy={editor.busy} />
    </div>
  );
}
