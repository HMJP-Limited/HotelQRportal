import { cache } from 'react';
import { cookies } from 'next/headers';
import { GuestPropertyContextSchema } from '@hotelqr/contracts';
import { guestApi } from './api';

export const guestBrandContext = cache(async () => {
  const sid = (await cookies()).get('sid')?.value;
  if (!sid) return null;
  try {
    const parsed = GuestPropertyContextSchema.safeParse(
      await guestApi<unknown>('/session/context', sid),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
});
