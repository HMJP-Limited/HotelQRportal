'use client';

import { useEffect, useState } from 'react';
import type { AllergenTag, DietaryTag } from '@hotelqr/contracts';
import { guestClient } from '../lib/guest-client';

export function PreferenceSync({
  allergens,
  dietary,
}: {
  allergens: AllergenTag[];
  dietary: DietaryTag[];
}) {
  const [error, setError] = useState(''),
    [retry, setRetry] = useState(0);
  const allergenKey = allergens.join(',');
  const dietaryKey = dietary.join(',');
  useEffect(() => {
    let active = true;
    setError('');
    void guestClient('session/preferences', {
      method: 'PATCH',
      keepalive: true,
      body: JSON.stringify({ allergenExclusions: allergens, dietaryRequirements: dietary }),
    }).catch(() => {
      if (active)
        setError('Your dietary preferences could not be saved. Please retry before ordering.');
    });
    return () => {
      active = false;
    };
  }, [allergenKey, dietaryKey, retry]);
  return error ? (
    <p role="alert" className="menu-preference-error">
      {error}
      <button type="button" onClick={() => setRetry((value) => value + 1)}>
        Retry
      </button>
    </p>
  ) : null;
}
