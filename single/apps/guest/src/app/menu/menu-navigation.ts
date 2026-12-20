import {
  AllergenTagSchema,
  DietaryTagSchema,
  GuestMenuSectionSchema,
  type GuestMenuSection,
  type GuestPresentation,
  type MenuResponse,
} from '@hotelqr/contracts';

export type MenuQuery = {
  lang?: string;
  filter?: string | string[];
  dietary?: string | string[];
  q?: string;
  category?: string;
  menu?: string;
};

function validList<T extends string>(
  value: string | string[] | undefined,
  schema: { safeParse: (input: unknown) => { success: boolean; data?: T } },
) {
  return [
    ...new Set(
      (Array.isArray(value) ? value : [value ?? ''])
        .flatMap((entry) => entry.split(','))
        .flatMap((entry) => {
          const parsed = schema.safeParse(entry.trim());
          return parsed.success && parsed.data ? [parsed.data] : [];
        }),
    ),
  ];
}

export function readMenuQuery(params: MenuQuery, allergensEnabled: boolean) {
  return {
    allergens: allergensEnabled ? validList(params.filter, AllergenTagSchema) : [],
    dietary: validList(params.dietary, DietaryTagSchema),
    query: typeof params.q === 'string' ? params.q.slice(0, 100) : '',
    category: typeof params.category === 'string' ? params.category.slice(0, 36) : 'all',
    section: GuestMenuSectionSchema.safeParse(params.menu).data,
  };
}

export function menuFilterHref(
  language: string,
  allergens: string[],
  dietary: string[],
  query = '',
  category = 'all',
  section?: GuestMenuSection,
) {
  const params = new URLSearchParams({ lang: language });
  if (section) params.set('menu', section);
  if (allergens.length) params.set('filter', allergens.join(','));
  if (dietary.length) params.set('dietary', dietary.join(','));
  if (query) params.set('q', query);
  if (category && category !== 'all') params.set('category', category);
  return `/menu?${params}`;
}

export function menuItemHref(id: string, menuHref: string) {
  return `/menu/item/${encodeURIComponent(id)}${menuHref.slice('/menu'.length)}`;
}

export function menuCartHref(menuHref: string, lineId?: string, edit = true) {
  const query = new URLSearchParams(menuHref.slice('/menu'.length));
  if (lineId && edit) query.set('edit', lineId);
  return `/cart?${query}${lineId ? '#cart-line-' + encodeURIComponent(lineId) : ''}`;
}

export function itemsInMenu(menu: MenuResponse, section: GuestMenuSection) {
  return menu.items.filter((item) => (item.menuSection ?? 'food') === section);
}

export function availableMenus(menu: MenuResponse) {
  return GuestMenuSectionSchema.options.filter((section) =>
    menu.availableMenuSections
      ? menu.availableMenuSections.includes(section)
      : itemsInMenu(menu, section).length > 0,
  );
}

export function initialMenu(
  menu: MenuResponse,
  presentation: GuestPresentation,
  requested: string | null,
  category?: string | null,
): GuestMenuSection {
  const available = availableMenus(menu);
  const selected = GuestMenuSectionSchema.safeParse(requested).data;
  if (selected && available.includes(selected)) return selected;

  if (!selected && category) {
    const categorySection = menu.items.find((item) => item.category?.id === category)?.menuSection;
    if (categorySection && available.includes(categorySection)) return categorySection;
  }

  const preferred =
    presentation.defaultMenu === 'auto'
      ? menu.outletType === 'lobby_bar' || menu.outletType === 'pool_bar'
        ? 'drinks'
        : 'food'
      : presentation.defaultMenu;
  return available.includes(preferred) ? preferred : (available[0] ?? preferred);
}
