import { ProductCatalogue } from './catalogue.js';
import type { CatalogueGroup } from './catalogue-groups.js';
import { LanguageTagSchema } from '@hotelqr/contracts';
import { useWorkspace } from './context.js';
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
  const { mutate, submit } = useWorkspace();
  return (
    <>
      <p>
        Save a reviewed translation for this dish. Existing versions remain in the translation
        history.
      </p>
      <form
        className="catalog-form"
        onSubmit={submit((form) =>
          mutate.mutate({
            path: `/api/v1/admin/menu-items/${item.id}/translations`,
            body: {
              language: form.get('language'),
              name: form.get('name'),
              description: form.get('description') || undefined,
              allergenDisclosure: form.get('allergenDisclosure') || undefined,
              status: 'approved',
            },
          }),
        )}
      >
        <label>
          Language
          <select name="language">
            {LanguageTagSchema.options.map((language) => (
              <option key={language} value={language}>
                {language}
              </option>
            ))}
          </select>
        </label>
        <label>
          Translated name
          <input name="name" required />
        </label>
        <label className="span-2">
          Translated description
          <textarea name="description" rows={3} />
        </label>
        <label className="span-2">
          Reviewed allergen wording
          <textarea name="allergenDisclosure" rows={2} />
        </label>
        <button disabled={mutate.isPending}>Save translation</button>
      </form>
    </>
  );
}
