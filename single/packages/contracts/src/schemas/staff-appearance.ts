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
