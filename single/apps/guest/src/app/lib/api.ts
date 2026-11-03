import { cache } from 'react';
import { cookies } from 'next/headers';

export class GuestApiError extends Error {
  constructor(readonly status: number) {
    super(`Guest API returned ${status}`);
  }
}

export async function guestApi<T>(path: string, sessionId: string): Promise<T> {
  const apiOrigin = (process.env.API_URL ?? 'http://hotelqrportal:3001').replace(/\/$/, '');
  const response = await fetch(`${apiOrigin}/api/v1${path}`, {
    headers: { 'x-guest-session': sessionId },
    cache: 'no-store',
  });
  if (!response.ok) throw new GuestApiError(response.status);
  return response.json() as Promise<T>;
}

export const guestPropertyContext = cache(async (sessionId: string) => {
  const { GuestPropertyContextSchema, GuestDesignSchema, GuestPresentationSchema } =
    await import('@hotelqr/contracts');
  const context = GuestPropertyContextSchema.parse(await guestApi('/session/context', sessionId));
  const preview = GuestDesignSchema.safeParse(
    (await cookies()).get('hotelqr-design-preview')?.value,
  );
  if (preview.success)
    context.presentation = {
      ...GuestPresentationSchema.parse(context.presentation ?? {}),
      design: preview.data,
      colourMode: 'preset',
    };
  return context;
});
