import { useState } from 'react';
import { ProductCatalogue } from './catalogue.js';
import type { CatalogueGroup } from './catalogue-groups.js';
import { LanguageTagSchema, CreateMenuItemTranslationSchema } from '@hotelqr/contracts';
import { useWorkspace } from './context.js';
import { useOnline } from '../operations/ui.js';
import type { MenuItem } from './types.js';
export { OutletsPage, DestinationsPage } from './locations.js';
export function DishesPage({ group = 'all' }: { group?: CatalogueGroup }) {
  return (
    <ProductCatalogue
      key={group}
      group={group}
      renderTranslation={(item) => <TranslationForm item={item} />}
    />
  );
}
function TranslationForm({ item }: { item: MenuItem }) {
  const { mutate, currentProperty } = useWorkspace(),
    online = useOnline();
  const [language, setLanguage] = useState<string>(LanguageTagSchema.options[0]),
    [drafts, setDrafts] = useState<
      Record<string, { name: string; description: string; allergenDisclosure: string }>
    >({}),
    [error, setError] = useState('');
  const history = [...(item.translations ?? [])].sort(
      (a, b) => a.language.localeCompare(b.language) || b.version - a.version,
    ),
    latest = history.find((t) => t.language === language);
  const draft = drafts[language] ?? {
    name: latest?.name ?? item.baseNameI18n[language] ?? '',
    description: latest?.description ?? item.baseDescI18n[language] ?? '',
    allergenDisclosure: latest?.allergenDisclosure ?? '',
  };
  function change(field: keyof typeof draft, value: string) {
    setDrafts((previous) => ({ ...previous, [language]: { ...draft, [field]: value } }));
    setError('');
  }
  return (
    <>
      <p className="dish-editor__intro">
        Save a reviewed translation for this product. Existing versions remain in its history.
        Language drafts are kept when you switch languages.
      </p>
      <form
        className="catalog-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (mutate.isPending || !online) return;
          setError('');
          const body = CreateMenuItemTranslationSchema.safeParse({
            language,
            ...draft,
            status: 'approved',
          });
          if (!body.success) {
            setError('Choose a supported language and enter a translated name.');
            return;
          }
          mutate.mutate({
            path: `/api/v1/admin/menu-items/${item.id}/translations`,
            body: body.data,
          });
        }}
      >
        <label>
          Language
          <select
            aria-label="Language"
            name="language"
            value={language}
            onChange={(event) => {
              setLanguage(event.target.value);
              setError('');
            }}
          >
            {LanguageTagSchema.options.map((language) => (
              <option key={language} value={language}>
                {language}
              </option>
            ))}
          </select>
        </label>
        <label>
          Translated name
          <input
            name="name"
            value={draft.name}
            onChange={(e) => change('name', e.target.value)}
            maxLength={200}
            required
          />
        </label>
        <label className="span-2">
          Translated description
          <textarea
            name="description"
            rows={3}
            value={draft.description}
            onChange={(e) => change('description', e.target.value)}
            maxLength={4000}
          />
        </label>
        {currentProperty.allergensEnabled !== false && (
          <label className="span-2">
            Reviewed allergen wording
            <textarea
              name="allergenDisclosure"
              rows={2}
              value={draft.allergenDisclosure}
              onChange={(e) => change('allergenDisclosure', e.target.value)}
              maxLength={4000}
            />
          </label>
        )}
        {error && (
          <p className="span-2 ops-feedback is-error" role="alert">
            {error}
          </p>
        )}
        <button disabled={mutate.isPending || !online}>Save translation</button>
      </form>
      <section className="catalogue-history">
        <h3>Translation history</h3>
        {history.length ? (
          <ul>
            {history.map((t) => (
              <li key={`${t.language}:${t.version}`}>
                <strong>
                  {t.language} · Version {t.version} · {t.status}
                </strong>
                {t.name && <span>{t.name}</span>}
                {t.description && <span>{t.description}</span>}
                {currentProperty.allergensEnabled !== false && t.allergenDisclosure && (
                  <span>Allergen wording: {t.allergenDisclosure}</span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="dish-editor__help">No saved translations yet.</p>
        )}
      </section>
    </>
  );
}
