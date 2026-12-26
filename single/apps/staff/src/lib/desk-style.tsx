import {
  defaultDeskPolicy,
  DeskPolicySchema,
  deskColours,
  type DeskPolicy,
  type DeskTheme,
  type typeSections,
} from '@hotelqr/contracts';
import { useQuery } from '@tanstack/react-query';
import { useLayoutEffect } from 'react';
import { api } from './api.js';
import { pos } from '../desktop/bridge.js';
import { type StaffIdentity } from './auth.js';

const defaults = defaultDeskPolicy();
type Section = keyof typeof typeSections;
type Settings = { policy: DeskPolicy; supervisor: boolean };
export function useDeskPolicy(userId: string, property: string) {
  const key = 'hotelqr.style.policy.' + property + '.' + userId;
  const query = useQuery({
    queryKey: ['display-policy', property, userId],
    enabled: !!property && !pos?.practice,
    queryFn: async ({ signal }) => {
      const result = await api<Settings>(
        '/api/v1/staff/appearance/policy/' + property + '?groups=1',
        {
          signal,
          cache: 'no-store',
        },
      );
      const data = {
        policy: DeskPolicySchema.parse(result.policy),
        supervisor: result.supervisor === true,
      };
      try {
        localStorage.setItem(key, JSON.stringify(data));
      } catch {
        /* Storage is optional. */
      }
      return data;
    },
    initialData: () => {
      try {
        const data = JSON.parse(localStorage.getItem(key) ?? 'null');
        if (data)
          return {
            policy: DeskPolicySchema.parse(data.policy),
            supervisor: data.supervisor === true,
          };
      } catch {
        /* Invalid device cache. */
      }
      return undefined;
    },
    initialDataUpdatedAt: 0,
    refetchInterval: 45000,
    refetchOnWindowFocus: 'always',
    retry: 1,
  });
  return query.data ?? { policy: defaults, supervisor: false };
}
function caption(colour: string, text: string) {
  if (pos?.windowOverlay && typeof pos.captionColours === 'function')
    void Promise.resolve(pos.captionColours(colour, text)).catch(() => undefined);
}
export function DeskStyle({
  user,
  property,
  id,
  settings,
  section,
}: {
  user: StaffIdentity;
  property: string;
  id: DeskTheme;
  settings: Settings;
  section?: Section;
}) {
  const { policy, supervisor } = settings;
  const role =
    section ?? user.roles.find((r) => r.propertyId === property)?.role ?? user.roles[0]?.role;
  const group = (supervisor && role === 'manager' ? 'supervisor' : role) as Section;
  const font = policy.sections[group] ?? policy.typography;
  const { mode, header, palette, menu, density } = policy.themes[id];
  useLayoutEffect(() => {
    const root = document.documentElement;
    const before = root.dataset.posMode;
    const c = deskColours({ mode, header, palette, menu, density, allow: [] }, !!pos);
    const props = { ...c };
    Object.assign(root.dataset, {
      deskStyle: id,
      deskFont: font,
      deskHeader: header,
      deskPalette: palette,
      deskDensity: density,
      deskMode: mode,
      posMode: mode,
    });
    for (const [k, v] of Object.entries(props)) root.style.setProperty('--desk-' + k, v);
    caption(c.menu, c.menuText);
    return () => {
      for (const k of [
        'deskStyle',
        'deskFont',
        'deskHeader',
        'deskPalette',
        'deskDensity',
        'deskMode',
      ])
        delete root.dataset[k];
      for (const k of Object.keys(props)) root.style.removeProperty('--desk-' + k);
      if (before) root.dataset.posMode = before;
      else delete root.dataset.posMode;
      caption('#123c31', '#edf6ee');
    };
  }, [id, mode, header, palette, menu, density, font]);
  return null;
}
