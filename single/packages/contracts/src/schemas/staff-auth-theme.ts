import { z } from 'zod';

export const StaffAuthThemeSchema = z.enum([
  'aura',
  'scan',
  'prompt',
  'workspace',
  'slate_access',
  'hospitality_sand',
  'graphite_security',
  'quiet_focus',
  'shift_desk',
  'sage_courtyard',
  'ivory_identity',
  'access_hub',
]);
export type StaffAuthTheme = z.infer<typeof StaffAuthThemeSchema>;
export const UpdateStaffAuthAppearanceSchema = z.object({ theme: StaffAuthThemeSchema }).strict();
export type StaffAuthAppearance = z.infer<typeof UpdateStaffAuthAppearanceSchema>;

export const STAFF_AUTH_THEMES = [
  {
    id: 'slate_access',
    name: 'Slate Access',
    description:
      'A balanced navy identity panel, clear access guide and focused white sign-in card.',
    previewNumber: 1,
  },
  {
    id: 'hospitality_sand',
    name: 'Hospitality Sand',
    description:
      'Warm ivory, olive accents and a sandstone courtyard beside a focused sign-in form.',
    previewNumber: 2,
  },
  {
    id: 'graphite_security',
    name: 'Graphite Security',
    description:
      'Layered charcoal surfaces, pale blue controls and a focused card for account security.',
    previewNumber: 3,
  },
  {
    id: 'quiet_focus',
    name: 'Quiet Focus',
    description:
      'A neutral white card, clear progress and a calm email-first path to your workspace.',
    previewNumber: 4,
  },
  {
    id: 'shift_desk',
    name: 'Shift Desk',
    description:
      'A mint method panel, focused badge and PIN entry and large controls for shared terminals.',
    previewNumber: 5,
  },
  {
    id: 'sage_courtyard',
    name: 'Sage Courtyard',
    description:
      'Soft sage gardens, a focused white account card and clear email, badge and passkey choices.',
    previewNumber: 7,
  },
  {
    id: 'ivory_identity',
    name: 'Ivory Identity',
    description:
      'A warm hotel identity header, ivory surfaces and a focused card for sign-in and security.',
    previewNumber: 8,
  },
  {
    id: 'access_hub',
    name: 'Access Hub',
    description:
      'Clear blue entry cards for email, passkey and staff badge, followed by a focused sign-in form.',
    previewNumber: 10,
  },
] as const;

export const LEGACY_STAFF_AUTH_THEMES = [
  {
    id: 'aura',
    name: 'Aura',
    description: 'Soft lavender and mint, a focused white account card and clear security steps.',
  },
  {
    id: 'scan',
    name: 'Scan',
    description:
      'Badge-first terminal access with large controls, a masked PIN and clear method switching.',
  },
  {
    id: 'prompt',
    name: 'Prompt',
    description:
      'Warm editorial styling with email-first sign-in and clear password and security steps.',
  },
  {
    id: 'workspace',
    name: 'Workspace',
    description:
      'A focused account form and blue workspace overview, with clear role-based access.',
  },
] as const;
