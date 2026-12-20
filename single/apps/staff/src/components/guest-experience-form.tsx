import { LanguagePicker } from '../../../guest/src/app/menu/language-picker';
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import {
  LANGUAGE_SWITCHERS,
  GUEST_DESIGNS,
  GuestDesignSchema,
  GuestExperienceConfigSchema,
  GuestPresentationSchema,
  LanguageTagSchema,
  resolveGuestPresentation,
  textDirection,
  type GuestPresentation,
  type LanguageTag,
} from '@hotelqr/contracts';
import './guest-experience.css';

interface ExperienceProperty {
  id: string;
  name: string;
  locale: string;
  updatedAt: string;
  branding: unknown;
}

interface PreviewItem {
  id: string;
  sku: string;
  baseNameI18n: Record<string, string>;
  imageUrl?: string | null;
}

function configuration(branding: unknown) {
  const value =
    branding && typeof branding === 'object' && 'guestExperience' in branding
      ? branding.guestExperience
      : undefined;
  const parsed = GuestExperienceConfigSchema.safeParse(value);
  return parsed.success ? parsed.data : GuestExperienceConfigSchema.parse({});
}

export function GuestExperienceForm({
  property,
  outlets,
  items,
  onSaved,
  request,
  studio = false,
  onDirtyChange,
  onBusyChange,
}: {
  studio?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onBusyChange?: (busy: boolean) => void;
  property: ExperienceProperty;
  outlets: Array<{ id: string; nameI18n: Record<string, string> }>;
  items: PreviewItem[];
  onSaved: () => Promise<unknown>;
  request: <T>(path: string, init?: RequestInit) => Promise<T>;
}) {
  const [scope, setScope] = useState('');
  const [settings, setSettings] = useState<GuestPresentation>(
    () => configuration(property.branding).default,
  );
  const [inherit, setInherit] = useState(false);
  const [revision, setRevision] = useState(property.updatedAt);
  const [language, setLanguage] = useState<LanguageTag>(
    LanguageTagSchema.safeParse(property.locale).success ? (property.locale as LanguageTag) : 'en',
  );
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    onBusyChange?.(pending);
    return () => onBusyChange?.(false);
  }, [pending, onBusyChange]);

  function load(source: ExperienceProperty, target: string) {
    const config = configuration(source.branding);
    setSettings(resolveGuestPresentation(config, target || undefined));
    setInherit(Boolean(target && !config.outletOverrides[target]));
    setRevision(source.updatedAt);
    setDirty(false);
    setError('');
  }

  useEffect(() => {
    if (!dirty) load(property, scope);
    // Keep unsaved edits when a background query receives another admin's changes.
    // The revision check below prevents overwriting those changes.
  }, [property.id, property.updatedAt]);

  function change<K extends keyof GuestPresentation>(key: K, value: GuestPresentation[K]) {
    setSettings((current) => ({ ...current, [key]: value }));
    setDirty(true);
    setNotice('');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || pending || !dirty || property.updatedAt !== revision) return;
    inFlight.current = true;
    setPending(true);
    setNotice('');
    setError('');
    try {
      const saved = await request<ExperienceProperty>(
        `/api/v1/admin/properties/${property.id}/guest-experience`,
        {
          method: 'PUT',
          body: JSON.stringify({
            outletId: scope || null,
            settings: scope && inherit ? null : GuestPresentationSchema.parse(settings),
            expectedUpdatedAt: revision,
          }),
        },
      );
      load(saved, scope);
      setNotice(
        scope && inherit
          ? 'Outlet now inherits the hotel design.'
          : 'Guest design saved. New guest requests use these settings.',
      );
      await onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The guest design could not be saved.');
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  async function reload() {
    if (inFlight.current || pending) return;
    if (studio && dirty && !window.confirm('Discard unsaved guest design changes and reload?'))
      return;
    inFlight.current = true;
    setPending(true);
    setError('');
    setNotice('');
    try {
      const saved = await request<ExperienceProperty>(`/api/v1/admin/properties/${property.id}`);
      load(saved, scope);
      await onSaved();
      setNotice('Saved design reloaded.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The saved design could not be loaded.');
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  const config = configuration(property.branding);
  const shown = scope && inherit ? config.default : settings;
  const preset = GUEST_DESIGNS[shown.design];
  const branding =
    property.branding && typeof property.branding === 'object'
      ? (property.branding as Record<string, unknown>)
      : {};
  const primary =
    shown.colourMode === 'preset'
      ? preset.primaryColor
      : String(branding.primaryColor ?? '#155e45');
  const surface =
    shown.colourMode === 'preset'
      ? preset.surfaceColor
      : String(branding.surfaceColor ?? '#f3f1e9');
  const foreground =
    shown.colourMode === 'preset'
      ? preset.primaryForegroundColor
      : String(branding.primaryForegroundColor ?? '#ffffff');
  const copy = shown.copy[language];
  const previewItems = [...items]
    .sort(
      (left, right) =>
        Number(right.id === shown.featuredMenuItemId) -
        Number(left.id === shown.featuredMenuItemId),
    )
    .slice(0, 4);
  const coverage = items.filter((item) => item.imageUrl).length;

  return (
    <section
      id="guest-ordering-design"
      className={`guest-experience-editor${studio ? ' guest-experience-studio' : ''}`}
      aria-labelledby="guest-experience-title"
    >
      <header className="guest-experience-heading">
        <div>
          <h3 id="guest-experience-title">Customer ordering design</h3>
          <p>
            Choose a hotel default or customise an outlet. Ordering and allergen rules stay enforced
            by the API.
          </p>
        </div>
        <span>
          Photo URLs: {coverage} of {items.length} dishes
        </span>
      </header>
      {studio && (
        <nav className="studio-jump-links" aria-label="Guest editor sections">
          <a href="#guest-style-section">Design & layout</a>
          <a href="#guest-features-section">Guest features</a>
          <a href="#guest-copy-section">Welcome text</a>
          <a href="#guest-ordering-preview">Preview</a>
        </nav>
      )}
      <form onSubmit={submit}>
        <label className="guest-design-scope">
          Apply to
          <select
            aria-label="Apply to"
            value={scope}
            onChange={(event) => {
              const next = event.target.value;
              if (
                studio &&
                dirty &&
                !window.confirm('Discard unsaved guest design changes for this scope?')
              )
                return;
              setScope(next);
              load(property, next);
              setNotice('');
            }}
            disabled={pending}
          >
            <option value="">Hotel default</option>
            {outlets.map((outlet) => (
              <option key={outlet.id} value={outlet.id}>
                {outlet.nameI18n[property.locale] ??
                  outlet.nameI18n.en ??
                  Object.values(outlet.nameI18n)[0]}
              </option>
            ))}
          </select>
        </label>
        {scope ? (
          <label className="guest-design-check">
            <input
              type="checkbox"
              checked={inherit}
              disabled={pending}
              onChange={(event) => {
                setInherit(event.target.checked);
                setDirty(true);
                setNotice('');
              }}
            />{' '}
            Use the hotel default for this outlet
          </label>
        ) : null}
        <div className="guest-design-editor-grid">
          <div>
            <fieldset
              className="guest-design-options"
              disabled={pending || Boolean(scope && inherit)}
            >
              <legend>Design</legend>
              <div className="guest-studio-section" id={studio ? 'guest-style-section' : undefined}>
                {studio && (
                  <div className="guest-studio-section-heading">
                    <h4>Design & layout</h4>
                    <p>Choose a design, then adjust its colours, spacing and photos.</p>
                  </div>
                )}
                <div className="guest-design-picker">
                  {GuestDesignSchema.options.map((design) => (
                    <label
                      key={design}
                      className="guest-design-choice"
                      data-selected={shown.design === design}
                    >
                      <input
                        type="radio"
                        name="guest-design"
                        value={design}
                        checked={shown.design === design}
                        onChange={() => change('design', design)}
                      />
                      <span>
                        <strong>{GUEST_DESIGNS[design].name}</strong>
                        <small>{GUEST_DESIGNS[design].description}</small>
                      </span>
                    </label>
                  ))}
                </div>
                <div className="guest-design-fields">
                  <label>
                    Colours
                    <select
                      aria-label="Colours"
                      value={settings.colourMode}
                      onChange={(event) =>
                        change('colourMode', event.target.value as GuestPresentation['colourMode'])
                      }
                    >
                      <option value="hotel">Use hotel branding</option>
                      <option value="preset">Use design preset</option>
                    </select>
                  </label>
                  <label>
                    Spacing
                    <select
                      aria-label="Spacing"
                      value={settings.density}
                      onChange={(event) =>
                        change('density', event.target.value as GuestPresentation['density'])
                      }
                    >
                      <option value="comfortable">Comfortable</option>
                      <option value="compact">Compact</option>
                    </select>
                  </label>
                  <label>
                    Language switcher
                    <select
                      value={settings.languageSwitcher}
                      onChange={(event) =>
                        change(
                          'languageSwitcher',
                          event.target.value as GuestPresentation['languageSwitcher'],
                        )
                      }
                    >
                      {Object.entries(LANGUAGE_SWITCHERS).map(([id, name]) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Photo ratio
                    <select
                      aria-label="Photo ratio"
                      value={settings.imageAspect}
                      onChange={(event) =>
                        change(
                          'imageAspect',
                          event.target.value as GuestPresentation['imageAspect'],
                        )
                      }
                    >
                      <option value="auto">Use the design default</option>
                      <option value="square">Square</option>
                      <option value="landscape">Landscape</option>
                    </select>
                  </label>
                  <label>
                    Photo fit
                    <select
                      aria-label="Photo fit"
                      value={settings.imageFit}
                      onChange={(event) =>
                        change('imageFit', event.target.value as GuestPresentation['imageFit'])
                      }
                    >
                      <option value="cover">Fill the image area</option>
                      <option value="contain">Show the whole image</option>
                    </select>
                  </label>
                  <label className="guest-design-wide">
                    Featured dish
                    <select
                      aria-label="Featured dish"
                      value={settings.featuredMenuItemId ?? ''}
                      onChange={(event) => change('featuredMenuItemId', event.target.value || null)}
                    >
                      <option value="">Use the menu's featured dish or first available item</option>
                      {settings.featuredMenuItemId &&
                        !items.some((item) => item.id === settings.featuredMenuItemId) && (
                          <option value={settings.featuredMenuItemId}>
                            Saved featured dish · unavailable in this catalog view
                          </option>
                        )}
                      {items.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.baseNameI18n[language] ?? item.baseNameI18n.en ?? item.sku}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <p className="form-guidance">
                  Featured and circular images keep their design’s shape. If a featured dish is
                  unavailable in an outlet, the first available featured dish is used.
                </p>
              </div>
              <div
                className="guest-studio-section"
                id={studio ? 'guest-features-section' : undefined}
              >
                {studio && (
                  <div className="guest-studio-section-heading">
                    <h4>Guest features</h4>
                    <p>Control the options guests see while browsing.</p>
                  </div>
                )}
                <div className="guest-design-fields">
                  <label>
                    Menu switch style
                    <select
                      value={settings.menuSwitcher}
                      onChange={(event) =>
                        change(
                          'menuSwitcher',
                          event.target.value as GuestPresentation['menuSwitcher'],
                        )
                      }
                    >
                      <option value="buttons">Two visible buttons</option>
                      <option value="dropdown">Dropdown</option>
                    </select>
                  </label>
                  <label>
                    Menu shown first
                    <select
                      value={settings.defaultMenu}
                      onChange={(event) =>
                        change(
                          'defaultMenu',
                          event.target.value as GuestPresentation['defaultMenu'],
                        )
                      }
                    >
                      <option value="auto">Automatic by outlet type</option>
                      <option value="food">Food Menu</option>
                      <option value="drinks">Drinks Menu</option>
                    </select>
                  </label>
                </div>
                <p className="form-guidance">
                  Automatic opens Drinks at bars and Food elsewhere. When only one menu is
                  available, guests go straight to it.
                </p>
                <div className="guest-design-toggles">
                  {(
                    [
                      ['showDescriptions', 'Show menu descriptions'],
                      ['showDietaryTags', 'Show dietary tags'],
                      ['showSearch', 'Show menu search'],
                      ['showServices', 'Show hotel service requests'],
                      ['showReservationLink', 'Show the reservation link when configured'],
                      ['stickyBasket', 'Keep the basket bar visible while browsing'],
                    ] as const
                  ).map(([key, label]) => (
                    <label className="guest-design-check" key={key}>
                      <input
                        type="checkbox"
                        checked={settings[key]}
                        onChange={(event) => change(key, event.target.checked)}
                      />
                      {label}
                    </label>
                  ))}
                </div>
                <p className="form-guidance">
                  Optional allergen information follows this switch. Previously declared conflicts
                  and required confirmations remain enforced. Payment methods and service
                  availability follow the hotel's existing operational configuration.
                </p>
              </div>
              <div className="guest-studio-section" id={studio ? 'guest-copy-section' : undefined}>
                {studio && (
                  <div className="guest-studio-section-heading">
                    <h4>Welcome text</h4>
                    <p>Add a welcome in each supported guest language.</p>
                  </div>
                )}
                <div className="guest-design-fields">
                  <label className="guest-design-wide">
                    Welcome text language
                    <select
                      aria-label="Welcome text language"
                      value={language}
                      onChange={(event) => setLanguage(event.target.value as LanguageTag)}
                    >
                      {LanguageTagSchema.options.map((value) => (
                        <option key={value}>{value}</option>
                      ))}
                    </select>
                  </label>
                  <label className="guest-design-wide">
                    Welcome heading
                    <input
                      maxLength={80}
                      value={settings.copy[language]?.heading ?? ''}
                      placeholder={preset.heading}
                      onChange={(event) =>
                        change('copy', {
                          ...settings.copy,
                          [language]: {
                            heading: event.target.value,
                            subheading: settings.copy[language]?.subheading ?? '',
                          },
                        })
                      }
                    />
                  </label>
                  <label className="guest-design-wide">
                    Welcome description
                    <textarea
                      maxLength={160}
                      rows={2}
                      value={settings.copy[language]?.subheading ?? ''}
                      placeholder={preset.subheading}
                      onChange={(event) =>
                        change('copy', {
                          ...settings.copy,
                          [language]: {
                            heading: settings.copy[language]?.heading ?? '',
                            subheading: event.target.value,
                          },
                        })
                      }
                    />
                  </label>
                </div>
                <p className="form-guidance">
                  Leave welcome text blank to use the design's wording. Custom text is used only for
                  the language you select.
                </p>
              </div>
            </fieldset>
          </div>
          <aside
            className="guest-design-preview-area"
            id={studio ? 'guest-ordering-preview' : undefined}
          >
            <p className="form-guidance">Unsaved preview · {preset.name}</p>
            <div
              className="guest-design-preview"
              dir={textDirection(language)}
              data-design={shown.design}
              data-density={shown.density}
              data-fit={shown.imageFit}
              data-aspect={shown.imageAspect}
              style={
                {
                  '--preview-brand': primary,
                  '--preview-on': foreground,
                  '--preview-surface': surface,
                } as CSSProperties
              }
            >
              <header>
                <span>{property.name}</span>
                <small>{scope ? 'Outlet design' : 'Hotel default'}</small>
              </header>
              <LanguagePicker
                design={shown.languageSwitcher}
                language={language}
                languages={Array.from(new Set<LanguageTag>([language, 'en', 'pcm', 'ar']))}
                onChange={setLanguage}
              />
              <div className="guest-design-preview-copy">
                <h3>{copy?.heading || preset.heading}</h3>
                <p>{copy?.subheading || preset.subheading}</p>
              </div>
              {shown.showSearch ? (
                <div className="guest-design-preview-search">Search the menu</div>
              ) : null}
              <div className="guest-design-preview-items">
                {previewItems.map((item) => (
                  <article key={item.id}>
                    <div className="guest-design-preview-photo">
                      <span>Photo unavailable</span>
                      {item.imageUrl ? (
                        <img
                          key={item.imageUrl}
                          src={item.imageUrl}
                          alt=""
                          onError={(event) => {
                            event.currentTarget.hidden = true;
                          }}
                        />
                      ) : null}
                    </div>
                    <span>{item.baseNameI18n[language] ?? item.baseNameI18n.en ?? item.sku}</span>
                  </article>
                ))}
                {!previewItems.length ? (
                  <p>Add dishes and their photos to preview your menu.</p>
                ) : null}
              </div>
              <div className="guest-design-preview-basket">Your order</div>
            </div>
            <p className="form-guidance">
              This preview uses your catalog photos. The full guest page keeps live menu prices,
              availability, modifiers and checkout.
            </p>
          </aside>
        </div>
        {dirty && property.updatedAt !== revision ? (
          <p className="form-error" role="alert">
            Hotel settings changed while you were editing. Reload the saved design before applying
            your changes.
          </p>
        ) : null}
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="form-notice" role="status">
            {notice}
          </p>
        ) : null}
        <div className="guest-design-actions">
          <button type="submit" disabled={pending || !dirty || property.updatedAt !== revision}>
            {pending ? 'Saving…' : 'Apply guest design'}
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={pending}
            onClick={() => void reload()}
          >
            Reload saved design
          </button>
        </div>
      </form>
    </section>
  );
}
