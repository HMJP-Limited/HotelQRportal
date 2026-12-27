import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Contact,
  FileCheck2,
  Globe2,
  Mail,
  Phone,
  Printer,
  Save,
  ArrowUpRight,
  CheckCircle2,
} from 'lucide-react';
import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import {
  HotelInformationSchema,
  recordIdDigits,
  type HotelInformation,
  type BrandSettings,
} from '@hotelqr/contracts';
import { ownerApi, OwnerApiError } from '../api.js';
import { useWorkspace } from './context.js';
import type { OwnerSection } from './navigation-data.js';
import './hotel-information.css';

type Props = { navigate?: (section: OwnerSection) => void };
const contactOptions = [
  ['receiptEmail', 'Email', Mail],
  ['receiptPhone', 'Phone number', Phone],
  ['receiptWebsite', 'Website', Globe2],
] as const;
const recordIdIntervals = [
  ['daily', 'Daily'],
  ['weekly', 'Weekly · Monday'],
  ['monthly', 'Monthly · First day'],
  ['quarterly', 'Quarterly · Jan, Apr, Jul, Oct'],
  ['yearly', 'Yearly · 1 January'],
] as const satisfies ReadonlyArray<
  readonly [NonNullable<HotelInformation['recordIdReset']>, string]
>;
type Key = Exclude<
  keyof HotelInformation,
  'revision' | 'dailyNumberDigits' | 'recordIdReset' | (typeof contactOptions)[number][0]
>;
const labels: Record<Key, string> = {
  name: 'Hotel name',
  displayName: 'Trading name',
  tagline: 'Tagline',
  websiteUrl: 'Website',
  email: 'Business email',
  phone: 'Business phone',
  address: 'Hotel address',
  registration: 'Business registration number',
  merchantTin: 'Tax identification number (TIN)',
  invoiceName: 'Invoice supplier name',
};
const limits = {
  name: 160,
  displayName: 160,
  tagline: 160,
  websiteUrl: 2048,
  email: 254,
  phone: 80,
  address: 500,
  registration: 64,
  merchantTin: 32,
  invoiceName: 160,
};
const errorText: Partial<Record<Key, string>> = {
  websiteUrl: 'Enter a public website beginning with https://',
  email: 'Enter a valid email address.',
  merchantTin: 'Enter 8 to 32 characters.',
  registration: 'Use letters, numbers, spaces, dots, slashes or hyphens.',
};

export function HotelInformationPage({ navigate }: Props) {
  const { propertyId } = useWorkspace();
  const path = '/api/v1/admin/properties/' + propertyId + '/hotel-information';
  const info = useQuery({
    queryKey: ['hotel-information', propertyId],
    queryFn: () => ownerApi<HotelInformation>(path),
    retry: 1,
  });
  if (!info.data)
    return info.isError ? (
      <section role="alert" className="general-availability">
        <p>{info.error.message}</p>
        <button onClick={() => void info.refetch()}>Retry</button>
      </section>
    ) : (
      <LoadingSkeleton label="Loading hotel information…" />
    );
  return <InformationEditor key={propertyId} navigate={navigate} path={path} current={info.data} />;
}

function InformationEditor({
  current,
  path,
  navigate,
}: Props & { current: HotelInformation; path: string }) {
  const { propertyId, mutate, setDirty } = useWorkspace();
  const client = useQueryClient();
  const [draft, setDraft] = useState<HotelInformation | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState('');
  const [conflict, setConflict] = useState(false);
  const [reloading, setReloading] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const brand = useQuery({
    queryKey: ['brand-settings', propertyId],
    queryFn: () => ownerApi<BrandSettings>('/api/v1/admin/properties/' + propertyId + '/brand'),
  });
  const logoUrl = brand.data?.assets.find((asset) => asset.kind === 'logo')?.url;
  const logo = logoUrl ? new URL(logoUrl, window.location.origin).pathname : undefined;
  const [failedLogo, setFailedLogo] = useState('');
  const values = draft ?? current;
  const changed = (Object.keys(labels) as Key[]).filter((key) => values[key] !== current[key]);
  const dirty =
    values.dailyNumberDigits !== current.dailyNumberDigits ||
    values.recordIdReset !== current.recordIdReset ||
    changed.length > 0 ||
    contactOptions.some(([key]) => values[key] !== current[key]);
  const stale = conflict || (dirty && values.revision !== current.revision);
  const busy = mutate.isPending || reloading;
  useEffect(() => {
    setDirty(dirty);
    return () => setDirty(false);
  }, [dirty, setDirty]);
  function clear() {
    setDraft(null);
    setErrors({});
    setFailure('');
    setSaved(false);
    setConflict(false);
  }
  async function reload() {
    if (dirty && !window.confirm('Replace your draft with the latest saved hotel details?')) return;
    setReloading(true);
    try {
      const fresh = await ownerApi<HotelInformation>(path);
      client.setQueryData(['hotel-information', propertyId], fresh);
      clear();
    } catch {
      setFailure('Could not reload hotel information. Your draft is still here.');
    } finally {
      setReloading(false);
    }
  }
  async function save() {
    if (busy || stale || !dirty) return;
    setFailure('');
    const result = HotelInformationSchema.safeParse(values);
    if (!result.success) {
      const problems: Partial<Record<Key, string>> = {};
      for (const issue of result.error.issues) {
        const key = issue.path[0] as Key;
        problems[key] = errorText[key] ?? 'Enter a valid ' + labels[key]?.toLowerCase() + '.';
      }
      setErrors(problems);
      requestAnimationFrame(() =>
        form.current?.querySelector<HTMLInputElement>('[aria-invalid=true]')?.focus(),
      );
      return;
    }
    try {
      const accepted = await mutate.mutateAsync({ path, method: 'PUT', body: result.data });
      client.setQueryData(['hotel-information', propertyId], accepted);
      clear();
      setSaved(true);
    } catch (error) {
      setConflict(error instanceof OwnerApiError && error.status === 409);
      setFailure(
        error instanceof Error ? error.message : 'Unable to save. Your draft is still here.',
      );
    }
  }
  function field(key: Key, placeholder = '', wide = false) {
    const required = key === 'name' || key === 'displayName';
    return (
      <label className={wide ? 'hi-wide' : ''}>
        <span>
          {labels[key]}
          {required && <span aria-hidden="true"> *</span>}
        </span>
        <input
          name={key}
          type={
            key === 'email'
              ? 'email'
              : key === 'websiteUrl'
                ? 'url'
                : key === 'phone'
                  ? 'tel'
                  : 'text'
          }
          required={required}
          value={values[key] ?? ''}
          maxLength={limits[key]}
          placeholder={placeholder}
          aria-invalid={!!errors[key]}
          aria-describedby={errors[key] ? 'hotel-error-' + key : undefined}
          onChange={(event) => {
            const text = event.target.value;
            const next = {
              ...values,
              [key]: text || (['merchantTin', 'email', 'websiteUrl'].includes(key) ? null : ''),
            };
            if (key === 'name' && values.displayName === values.name) next.displayName = text;
            setDraft(next);
            setSaved(false);
            setFailure('');
            setErrors({ ...errors, [key]: undefined });
          }}
        />
        {errors[key] && (
          <small id={'hotel-error-' + key} role="alert">
            {errors[key]}
          </small>
        )}
      </label>
    );
  }
  return (
    <form
      ref={form}
      className="hotel-info"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="hi-layout">
        <div className="hi-main">
          <section>
            <header>
              <Building2 />
              <div>
                <h2>Hotel identity</h2>
                <p>
                  The trading name appears on guest pages, sign-in screens and receipts without a
                  logo.
                </p>
              </div>
            </header>
            <div className="hi-fields">
              {field('name')}
              {field('displayName')}
              {field('tagline', 'A short welcome for guests', true)}
            </div>
          </section>
          <section>
            <header>
              <Contact />
              <div>
                <h2>Contact information</h2>
                <p>Use public business details that guests can use to reach the hotel.</p>
              </div>
            </header>
            <div className="hi-fields">
              {field('address', 'Street, city, state and country', true)}
              {field('phone', '+234')}
              {field('email', 'reservations@example.com')}
              {field('websiteUrl', 'https://www.example.com', true)}
            </div>
            <fieldset className="hi-contacts" disabled={busy}>
              <legend>Record ID</legend>
              <p>
                All outlets share one sequence. Each cycle starts at hotel midnight. Changing the
                cycle continues above the highest ID already issued in that cycle. Existing IDs are
                kept.
              </p>
              <fieldset className="hi-record-options">
                <legend>Reset interval</legend>
                <div>
                  {recordIdIntervals.map(([interval, label]) => (
                    <label key={interval}>
                      <input
                        type="radio"
                        name="recordIdReset"
                        value={interval}
                        checked={(values.recordIdReset ?? 'daily') === interval}
                        onChange={() => {
                          setDraft({ ...values, recordIdReset: interval });
                          setSaved(false);
                          setFailure('');
                        }}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <p>
                Choose the minimum number of digits. Longer IDs appear when the sequence needs them.
              </p>
              <fieldset className="hi-record-options">
                <legend>Minimum digits</legend>
                <div>
                  {recordIdDigits.map((digits) => (
                    <label key={digits}>
                      <input
                        type="radio"
                        name="dailyNumberDigits"
                        value={digits}
                        checked={(values.dailyNumberDigits ?? 4) === digits}
                        onChange={() => {
                          setDraft({ ...values, dailyNumberDigits: digits });
                          setSaved(false);
                          setFailure('');
                        }}
                      />
                      <span>
                        {digits} digits · {'1'.padStart(digits, '0')}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </fieldset>
            <fieldset className="hi-contacts" disabled={busy}>
              <legend>Show on receipts</legend>
              <p>
                Choose which saved details appear below the address. These switches leave the guest
                menu and hotel profile unchanged.
              </p>
              <div>
                {contactOptions.map(([key, label, Icon]) => (
                  <label key={key}>
                    <Icon aria-hidden="true" size={16} />
                    {label}
                    <input
                      type="checkbox"
                      role="switch"
                      name={key}
                      checked={values[key]}
                      onChange={(event) => {
                        setDraft({ ...values, [key]: event.target.checked });
                        setSaved(false);
                        setFailure('');
                      }}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
          </section>
          <section>
            <header>
              <FileCheck2 />
              <div>
                <h2>Business registration</h2>
                <p>
                  New invoices use the hotel name unless you enter a different registered supplier.
                  Saving a TIN leaves your invoicing mode unchanged.
                </p>
              </div>
            </header>
            <div className="hi-fields">
              {field('invoiceName', values.name, true)}
              {field('registration')}
              {field('merchantTin')}
            </div>
          </section>
        </div>
        <aside>
          <section className="hi-preview">
            <h2>
              <Printer /> Receipt header
            </h2>
            <div className="hi-slip">
              {logo && failedLogo !== logo ? (
                <img alt={values.displayName} src={logo} onError={() => setFailedLogo(logo)} />
              ) : (
                <strong>{values.displayName || values.name}</strong>
              )}
              {values.address && <div>{values.address}</div>}
              {values.receiptPhone && values.phone && <div>{values.phone}</div>}
              {values.receiptEmail && values.email && <div>{values.email}</div>}
              {values.receiptWebsite && values.websiteUrl && <div>{values.websiteUrl}</div>}
              <b>SALES RECEIPT</b>
              <div className="hi-reference">
                <div>
                  SAMPLE-001
                  <br />
                  Record ID: {'1'.padStart(values.dailyNumberDigits ?? 4, '0')}
                </div>
                <span>Paid</span>
              </div>
            </div>
            <p>{dirty ? 'Preview of unsaved details' : 'Saved contact details'}</p>
          </section>
          <section className="hi-links">
            <h2>Related settings</h2>
            {(
              [
                ['settings/brand', 'Logos & Brand Kit'],
                ['settings/receipts', 'Receipt Printing'],
                ['payments/firs', 'FIRS eInvoicing'],
              ] as const
            ).map(([target, label]) => (
              <button type="button" key={target} onClick={() => navigate?.(target)}>
                {label}
                <ArrowUpRight />
              </button>
            ))}
          </section>
        </aside>
      </div>
      <div className="hi-actions">
        <div aria-live="polite">
          {failure && <p role="alert">{failure}</p>}
          {stale ? (
            <span>Saved details changed. Reload before editing.</span>
          ) : saved ? (
            <span>
              <CheckCircle2 /> Hotel information saved
            </span>
          ) : dirty ? (
            <span>Unsaved changes</span>
          ) : (
            <span>* Required fields</span>
          )}
        </div>
        {stale ? (
          <button type="button" disabled={busy} onClick={() => void reload()}>
            Reload latest
          </button>
        ) : (
          <button type="button" disabled={busy || !dirty} onClick={clear}>
            Discard changes
          </button>
        )}
        <button type="submit" disabled={!dirty || busy || stale}>
          <Save />
          {mutate.isPending ? 'Saving…' : 'Save hotel information'}
        </button>
      </div>
    </form>
  );
}
