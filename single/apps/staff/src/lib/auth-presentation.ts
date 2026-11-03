import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  SsoStatusSchema,
  StaffAuthThemeSchema,
  STAFF_AUTH_THEMES,
  type StaffAuthTheme,
} from '@hotelqr/contracts';

export type AuthDesign =
  'aura' | 'scan' | 'prompt' | 'workspace' | (typeof STAFF_AUTH_THEMES)[number]['id'];
export const isAuthDesign = (theme: StaffAuthTheme): theme is AuthDesign =>
  theme === 'aura' ||
  theme === 'scan' ||
  theme === 'prompt' ||
  theme === 'workspace' ||
  STAFF_AUTH_THEMES.some((item) => item.id === theme);
export function previewAuthTheme(): StaffAuthTheme | null {
  const value = new URLSearchParams(window.location.search).get('theme');
  const parsed = StaffAuthThemeSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function useAuthPresentation() {
  const [preview] = useState(previewAuthTheme);
  const query = useQuery({
    queryKey: ['staff-public-auth-presentation'],
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/v1/auth/sso/status', { cache: 'no-store', signal });
      if (!response.ok) throw new Error('Sign-in options could not be loaded');
      return SsoStatusSchema.parse(await response.json());
    },
    staleTime: 0,
    retry: 1,
    refetchOnWindowFocus: false,
    refetchOnMount: 'always',
  });
  return {
    ...query,
    theme: preview ?? query.data?.theme ?? 'aura',
    hotelName: query.data?.hotelName ?? 'HotelQR',
    preview: Boolean(preview),
  };
}
