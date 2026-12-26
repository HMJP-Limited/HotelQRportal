import { useLayoutEffect, useEffect, useSyncExternalStore } from 'react';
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

// Terminal preferences live outside the signed-in staff session.
const modeKey = () => window.hotelPOS?'hotelqr.pos.display-mode.v1':'hotelqr.web.display-mode.'+(currentUser()?.id??'public');
const modeEvent = 'hotelqr-display-mode';
let portalTheme: StaffPortalTheme = 'slate_operations';
function savedMode() {
  if (typeof window === 'undefined') return;
  try {
    const v = localStorage.getItem(modeKey());
    if (v === 'dark' || v === 'light') return v;
  } catch {
    /* Session only. */
  }
}
let preference: ReturnType<typeof savedMode> = savedMode();
const subscribe = (notify: () => void) => {
  window.addEventListener(modeEvent, notify);
  return () => window.removeEventListener(modeEvent, notify);
};
export function useDisplayMode() {
  return useSyncExternalStore<ReturnType<typeof savedMode>>(subscribe, () => preference);
}
export function chooseDisplayMode(value: 'light' | 'dark') {
  preference = value;
  try {
    localStorage.setItem(modeKey(), value);
  } catch {
    /* Retain in memory when storage is unavailable. */
  }
  applyAppearance(portalTheme);
  window.dispatchEvent(new Event(modeEvent));
}
export function displayTheme(base: StaffPortalTheme, mode: ReturnType<typeof savedMode>) {
  return mode === 'dark'
    ? 'graphite_night'
    : mode === 'light' && base === 'graphite_night'
      ? 'heritage_desk'
      : base;
}
function applyAppearance(base: StaffPortalTheme) {
  portalTheme = base;
  const forced=document.documentElement.dataset.deskMode;
  const theme = forced ? base : displayTheme(base, preference);
  document.documentElement.dataset.posMode = forced ?? (theme === 'graphite_night' ? 'dark' : 'light');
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

export function StaffAppearanceSync() {
  const queryClient = useQueryClient();
  const appearance = useStaffAppearance();
  const id = currentUser()?.id;
  useLayoutEffect(() => {
    const theme = appearance.data?.theme ?? 'slate_operations';
    applyAppearance(theme);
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
    };
  }, [id, queryClient]);
  return appearance.isError ? (
    <p className="staff-theme-sync-notice" role="status">
      Theme settings could not be refreshed. Using the last available theme.{' '}
      <button onClick={() => void appearance.refetch()}>Retry</button>
    </p>
  ) : null;
}
