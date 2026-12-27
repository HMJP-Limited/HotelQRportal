import { GUEST_DESIGNS } from '@hotelqr/contracts/guest-designs';
import type { GuestPresentation, MenuResponse } from '@hotelqr/contracts';
import { guestCopy } from './guest-copy';

export function guestWelcome(
  settings: GuestPresentation,
  menu: Pick<MenuResponse, 'language' | 'daypart'>,
) {
  const english = menu.language === 'en' || menu.language === 'en-NG';
  const custom =
    settings.copy[menu.language] ??
    (english ? (settings.copy.en ?? settings.copy['en-NG']) : undefined);
  const copy = guestCopy(menu.language);
  return {
    heading:
      custom?.heading ||
      (english
        ? settings.design === 'express'
          ? `${menu.daypart === 'all_day' ? 'Your menu' : copy[menu.daypart]}, delivered.`
          : GUEST_DESIGNS[settings.design].heading
        : copy.menu),
    subheading: custom?.subheading || (english ? GUEST_DESIGNS[settings.design].subheading : ''),
  };
}

export function featuredMenuItem(items: MenuResponse['items'], menuItemId: string | null) {
  const available = items.filter((item) => item.available);
  return (
    available.find((item) => item.menuItemId === menuItemId) ??
    available.find((item) => item.featured) ??
    available[0] ??
    items[0]
  );
}

export function searchMenu(items: MenuResponse['items'], query: string) {
  const normalise = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const wanted = normalise(query.trim());
  return wanted
    ? items.filter((item) =>
        normalise(`${item.name} ${item.description ?? ''} ${item.category?.name ?? ''}`).includes(
          wanted,
        ),
      )
    : items;
}
