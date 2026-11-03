import type { LanguageTag } from '@hotelqr/contracts';
import { guestCopy } from '../lib/guest-copy';

export function MenuPhotoCredits({ language }: { language: LanguageTag }) {
  const copy = guestCopy(language);
  return (
    <p className="menu-photo-note">
      {copy.referencePhotos} · <a href="/api/v1/catalog/images/credits">{copy.photoCredits}</a>
    </p>
  );
}
