import { z } from 'zod';

// Existing installations can keep either original theme without a data migration.
export const StaffPortalThemeSchema = z.enum([
  'slate_operations',
  'graphite_night',
  'command_desk',
  'service_workspace',
  'minimal_ledger',
  'courtyard',
  'concierge',
  'heritage_desk',
  'night_shift',
  'dispatch',
  'focus_console',
]);
export type StaffPortalTheme = z.infer<typeof StaffPortalThemeSchema>;
export const UpdateStaffAppearanceSchema = z.object({ theme: StaffPortalThemeSchema }).strict();
export type StaffAppearance = { theme: StaffPortalTheme };

export const STAFF_PORTAL_THEMES = [
  {
    id: 'command_desk',
    name: 'Command Desk',
    family: 'Refined Operations',
    navigation: 'full',
    layout: 'table',
    description:
      'Navy navigation, clear metric cards, service orders and a dedicated priority panel.',
  },
  {
    id: 'service_workspace',
    name: 'Service Workspace',
    family: 'Refined Operations',
    navigation: 'rail',
    layout: 'board',
    description: 'Compact icon navigation, a unified metric strip and a three-stage service board.',
  },
  {
    id: 'minimal_ledger',
    name: 'Minimal Ledger',
    family: 'Refined Operations',
    navigation: 'compact',
    layout: 'table',
    description: 'A precise order register with restrained surfaces and a priority inspector.',
  },
  {
    id: 'courtyard',
    name: 'Courtyard',
    family: 'Warm Hospitality',
    navigation: 'full',
    layout: 'cards',
    description:
      'Forest navigation, warm ivory surfaces, editorial headings and spacious order cards.',
  },
  {
    id: 'concierge',
    name: 'Concierge',
    family: 'Warm Hospitality',
    navigation: 'full',
    layout: 'table',
    description:
      'Light navigation, a forest service welcome and a clear, full-width order register.',
  },
  {
    id: 'heritage_desk',
    name: 'Heritage Desk',
    family: 'Warm Hospitality',
    navigation: 'rail',
    layout: 'table',
    description:
      'Forest icon navigation, elegant headings and a quiet, structured service register.',
  },
  {
    id: 'night_shift',
    name: 'Night Shift',
    family: 'Modern Graphite',
    navigation: 'full',
    layout: 'table',
    description:
      'Graphite surfaces, readable status colours and a service watch beside your orders.',
  },
  {
    id: 'dispatch',
    name: 'Dispatch',
    family: 'Modern Graphite',
    navigation: 'rail',
    layout: 'board',
    description: 'A dark service board with compact icon navigation and three operational lanes.',
  },
  {
    id: 'focus_console',
    name: 'Focus Console',
    family: 'Modern Graphite',
    navigation: 'compact',
    layout: 'table',
    description: 'Compact navigation, inline metrics and a dense, focused order register.',
  },
  {
    id: 'slate_operations',
    name: 'Slate Operations',
    family: 'Original themes',
    navigation: 'full',
    layout: 'table',
    description:
      'Light slate navigation, focused service metrics and a priority rail with quick outlet filters.',
  },
  {
    id: 'graphite_night',
    name: 'Graphite Night',
    family: 'Original themes',
    navigation: 'full',
    layout: 'cards',
    description:
      'Charcoal surfaces, mint actions and detailed service cards with priority and outlet filters.',
  },
] as const satisfies ReadonlyArray<{
  id: StaffPortalTheme;
  name: string;
  family: string;
  navigation: 'full' | 'rail' | 'compact';
  layout: 'table' | 'board' | 'cards';
  description: string;
}>;

export function staffPortalDesign(theme: StaffPortalTheme | undefined) {
  return STAFF_PORTAL_THEMES.find((design) => design.id === theme) ?? STAFF_PORTAL_THEMES[9];
}

// Shared by the operator preview, both POS renderers and the staff portal.
// The palette and typography IDs are data. A hotel never supplies arbitrary CSS.
export const staffPalettes = {
  blue: {
    name: 'Cobalt',
    rail: '#142543',
    action: '#304fc2',
    tint: '#e2ebff',
    page: '#f3f6fc',
    bright: '#acc6ff',
    night: '#10192a',
    panel: '#19253a',
    selected: '#263b60',
  },
  teal: {
    name: 'Lagoon',
    rail: '#102e37',
    action: '#006b62',
    tint: '#d8f4ed',
    page: '#f1f7f7',
    bright: '#71e1cf',
    night: '#0c1b20',
    panel: '#152b31',
    selected: '#204440',
  },
  forest: {
    name: 'Forest',
    rail: '#123c31',
    action: '#176048',
    tint: '#ddf2e5',
    page: '#f5f7f1',
    bright: '#8ce1b3',
    night: '#101d18',
    panel: '#1a2b24',
    selected: '#234835',
  },
  violet: {
    name: 'Iris',
    rail: '#292047',
    action: '#6040b2',
    tint: '#ede6ff',
    page: '#f6f4fc',
    bright: '#d1beff',
    night: '#191629',
    panel: '#26223c',
    selected: '#3d335f',
  },
  wine: {
    name: 'Claret',
    rail: '#411e30',
    action: '#932754',
    tint: '#fce3ed',
    page: '#fcf5f7',
    bright: '#ffafcc',
    night: '#22161d',
    panel: '#34222b',
    selected: '#593146',
  },
  graphite: {
    name: 'Graphite',
    rail: '#202a37',
    action: '#405467',
    tint: '#e6edf4',
    page: '#f3f5f8',
    bright: '#c6d9f0',
    night: '#121820',
    panel: '#202934',
    selected: '#354555',
  },
} as const;
export const deskThemes = [
  ...STAFF_PORTAL_THEMES.map(({ id, name }) => ({ id, name })),
  { id: 'accounts', name: 'Accounts' },
  { id: 'stores', name: 'Stores' },
] as const;
export type DeskTheme = (typeof deskThemes)[number]['id'];
export const paletteIds = Object.keys(staffPalettes) as (keyof typeof staffPalettes)[];
export const typeSections = {
  director: 'Director oversight',
  accountant: 'Accounting',
  manager: 'Management',
  supervisor: 'Supervisors',
  stock_keeper: 'Storekeeping',
  cashier: 'Cashiers',
  bar: 'Bar',
  waiter: 'Service team',
  front_desk: 'Front desk',
  kitchen: 'Kitchen',
  runner: 'Runners',
  property_admin: 'Property admins',
  group_admin: 'Super admins',
} as const;
export const styleOptions = {
  palette: paletteIds,
  header: ['colour', 'white'],
  menu: ['colour', 'white', ...paletteIds],
  mode: ['light', 'dark'],
  density: ['regular', 'compact'],
} as const;
export const styleFields = ['palette', 'header', 'menu', 'mode', 'density'] as const;
const ruleSchema = z
  .object({
    palette: z.enum(paletteIds),
    header: z.enum(styleOptions.header),
    menu: z.enum(styleOptions.menu),
    mode: z.enum(styleOptions.mode),
    density: z.enum(styleOptions.density),
    allow: z
      .array(z.enum(styleFields))
      .max(styleFields.length)
      .refine((keys) => new Set(keys).size === keys.length)
      .transform(() => [] as (typeof styleFields)[number][]),
  })
  .strict();
const fontProfile = z.enum(['technical', 'inter']);
export const DeskPolicySchema = z
  .object({
    revision: z.number().int().min(0).max(2147483646),
    workspace: z.enum(['automatic', 'accounts', 'stores']),
    // Retained for terminals on earlier releases. Only QR Admin assigns themes.
    allowWorkspace: z.boolean().transform(() => false),
    groupThemes: z
      .partialRecord(
        z.enum(Object.keys(typeSections) as (keyof typeof typeSections)[]),
        z.enum(deskThemes.map((t) => t.id)),
      )
      .default({}),
    typography: fontProfile,
    sections: z.partialRecord(
      z.enum(Object.keys(typeSections) as (keyof typeof typeSections)[]),
      fontProfile,
    ),
    themes: z.record(z.enum(deskThemes.map((x) => x.id)), ruleSchema),
  })
  .strict();
export type DeskPolicy = z.infer<typeof DeskPolicySchema>;
export type DeskRule = z.infer<typeof ruleSchema>;
export function defaultDeskPolicy(): DeskPolicy {
  const themes = {} as DeskPolicy['themes'];
  for (const { id } of deskThemes) {
    const night = ['graphite_night', 'night_shift', 'dispatch', 'focus_console'].includes(id);
    const warm = ['heritage_desk', 'courtyard', 'concierge'].includes(id);
    themes[id] = {
      palette: night ? 'graphite' : warm ? 'forest' : id === 'stores' ? 'teal' : 'blue',
      header: night || id === 'accounts' || id === 'stores' ? 'colour' : 'white',
      menu: 'colour',
      mode: night ? 'dark' : 'light',
      density: 'regular',
      allow: [],
    };
  }
  return {
    revision: 0,
    workspace: 'automatic',
    allowWorkspace: false,
    groupThemes: {},
    typography: 'technical',
    sections: {},
    themes,
  };
}
export function deskColours(rule: DeskRule, desktop = false) {
  const p = staffPalettes[rule.palette],
    dark = rule.mode === 'dark';
  const paper = dark ? p.panel : '#ffffff',
    ink = dark ? '#f2f6ff' : '#152339';
  const neutral = dark ? '#bac8dc' : '#475b74';
  const menu =
    rule.menu === 'colour'
      ? p.rail
      : rule.menu === 'white'
        ? '#ffffff'
        : staffPalettes[rule.menu].rail;
  // Keep the desktop command row distinct even when both bands share a setting.
  const white = rule.header === 'white';
  const separate = desktop && white === (rule.menu === 'white');
  const header = separate ? (dark ? '#394f68' : p.tint) : white ? '#ffffff' : p.rail;
  const headerText = separate ? ink : white ? '#152339' : '#ffffff';
  return {
    rail: p.rail,
    action: p.action,
    brand: dark ? p.bright : p.action,
    ink,
    muted: neutral,
    page: dark ? p.night : p.page,
    paper,
    tint: dark ? p.selected : p.tint,
    selected: p.tint,
    line: dark ? '#46556b' : '#d2dce7',
    header,
    headerText,
    menu,
    menuText: rule.menu === 'white' ? '#152339' : '#ffffff',
  };
}
