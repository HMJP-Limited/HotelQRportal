import { cache } from 'react';
import { cookies } from 'next/headers';
import { guestPropertyContext } from './api';

export const guestBrandContext = cache(async () => {
  const sid = (await cookies()).get('sid')?.value;
  if (!sid) return null;
  try {
    return await guestPropertyContext(sid);
  } catch {
    return null;
  }
});
