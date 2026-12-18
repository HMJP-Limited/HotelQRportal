import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Building2,
  Check,
  Clock3,
  Globe2,
  Link2,
  Palette,
  PanelsTopLeft,
  RotateCcw,
  Save,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { LanguageTagSchema, UpdatePropertySchema } from '@hotelqr/contracts';
import { useWorkspace } from './context.js';
import type { Property } from './types.js';
import type { OwnerSection } from './navigation-data.js';
import './general-settings.css';

const languages: Record<string, string> = {
  en: 'English',
  'en-NG': 'English (Nigeria)',
  pcm: 'Nigerian Pidgin',
  yo: 'Yorùbá',
  ha: 'Hausa',
  ig: 'Igbo',
  fr: 'French',
  de: 'German',
  es: 'Spanish',
  'pt-BR': 'Portuguese (Brazil)',
  'zh-CN': 'Chinese (Simplified)',
  ja: 'Japanese',
  ar: 'Arabic',
};
type Draft = Pick<Property, 'name' | 'locale' | 'timeZone'> & {
  mobileCode: string;
  reservationUrl: string;
};
type Errors = Partial<Record<keyof Draft, string>>;
const fields: Array<keyof Draft> = ['name', 'locale', 'timeZone', 'mobileCode', 'reservationUrl'];
const values = (property: Property): Draft => ({
  name: property.name,
  locale: property.locale,
  timeZone: property.timeZone,
  mobileCode: property.mobileCode ?? '',
  reservationUrl: property.reservationUrl ?? '',
});
const equal = (a: Draft, b: Draft) => fields.every((key) => a[key] === b[key]);
function timeZones(current: string) {
  const common = [
    'Africa/Lagos',
    'Africa/Accra',
    'Africa/Nairobi',
    'Africa/Johannesburg',
    'Europe/London',
    'Europe/Paris',
    'America/New_York',
    'Asia/Dubai',
    'Asia/Tokyo',
    'UTC',
  ];
  const intl = Intl as typeof Intl & { supportedValuesOf?: (key: 'timeZone') => string[] };
  return Array.from(new Set([current, ...common, ...(intl.supportedValuesOf?.('timeZone') ?? [])]));
}
function validZone(value: string) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}
function bookingLink(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/** Keep keyboard focus inside the usable viewport, above the sticky save controls. */
function revealFocusedControl(element: HTMLElement, footer: HTMLDivElement | null) {
  const viewport = window.visualViewport;
  const viewportTop = viewport?.offsetTop ?? 0;
  const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
  const top =
    Math.max(
      viewportTop,
      document.querySelector('.owner-header')?.getBoundingClientRect().bottom ?? 0,
    ) + 16;
  const footerRect = footer?.getBoundingClientRect();
  const stickyFooter =
    footer &&
    getComputedStyle(footer).position === 'sticky' &&
    footerRect &&
    footerRect.top < viewportBottom &&
    footerRect.bottom > viewportTop;
  const bottom = Math.min(viewportBottom, stickyFooter ? footerRect.top : viewportBottom) - 16;
  const rect = element.getBoundingClientRect();
  if (rect.top < top || rect.bottom > bottom) {
    window.scrollBy({
      top: rect.top - top - Math.max(0, (bottom - top - rect.height) / 2),
      behavior: 'auto',
    });
  }
}

export function GeneralSettingsPage({ navigate }: { navigate?: (section: OwnerSection) => void }) {
  const { currentProperty, propertyId, mutate, setDirty: reportDirty } = useWorkspace();
  const [editor, setEditor] = useState(() => ({
    base: values(currentProperty),
    draft: values(currentProperty),
  }));
  const [errors, setErrors] = useState<Errors>({});
  const [saved, setSaved] = useState(false);
  const summary = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const saveAreaRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    const adjust = () => {
      const element = document.activeElement;
      if (
        element instanceof HTMLElement &&
        formRef.current?.contains(element) &&
        !saveAreaRef.current?.contains(element)
      )
        revealFocusedControl(element, saveAreaRef.current);
    };
    viewport?.addEventListener('resize', adjust);
    return () => viewport?.removeEventListener('resize', adjust);
  }, []);
  const { base, draft } = editor;
  const dirty = !equal(base, draft);
  const zones = timeZones(currentProperty.timeZone);
  useEffect(() => {
    reportDirty(dirty);
  }, [dirty, reportDirty]);
  // A background refresh can update a pristine form, but never erase an in-progress edit.
  useEffect(() => {
    const next = values(currentProperty);
    setEditor((previous) =>
      equal(previous.base, previous.draft) && !equal(previous.base, next)
        ? { base: next, draft: next }
        : previous,
    );
  }, [currentProperty]);
  function change(key: keyof Draft, value: string) {
    setEditor((previous) => ({ ...previous, draft: { ...previous.draft, [key]: value } }));
    setErrors((previous) => ({ ...previous, [key]: undefined }));
    setSaved(false);
    if (mutate.error) mutate.reset();
  }
  async function save() {
    if (mutate.isPending) return;
    const next: Draft = {
      name: draft.name.trim(),
      locale: draft.locale,
      timeZone: draft.timeZone.trim(),
      mobileCode: draft.mobileCode.trim().toUpperCase(),
      reservationUrl: draft.reservationUrl.trim(),
    };
    const checked = UpdatePropertySchema.safeParse({
      ...next,
      mobileCode: next.mobileCode || undefined,
      reservationUrl: next.reservationUrl || null,
    });
    const problems: Errors = {};
    if (!checked.success)
      for (const issue of checked.error.issues) {
        const field = issue.path[0] as keyof Draft;
        problems[field] =
          field === 'name'
            ? 'Enter a hotel name of 1–160 characters.'
            : field === 'mobileCode'
              ? 'Use 3–24 letters, numbers or hyphens.'
              : field === 'reservationUrl'
                ? 'Enter a complete booking URL beginning with https://.'
                : 'Choose a supported value.';
      }
    if (!validZone(next.timeZone)) problems.timeZone = 'Choose a valid hotel time zone.';
    if (base.mobileCode && !next.mobileCode)
      problems.mobileCode =
        'Enter a replacement code. An assigned mobile hotel code cannot be removed here.';
    if (Object.keys(problems).length) {
      setErrors(problems);
      requestAnimationFrame(() => summary.current?.focus());
      return;
    }
    // Send only the edited general fields; preserve other settings and concurrent changes.
    const body: Record<string, string | null> = {};
    for (const key of fields)
      if (next[key] !== base[key]) {
        if (key === 'mobileCode' && !next.mobileCode) continue;
        body[key] = key === 'reservationUrl' ? next[key] || null : next[key];
      }
    if (!Object.keys(body).length) {
      setEditor({ base, draft: base });
      return;
    }
    try {
      const result = await mutate.mutateAsync({
        path: `/api/v1/admin/properties/${propertyId}`,
        method: 'PUT',
        body,
      });
      const accepted = { ...next };
      if (result && typeof result === 'object') {
        const record = result as Record<string, unknown>;
        for (const key of fields) {
          if (typeof record[key] === 'string') accepted[key] = record[key];
          else if ((key === 'mobileCode' || key === 'reservationUrl') && record[key] === null)
            accepted[key] = '';
        }
      }
      setEditor({ base: accepted, draft: accepted });
      setErrors({});
      setSaved(true);
    } catch {
      /* The workspace mutation exposes the error and keeps the draft available. */
    }
  }
  const id = (field: keyof Draft) => `general-${field}`;
  const described = (field: keyof Draft) =>
    `${id(field)}-help${errors[field] ? ` ${id(field)}-error` : ''}`;
  const feedback = (field: keyof Draft) =>
    errors[field] ? (
      <span className="general-field-error" id={`${id(field)}-error`}>
        {errors[field]}
      </span>
    ) : null;
  const related = (section: OwnerSection, label: string, detail: string, Icon: LucideIcon) => (
    <SettingsLink section={section} propertyId={propertyId} navigate={navigate}>
      <Icon aria-hidden="true" />
      <span>
        <strong>{label}</strong>
        <small>{detail}</small>
      </span>
      <ArrowRight aria-hidden="true" />
    </SettingsLink>
  );
  const link = bookingLink(base.reservationUrl);
  return (
    <form
      ref={formRef}
      onFocusCapture={(event) => {
        const element = event.target;
        if (!(element instanceof HTMLElement) || saveAreaRef.current?.contains(element)) return;
        requestAnimationFrame(() => {
          if (element === document.activeElement)
            revealFocusedControl(element, saveAreaRef.current);
        });
      }}
      aria-label="General hotel settings"
      className="general-settings"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="general-scope">
        <Building2 aria-hidden="true" />
        <span>
          Editing <strong>{base.name}</strong>
        </span>
        <SettingsLink section="configuration" propertyId={propertyId} navigate={navigate}>
          Configuration hub <ArrowRight aria-hidden="true" />
        </SettingsLink>
      </div>
      {Object.values(errors).some(Boolean) && (
        <div className="general-validation" role="alert" tabIndex={-1} ref={summary}>
          <AlertCircle aria-hidden="true" />
          <div>
            <strong>Check the highlighted fields</strong>
            <ul>
              {fields
                .filter((key) => errors[key])
                .map((key) => (
                  <li key={key}>
                    <button type="button" onClick={() => document.getElementById(id(key))?.focus()}>
                      {errors[key]}
                    </button>
                  </li>
                ))}
            </ul>
          </div>
        </div>
      )}
      <div className="general-layout">
        <div className="general-sections">
          <Section
            icon={Building2}
            title="Hotel identity"
            description="The name and code used to identify this property."
          >
            <div className="general-field">
              <div className="general-label-row">
                <label htmlFor={id('name')}>Property name</label>
                <span>Required</span>
              </div>
              <input
                id={id('name')}
                name="name"
                value={draft.name}
                onChange={(e) => change('name', e.target.value)}
                required
                maxLength={160}
                autoComplete="organization"
                aria-invalid={Boolean(errors.name)}
                aria-describedby={described('name')}
              />
              <p id={`${id('name')}-help`}>Use the hotel name guests and staff recognize.</p>
              {feedback('name')}
            </div>
            <div className="general-field">
              <div className="general-label-row">
                <label htmlFor={id('mobileCode')}>Mobile hotel code</label>
                <span>{base.mobileCode ? 'Assigned' : 'Optional'}</span>
              </div>
              <input
                id={id('mobileCode')}
                name="mobileCode"
                value={draft.mobileCode}
                onChange={(e) => change('mobileCode', e.target.value)}
                maxLength={24}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="EKO-HOTEL"
                aria-invalid={Boolean(errors.mobileCode)}
                aria-describedby={described('mobileCode')}
              />
              <p id={`${id('mobileCode')}-help`}>
                A short hotel identifier for mobile access. Use 3–24 letters, numbers or hyphens.
                {base.mobileCode
                  ? ' Replace an assigned code rather than clearing it.'
                  : ' Leave blank if no code is needed.'}
              </p>
              {feedback('mobileCode')}
            </div>
          </Section>
          <Section
            icon={Globe2}
            title="Regional preferences"
            description="Keep the guest language and hotel’s local time consistent."
          >
            <div className="general-regional-grid">
              <div className="general-field">
                <label htmlFor={id('locale')}>Guest locale</label>
                <select
                  id={id('locale')}
                  name="locale"
                  value={draft.locale}
                  onChange={(e) => change('locale', e.target.value)}
                  aria-invalid={Boolean(errors.locale)}
                  aria-describedby={described('locale')}
                >
                  {LanguageTagSchema.options.map((locale) => (
                    <option key={locale} value={locale}>
                      {languages[locale]}
                    </option>
                  ))}
                </select>
                <p id={`${id('locale')}-help`}>Default language for the guest experience.</p>
                {feedback('locale')}
              </div>
              <div className="general-field">
                <label htmlFor={id('timeZone')}>Time zone</label>
                <select
                  id={id('timeZone')}
                  name="timeZone"
                  value={draft.timeZone}
                  onChange={(e) => change('timeZone', e.target.value)}
                  aria-invalid={Boolean(errors.timeZone)}
                  aria-describedby={described('timeZone')}
                >
                  {zones.map((zone) => (
                    <option key={zone} value={zone}>
                      {zone.replaceAll('_', ' ')}
                    </option>
                  ))}
                </select>
                <p id={`${id('timeZone')}-help`}>
                  Local time used for hotel schedules and date-based reporting.
                </p>
                {feedback('timeZone')}
              </div>
            </div>
            <div className="general-region-note">
              <Clock3 aria-hidden="true" />
              <p>
                Choose the time zone where the hotel operates, even when managing it from another
                location.
              </p>
            </div>
          </Section>
          <Section
            icon={Link2}
            title="Reservations"
            description="Connect the guest experience to your booking provider."
          >
            <div className="general-field">
              <div className="general-label-row">
                <label htmlFor={id('reservationUrl')}>PMS reservation URL</label>
                <span>Optional</span>
              </div>
              <input
                id={id('reservationUrl')}
                name="reservationUrl"
                type="url"
                inputMode="url"
                value={draft.reservationUrl}
                onChange={(e) => change('reservationUrl', e.target.value)}
                placeholder="https://book.hotel.example"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={Boolean(errors.reservationUrl)}
                aria-describedby={described('reservationUrl')}
              />
              <p id={`${id('reservationUrl')}-help`}>
                Enter the complete HTTPS booking link. Clear this field to remove the saved
                reservation handoff.
              </p>
              {feedback('reservationUrl')}
            </div>
            {link && (
              <a
                className="general-booking-link"
                href={link}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open saved booking page <ArrowUpRight aria-hidden="true" />
              </a>
            )}
          </Section>
        </div>
        <aside className="general-aside" aria-label="Saved hotel profile and related settings">
          <section className="general-profile">
            <span className="general-card-eyebrow">SAVED HOTEL PROFILE</span>
            <div className="general-profile-icon">
              <Building2 aria-hidden="true" />
            </div>
            <h2>{base.name}</h2>
            <p>Settings for this property</p>
            <dl>
              <div>
                <dt>Guest language</dt>
                <dd>{languages[base.locale] ?? base.locale}</dd>
              </div>
              <div>
                <dt>Time zone</dt>
                <dd>{base.timeZone}</dd>
              </div>
              <div>
                <dt>Base currency</dt>
                <dd>{currentProperty.baseCurrency}</dd>
              </div>
              <div>
                <dt>Mobile hotel code</dt>
                <dd>{base.mobileCode || 'Not assigned'}</dd>
              </div>
              <div>
                <dt>Reservation link</dt>
                <dd>{base.reservationUrl ? 'Saved' : 'Not configured'}</dd>
              </div>
            </dl>
            <p className="general-profile-note">
              This summary shows saved values. Form edits apply when you save.
            </p>
          </section>
          <section className="general-related">
            <h2>Related settings</h2>
            <p>Give each part of your hotel the right attention.</p>
            {related(
              'settings/hotel-information',
              'Hotel Information',
              'Address, website, email, phone and registration',
              Building2,
            )}
            {related(
              'settings/brand',
              'Logos & Brand Kit',
              'Logos, colours and typography',
              Palette,
            )}
            {related(
              'settings/currencies',
              'Currency Settings',
              'Supported currencies and display rates',
              Wallet,
            )}
            {related(
              'settings/appearance',
              'Portal Appearance',
              'Staff dashboard and sign-in themes',
              PanelsTopLeft,
            )}
          </section>
        </aside>
      </div>
      <div className="general-save-area" ref={saveAreaRef}>
        {mutate.error && (
          <div className="general-save-error" role="alert">
            <AlertCircle aria-hidden="true" />
            <span>
              {mutate.error.message} Your changes are still in the form. Try saving again.
            </span>
          </div>
        )}
        <div className="general-save-bar">
          <div>
            <span
              className={`general-save-status${saved && !dirty ? ' form-success' : ''}`}
              role="status"
            >
              {mutate.isPending ? (
                <Save aria-hidden="true" />
              ) : dirty ? (
                <span className="general-dirty-dot" />
              ) : (
                <Check aria-hidden="true" />
              )}
              {mutate.isPending
                ? 'Saving settings…'
                : dirty
                  ? 'Unsaved changes'
                  : saved
                    ? 'Changes saved.'
                    : 'All changes saved'}
            </span>
            <p>Applies to {base.name}</p>
          </div>
          <div className="general-save-actions">
            <button
              className="general-discard"
              type="button"
              disabled={!dirty || mutate.isPending}
              onClick={() => {
                setEditor({ base, draft: base });
                setErrors({});
                setSaved(false);
                mutate.reset();
              }}
            >
              <RotateCcw aria-hidden="true" />
              Discard changes
            </button>
            <button type="submit" disabled={!dirty || mutate.isPending}>
              <Save aria-hidden="true" />
              {mutate.isPending ? 'Saving settings…' : 'Save general settings'}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}
function Section({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="general-card">
      <header>
        <div className="general-section-icon">
          <Icon aria-hidden="true" />
        </div>
        <div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
      </header>
      <div className="general-card-fields">{children}</div>
    </section>
  );
}
function SettingsLink({
  section,
  propertyId,
  navigate,
  children,
}: {
  section: OwnerSection;
  propertyId: string;
  navigate?: (section: OwnerSection) => void;
  children: ReactNode;
}) {
  const follow = (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      !navigate ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey
    )
      return;
    event.preventDefault();
    navigate(section);
  };
  return (
    <a href={`/${section}?propertyId=${encodeURIComponent(propertyId)}`} onClick={follow}>
      {children}
    </a>
  );
}
