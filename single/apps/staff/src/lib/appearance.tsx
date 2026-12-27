import { useLayoutEffect, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  StaffPortalThemeSchema,
  staffPortalDesign,
  type StaffPortalTheme,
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

function applyAppearance(theme: StaffPortalTheme) {
  const forced = document.documentElement.dataset.deskMode;
  document.documentElement.dataset.posMode =
    forced ?? (theme === 'graphite_night' ? 'dark' : 'light');
  const design = staffPortalDesign(theme);
  const root = document.documentElement;
  root.dataset.staffTheme = theme;
  root.dataset.staffFamily = design.family;
  root.dataset.staffNavigation = design.navigation;
  root.dataset.staffLayout = design.layout;
}

export function initializeStaffAppearance() {
  const publicPage = ['/login', '/setup', '/activate', '/sso/callback'].includes(
    window.location.pathname,
  );
  applyAppearance(
    (!publicPage && cachedAppearance(currentUser()?.id)?.theme) || 'slate_operations',
  );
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

export function StaffAppearanceSync({ override }: { override?: StaffPortalTheme }) {
  const queryClient = useQueryClient();
  const appearance = useStaffAppearance();
  const id = currentUser()?.id;
  useLayoutEffect(() => {
    const theme = appearance.data?.theme ?? 'slate_operations';
    applyAppearance(override ?? theme);
    if (id && appearance.data) {
      try {
        localStorage.setItem(cacheKey(id), theme);
      } catch {
        /* Storage is optional. */
      }
    }
  }, [appearance.data, id, override]);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (id && event.key === cacheKey(id))
        void queryClient.invalidateQueries({ queryKey: ['staff-appearance', id] });
    };
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('storage', sync);
    };
  }, [id, queryClient]);
  return appearance.isError ? (
    <p className="staff-theme-sync-notice" role="status">
      Theme settings could not be refreshed. Using the last available theme.{' '}
      <button onClick={() => void appearance.refetch()}>Retry</button>
    </p>
  ) : null;
}
