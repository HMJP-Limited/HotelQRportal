'use client';

import { useEffect } from 'react';
import type { AllergenTag, DietaryTag } from '@hotelqr/contracts';
import { guestClient } from '../lib/guest-client';

export function PreferenceSync({
  allergens,
  dietary,
}: {
  allergens: AllergenTag[];
  dietary: DietaryTag[];
}) {
  const allergenKey = allergens.join(',');
  const dietaryKey = dietary.join(',');
  useEffect(() => {
    void guestClient('session/preferences', {
      method: 'PATCH',
      body: JSON.stringify({ allergenExclusions: allergens, dietaryRequirements: dietary }),
    });
  }, [allergenKey, dietaryKey]);
  return null;
}
