import {
  defaultDeskPolicy,
  DeskPolicySchema,
  deskColours,
  styleFields,
  styleOptions,
  staffPalettes,
  type DeskPolicy,
  type DeskRule,
  type DeskTheme,
  type typeSections,
} from '@hotelqr/contracts';
import { useQuery } from '@tanstack/react-query';
import { Moon, Sun, SlidersHorizontal, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { pos } from '../desktop/bridge.js';
import { type StaffIdentity } from './auth.js';

const defaults = defaultDeskPolicy();
type Section = keyof typeof typeSections;
type Overrides = Partial<Omit<DeskRule, 'allow'>>;
type Settings = { policy: DeskPolicy; supervisor: boolean };
const labels = {
  palette: 'Colour palette',
  menu: 'Desktop menu',
  header: 'Header',
  mode: 'Display mode',
  density: 'Spacing',
};
export function useDeskPolicy(userId: string, property: string) {
  const key = 'hotelqr.style.policy.' + property + '.' + userId;
  const query = useQuery({
    queryKey: ['display-policy', property, userId],
    enabled: !!property && !pos?.practice,
    queryFn: async ({ signal }) => {
      const result = await api<Settings>('/api/v1/staff/appearance/policy/' + property, {
        signal,
        cache: 'no-store',
      });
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
function read(key: string): Overrides {
  try {
    const obj = JSON.parse(localStorage.getItem(key) ?? '{}');
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    return {};
  }
}
export function effectiveRule(rule: DeskRule, overrides: Overrides): DeskRule {
  const result = { ...rule };
  for (const field of rule.allow) {
    const value = overrides[field];
    if (value && (styleOptions[field] as readonly string[]).includes(value))
      Object.assign(result, { [field]: value });
  }
  return result;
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
  const key = ['hotelqr.style.v1', property, user.id, id].join('.');
  const [choice, update] = useState<{ key: string; data: Overrides }>();
  const [temporary, warn] = useState(false);
  const current = choice?.key === key ? choice.data : read(key);
  const base = policy.themes[id];
  const rule = effectiveRule(base, current);
  const { mode, header, palette, menu, density } = rule;
  const ref = useRef<HTMLDialogElement>(null);
  const allowed = styleFields.filter((f) => base.allow.includes(f) && (f !== 'menu' || pos));
  const other = allowed.filter((f) => f !== 'mode');
  const change = (next: Overrides) => {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      warn(false);
    } catch {
      warn(true);
    }
    update({ key, data: next });
  };
  useLayoutEffect(() => {
    const root = document.documentElement;
    const before = root.dataset.posMode;
    const c = deskColours({ mode, header, palette, menu, density, allow: [] });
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
  const title = mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
  return (
    <>
      {allowed.includes('mode') && (
        <button
          type="button"
          className="staff-shell-icon pos-mode"
          title={title}
          aria-label={title}
          onClick={() => change({ ...current, mode: mode === 'dark' ? 'light' : 'dark' })}
        >
          {mode === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>
      )}
      {!!other.length && (
        <>
          <button
            type="button"
            className="staff-shell-icon desk-config"
            title="Appearance"
            aria-label="Appearance"
            onClick={() => ref.current?.showModal()}
          >
            <SlidersHorizontal size={18} />
          </button>
          <dialog ref={ref} className="desk-preferences" aria-label="Personal appearance">
            <strong>Appearance on this device</strong>
            <button
              type="button"
              aria-label="Close appearance"
              onClick={() => ref.current?.close()}
            >
              <X />
            </button>
            {allowed.map((field) => (
              <label key={field}>
                {labels[field]}
                <select
                  value={rule[field]}
                  onChange={(e) => change({ ...current, [field]: e.target.value })}
                >
                  {styleOptions[field].map((v) => (
                    <option key={v} value={v}>
                      {v === 'colour'
                        ? 'Match sidebar'
                        : (staffPalettes[v as keyof typeof staffPalettes]?.name ??
                          v.charAt(0).toUpperCase() + v.slice(1))}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <button type="button" onClick={() => change({})}>
              Use hotel defaults
            </button>
            {temporary && <p role="status">This device can only keep changes until reload.</p>}
          </dialog>
        </>
      )}
    </>
  );
}
