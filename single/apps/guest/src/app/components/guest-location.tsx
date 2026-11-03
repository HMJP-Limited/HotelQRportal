import type { GuestPropertyContext, LanguageTag } from '@hotelqr/contracts';
import { guestCopy } from '../lib/guest-copy';

export function GuestLocation({
  context,
  language,
}: {
  context: GuestPropertyContext;
  language?: LanguageTag;
}) {
  if (!context.location) return null;
  const copy = guestCopy(language ?? (context.locale as LanguageTag));
  const label =
    context.location.type === 'room'
      ? `${copy.room} ${context.location.label}`
      : context.location.type === 'table'
        ? `${copy.table} ${context.location.label}`
        : context.location.label;
  return (
    <p className="guest-location">
      <span aria-hidden="true">⌖</span>
      <span>
        {copy.orderingFrom} <strong>{label}</strong>
      </span>
    </p>
  );
}
