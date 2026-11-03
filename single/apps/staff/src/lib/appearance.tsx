import { useLayoutEffect, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  StaffPortalThemeSchema,
  UpdateStaffAppearanceSchema,
  type StaffAppearance,
} from '@hotelqr/contracts';
import { currentUser } from './auth.js';
import { api } from './api.js';

const cacheKey = (id: string) => `hotelqr.staff.appearance.${id}`;

function cachedAppearance(id?: string): StaffAppearance | undefined {
  if (!id) return undefined;
  try {
    const theme = StaffPortalThemeSchema.safeParse(localStorage.getItem(cacheKey(id)));
    return theme.success ? { theme: theme.data } : undefined;
  } catch {
    return undefined;
  }
}

export function initializeStaffAppearance() {
  const publicPage = ['/login', '/setup', '/activate', '/sso/callback'].includes(
    window.location.pathname,
  );
  document.documentElement.dataset.staffTheme =
    (!publicPage && cachedAppearance(currentUser()?.id)?.theme) || 'slate_operations';
}

export function useStaffAppearance() {
  const id = currentUser()?.id;
  return useQuery({
    queryKey: ['staff-appearance', id],
    queryFn: async ({ signal }) =>
      UpdateStaffAppearanceSchema.parse(await api('/api/v1/staff/appearance', { signal })),
    enabled: Boolean(id),
    initialData: () => cachedAppearance(id),
    initialDataUpdatedAt: 0,
    staleTime: 0,
    retry: 1,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
}

export function StaffAppearanceSync() {
  const queryClient = useQueryClient();
  const appearance = useStaffAppearance();
  const id = currentUser()?.id;
  useLayoutEffect(() => {
    const theme = appearance.data?.theme ?? 'slate_operations';
    document.documentElement.dataset.staffTheme = theme;
    if (id && appearance.data) {
      try {
        localStorage.setItem(cacheKey(id), theme);
      } catch {
        /* Storage is optional. */
      }
    }
  }, [appearance.data, id]);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (id && event.key === cacheKey(id))
        void queryClient.invalidateQueries({ queryKey: ['staff-appearance', id] });
    };
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('storage', sync);
      document.documentElement.dataset.staffTheme = 'slate_operations';
    };
  }, [id, queryClient]);
  return appearance.isError ? (
    <p className="staff-theme-sync-notice" role="status">
      Theme settings could not be refreshed. Using the last available theme.{' '}
      <button onClick={() => void appearance.refetch()}>Retry</button>
    </p>
  ) : null;
}
