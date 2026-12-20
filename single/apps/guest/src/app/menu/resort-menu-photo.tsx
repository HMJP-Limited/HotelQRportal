'use client';

import type { GuestPresentation, MenuResponse } from '@hotelqr/contracts';
import { useSearchParams } from 'next/navigation';
import { GuestImage } from '../components/guest-image';
import { featuredMenuItem } from '../lib/guest-presentation';
import { initialMenu, itemsInMenu } from './menu-navigation';

export function ResortMenuPhoto({
  menu,
  presentation,
  unavailable,
}: {
  menu: MenuResponse;
  presentation: GuestPresentation;
  unavailable: string;
}) {
  const params = useSearchParams();
  const section = initialMenu(menu, presentation, params.get('menu'), params.get('category'));
  const item = featuredMenuItem(itemsInMenu(menu, section), presentation.featuredMenuItemId);
  if (!item?.imageUrl) return null;
  return (
    <GuestImage
      src={item.imageUrl}
      alt=""
      className="guest-resort-photo"
      unavailable={unavailable}
      loading="eager"
    />
  );
}
