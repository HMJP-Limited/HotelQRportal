import type { LanguageTag } from '@hotelqr/contracts';

const english = {
  menu: 'Menu',
  orderPaused: 'Ordering is paused',
  menuStillAvailable: 'You can still browse the menu.',
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  late_night: 'Late night',
  all_day: 'All day',
  dietaryPreferences: 'Dietary preferences',
  excludeAllergens: 'Exclude allergens',
  applyFilters: 'Apply filters',
  clear: 'Clear',
  featured: 'Featured',
  promotion: 'Special offer',
  youMayAlsoLike: 'You may also like',
  upsell: 'Upgrade',
  cross_sell: 'Pairs well',
  allergens: 'Allergens',
  dietary: 'Dietary',
  noItems: 'No dishes match these filters in the current daypart.',
  viewDetails: 'View details',
  backToMenu: 'Back to menu',
  options: 'Options',
  unavailable: 'Currently unavailable',
  scanAgain: 'Please scan a hotel QR code to start.',
  bookAnotherStay: 'Book another stay',
  bookingHandoff: "Continue securely to the hotel's reservation system.",
};

const pidgin: typeof english = {
  menu: 'Food menu',
  orderPaused: 'Order stop small',
  menuStillAvailable: 'You fit still check wetin dey menu.',
  breakfast: 'Morning food',
  lunch: 'Afternoon food',
  dinner: 'Evening food',
  late_night: 'Night food',
  all_day: 'All day',
  dietaryPreferences: 'Food wey suit you',
  excludeAllergens: 'Remove food wey fit worry you',
  applyFilters: 'Show am',
  clear: 'Clear am',
  featured: 'Special',
  promotion: 'Special price',
  youMayAlsoLike: 'You fit like these ones too',
  upsell: 'Better option',
  cross_sell: 'E go well together',
  allergens: 'Things wey fit cause allergy',
  dietary: 'Food type',
  noItems: 'No food match this choice for now.',
  viewDetails: 'See details',
  backToMenu: 'Go back to menu',
  options: 'Choices',
  unavailable: 'E no dey available now',
  scanAgain: 'Abeg scan hotel QR code to start.',
  bookAnotherStay: 'Book another stay',
  bookingHandoff: 'Continue go hotel booking system make you book am well.',
};

export type GuestCopy = typeof english;

export function guestCopy(language: LanguageTag): GuestCopy {
  return language === 'pcm' ? pidgin : english;
}
