export type CatalogueGroup = 'all' | 'red' | 'blue' | 'other' | 'services';
export const catalogueGroups = {
  all: {
    title: 'All Products',
    description: 'Manage products across every catalogue group.',
    to: '/management/dishes',
  },
  red: {
    title: 'Red Menu · Drinks & Wine',
    description: 'Manage drinks, wine, spirits and non-alcoholic beverages.',
    to: '/management/catalogue/red',
  },
  blue: {
    title: 'Blue Menu · Food & Meals',
    description: 'Manage food, snacks, sides and prepared meals.',
    to: '/management/catalogue/blue',
  },
  other: {
    title: 'Personal Care & Toiletries',
    description: 'Manage toiletries and personal care essentials sold by the hotel.',
    to: '/management/catalogue/other',
  },
  services: {
    title: 'Hotel Services',
    description:
      'Manage fresh towels, concierge and spa availability and prices by outlet. A zero price makes a service complimentary. Housekeeping, team assistance and bill requests are always complimentary.',
    to: '/management/catalogue/services',
  },
} as const;

export { productCatalogueGroup } from '@hotelqr/contracts';
