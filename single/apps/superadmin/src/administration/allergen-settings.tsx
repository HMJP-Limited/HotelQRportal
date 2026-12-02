import { useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CircleHelp,
  ClipboardCheck,
  ListChecks,
  LockKeyhole,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  AllergenTagSchema,
  EU14_ALLERGENS,
  US9_ALLERGENS,
  UpdateAllergenPolicySchema,
  type AllergenTag,
  type AllergenStandard,
} from '@hotelqr/contracts';
import type { Property } from './types.js';
import { useWorkspace } from './context.js';
import { usePolicyEditor } from './policy-editor.js';
import { PolicyCard, PolicyConflict, PolicyForm, PolicySaveBar, PolicyScope } from './policy-ui.js';
import { AdminDialog } from './dialog.js';

type Policy = { enabled: boolean; standard: AllergenStandard; tags: AllergenTag[] };
export const allergenLabels: Record<AllergenTag, string> = {
  gluten: 'Gluten',
  crustaceans: 'Crustaceans',
  eggs: 'Eggs',
  fish: 'Fish',
  peanuts: 'Peanuts',
  soybeans: 'Soybeans',
  milk: 'Milk',
  tree_nuts: 'Tree nuts',
  celery: 'Celery',
  mustard: 'Mustard',
  sesame: 'Sesame',
  sulphites: 'Sulphites',
  lupin: 'Lupin',
  molluscs: 'Molluscs',
  wheat: 'Wheat',
};
const standards = {
  eu14: { title: 'EU-14', description: 'Complete preset · 14 allergens', icon: ShieldCheck },
  us9: { title: 'US-9', description: 'Complete preset · 9 allergens', icon: ClipboardCheck },
  custom: {
    title: 'Other / custom',
    description: 'A reviewed selection for this hotel',
    icon: SlidersHorizontal,
  },
} as const;
const read = (property: Property): Policy => ({
  enabled: property.allergensEnabled !== false,
  standard: property.allergenStandard,
  tags: [...property.allergenTags],
});
const equal = (a: Policy, b: Policy) =>
  a.enabled === b.enabled &&
  a.standard === b.standard &&
  a.tags.length === b.tags.length &&
  a.tags.every((tag) => b.tags.includes(tag));
const patch = (result: unknown, submitted: Policy): Partial<Property> => {
  const parsed = result && typeof result === 'object' ? (result as Partial<Property>) : {};
  return {
    allergensEnabled: parsed.allergensEnabled ?? submitted.enabled,
    allergenStandard: parsed.allergenStandard ?? submitted.standard,
    allergenTags: parsed.allergenTags ?? submitted.tags,
  };
};
export function AllergenSettings() {
  const { currentProperty } = useWorkspace();
  const editor = usePolicyEditor({ read, equal, patch, endpoint: 'allergen-policy' });
  const { draft, busy } = editor;
  const [query, setQuery] = useState('');
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [validation, setValidation] = useState('');
  const [help, setHelp] = useState(false);
  const remembered = useRef<AllergenTag[] | null>(draft.standard === 'custom' ? draft.tags : null);
  const errorRef = useRef<HTMLDivElement>(null);
  const saved = read(currentProperty);
  const visible = AllergenTagSchema.options.filter(
    (tag) =>
      allergenLabels[tag].toLowerCase().includes(query.trim().toLowerCase()) &&
      (!selectedOnly || draft.tags.includes(tag)),
  );
  const added = draft.tags.filter((tag) => !editor.base.tags.includes(tag));
  const removed = editor.base.tags.filter((tag) => !draft.tags.includes(tag));
  function reset() {
    editor.reset();
    setValidation('');
    remembered.current = saved.standard === 'custom' ? saved.tags : null;
  }
  function select(standard: AllergenStandard) {
    if (draft.standard === 'custom') remembered.current = draft.tags;
    editor.change({
      ...draft,
      standard,
      tags:
        standard === 'eu14'
          ? [...EU14_ALLERGENS]
          : standard === 'us9'
            ? [...US9_ALLERGENS]
            : (remembered.current ?? [...draft.tags]),
    });
    setValidation('');
  }
  function changeTags(tags: AllergenTag[]) {
    editor.change({ ...draft, tags });
    setValidation('');
  }
  function save() {
    const checked = UpdateAllergenPolicySchema.safeParse(draft);
    if (!checked.success) {
      setValidation(
        'Select at least one allergen for a custom policy. Presets must keep their complete set.',
      );
      requestAnimationFrame(() => errorRef.current?.focus());
      return;
    }
    void editor.submit(checked.data);
  }
  return (
    <div className="policy-settings allergen-settings">
      <PolicyScope name={currentProperty.name}>
        <button className="policy-text-button" type="button" onClick={() => setHelp(true)}>
          <CircleHelp aria-hidden="true" />
          About allergen policies
        </button>
      </PolicyScope>
      <div className="policy-overview">
        <section className="policy-hero">
          <span className="policy-hero-icon">
            <ShieldCheck aria-hidden="true" />
          </span>
          <div>
            <span className="policy-eyebrow">SAVED STANDARD</span>
            <h2>{standards[saved.standard].title}</h2>
            <p>
              {saved.standard === 'custom'
                ? 'Hotel-defined allergen selection'
                : 'Complete preset · selection locked'}
            </p>
          </div>
          <span className="policy-badge">
            {saved.enabled ? 'Feature enabled' : 'Feature disabled'}
          </span>
        </section>
        <section className="policy-stat">
          <ListChecks aria-hidden="true" />
          <span>Supported allergen tags</span>
          <strong>{AllergenTagSchema.options.length}</strong>
          <p>Used across dishes and modifier options</p>
        </section>
      </div>
      <PolicyForm
        label="Allergen policy"
        submit={(event) => {
          event.preventDefault();
          save();
        }}
        footer={
          <PolicySaveBar
            {...editor}
            reset={reset}
            label="Save allergen policy"
            detail={
              editor.dirty
                ? `${added.length} added · ${removed.length} removed${editor.base.standard !== draft.standard ? ' · standard changed' : ''}`
                : 'Saved policy applies across this hotel.'
            }
          />
        }
      >
        {editor.conflict && <PolicyConflict reset={reset} busy={busy} />}
        {validation && (
          <div className="policy-feedback policy-error" role="alert" tabIndex={-1} ref={errorRef}>
            <AlertCircle aria-hidden="true" />
            <div>
              <strong>Check your allergen selection</strong>
              <p>{validation}</p>
              <button
                type="button"
                className="policy-text-button"
                onClick={() => document.getElementById('allergen-selection')?.focus()}
              >
                Review allergen selection
              </button>
            </div>
          </div>
        )}
        <fieldset className="policy-fields" disabled={busy}>
          <section className="policy-card">
            <label className="policy-check">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(event) =>
                  editor.change({ ...draft, enabled: event.currentTarget.checked })
                }
              />
              Enable the hotel allergen feature
            </label>
            <p>
              When disabled, guest allergen information, filtering, conflict checks, confirmations
              and allergy chat are disabled across this hotel. Saved allergen data and exclusions
              are retained for reactivation.
            </p>
          </section>
          <div className="policy-layout">
            <div className="policy-sections">
              <PolicyCard
                title="Choose your standard"
                description="Use the standard approved for your property."
                icon={ShieldCheck}
              >
                <fieldset className="policy-standard-options">
                  <legend className="policy-sr-only">Jurisdictional allergen standard</legend>
                  {(Object.keys(standards) as AllergenStandard[]).map((standard) => {
                    const option = standards[standard];
                    const Icon = option.icon;
                    return (
                      <label
                        key={standard}
                        className={`policy-standard-option${draft.standard === standard ? ' is-selected' : ''}`}
                      >
                        <input
                          type="radio"
                          name="allergenStandard"
                          value={standard}
                          checked={draft.standard === standard}
                          onChange={() => select(standard)}
                        />
                        <Icon aria-hidden="true" />
                        <span>
                          <strong>{option.title}</strong>
                          <small>{option.description}</small>
                        </span>
                      </label>
                    );
                  })}
                </fieldset>
                <p className="policy-inline-note">
                  <LockKeyhole aria-hidden="true" />
                  <span>
                    Preset selections stay complete and locked. Custom policies let you select from
                    the supported tags.
                  </span>
                </p>
              </PolicyCard>
              <PolicyCard
                title="Structured allergens"
                description={`${draft.tags.length} of ${AllergenTagSchema.options.length} included in your draft policy.`}
                icon={ListChecks}
                actions={
                  <span className="policy-badge">
                    {draft.standard === 'custom' ? 'Editable selection' : 'Preset locked'}
                  </span>
                }
              >
                <div className="allergen-toolbar">
                  <label className="policy-search">
                    <Search aria-hidden="true" />
                    <input
                      type="search"
                      aria-label="Find an allergen"
                      placeholder="Find an allergen…"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className={`policy-filter${selectedOnly ? ' is-active' : ''}`}
                    aria-pressed={selectedOnly}
                    onClick={() => setSelectedOnly(!selectedOnly)}
                  >
                    Included only <span>{draft.tags.length}</span>
                  </button>
                </div>
                {draft.standard === 'custom' && (
                  <div className="policy-selection-actions">
                    <span>Choose the tags available for menu labelling.</span>
                    <button
                      type="button"
                      className="policy-text-button"
                      onClick={() => changeTags([...AllergenTagSchema.options])}
                      disabled={draft.tags.length === AllergenTagSchema.options.length}
                    >
                      Select all
                    </button>
                    <button
                      type="button"
                      className="policy-text-button"
                      onClick={() => changeTags([])}
                      disabled={!draft.tags.length}
                    >
                      Clear selection
                    </button>
                  </div>
                )}
                <fieldset
                  id="allergen-selection"
                  tabIndex={-1}
                  className="allergen-grid"
                  aria-describedby="allergen-selection-help"
                  aria-invalid={Boolean(validation)}
                >
                  <legend className="policy-sr-only">Required structured allergens</legend>
                  {visible.map((tag) => (
                    <label
                      key={tag}
                      className={`allergen-option${draft.tags.includes(tag) ? ' is-included' : ''}`}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Include ${allergenLabels[tag]}`}
                        checked={draft.tags.includes(tag)}
                        disabled={busy || draft.standard !== 'custom'}
                        onChange={(event) =>
                          changeTags(
                            event.target.checked
                              ? [...draft.tags, tag]
                              : draft.tags.filter((value) => value !== tag),
                          )
                        }
                      />
                      <span>
                        <strong>{allergenLabels[tag]}</strong>
                        <small>
                          {draft.tags.includes(tag) ? 'Included in policy' : 'Not included'}
                        </small>
                      </span>
                      {draft.tags.includes(tag) && <Check aria-hidden="true" />}
                    </label>
                  ))}
                </fieldset>
                {!visible.length && (
                  <div className="policy-empty">
                    <Search aria-hidden="true" />
                    <h3>No allergens match</h3>
                    <p>Try another name or show all supported tags.</p>
                    <button
                      type="button"
                      className="policy-secondary"
                      onClick={() => {
                        setQuery('');
                        setSelectedOnly(false);
                      }}
                    >
                      Clear filters
                    </button>
                  </div>
                )}
                <p className="policy-field-help" id="allergen-selection-help">
                  These are the tags your menus can use. A tag not included here does not mean a
                  dish is free of that allergen.
                </p>
              </PolicyCard>
            </div>
            <aside className="policy-aside" aria-label="Saved allergen policy and menu guidance">
              <section className="policy-saved-card">
                <span className="policy-eyebrow">CURRENTLY SAVED</span>
                <h2>{standards[saved.standard].title}</h2>
                <p>
                  {saved.tags.length} structured{' '}
                  {saved.tags.length === 1 ? 'allergen' : 'allergens'} saved · feature{' '}
                  {saved.enabled ? 'enabled' : 'disabled'}
                </p>
                <div className="policy-chips">
                  {saved.tags.map((tag) => (
                    <span key={tag}>{allergenLabels[tag]}</span>
                  ))}
                </div>
                <p className="policy-aside-note">
                  This summary shows saved values. Your draft applies when you save.
                </p>
              </section>
              <section className="policy-guidance">
                <span className="policy-eyebrow">MENU CONSISTENCY</span>
                <h2>Keep every dish in step.</h2>
                <ul>
                  <li>
                    <Check aria-hidden="true" />
                    <span>Applies to dishes and modifier options across this hotel.</span>
                  </li>
                  <li>
                    <Check aria-hidden="true" />
                    <span>Saving does not automatically add or remove tags on dishes.</span>
                  </li>
                  <li>
                    <Check aria-hidden="true" />
                    <span>
                      The server rejects a policy that excludes tags still used by menu items.
                    </span>
                  </li>
                </ul>
                <p>
                  If a save lists item SKUs, review those items and their modifier options before
                  changing the policy.
                </p>
              </section>
            </aside>
          </div>
        </fieldset>
        {editor.dirty && (added.length > 0 || removed.length > 0) && (
          <details className="policy-change-review">
            <summary>Review allergen changes</summary>
            <div>
              {added.length > 0 && (
                <p>
                  <strong>Include:</strong> {added.map((tag) => allergenLabels[tag]).join(', ')}
                </p>
              )}
              {removed.length > 0 && (
                <p>
                  <strong>Remove from policy:</strong>{' '}
                  {removed.map((tag) => allergenLabels[tag]).join(', ')}
                </p>
              )}
            </div>
          </details>
        )}
      </PolicyForm>
      {help && (
        <AdminDialog title="About allergen policies" close={() => setHelp(false)}>
          <div className="policy-dialog-body">
            <section>
              <h3>Complete presets</h3>
              <p>
                EU-14 includes the platform’s 14-tag preset. US-9 includes its nine-tag preset.
                Preset checkboxes are locked so the selected set stays complete.
              </p>
            </section>
            <section>
              <h3>Custom selection</h3>
              <p>
                Other / custom lets you choose one or more of the 15 supported tags. Use the policy
                reviewed for your property.
              </p>
            </section>
            <section>
              <h3>Menu changes are checked</h3>
              <p>
                Existing dish and modifier tags must fit the policy. If they do not, the save
                returns the affected item SKUs for review.
              </p>
            </section>
            <button type="button" onClick={() => setHelp(false)}>
              <X aria-hidden="true" />
              Close guide
            </button>
          </div>
        </AdminDialog>
      )}
    </div>
  );
}
