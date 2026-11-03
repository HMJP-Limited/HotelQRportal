import { z } from 'zod';

export const StaffPortalThemeSchema = z.enum(['slate_operations', 'graphite_night']);
export type StaffPortalTheme = z.infer<typeof StaffPortalThemeSchema>;
export const UpdateStaffAppearanceSchema = z.object({ theme: StaffPortalThemeSchema }).strict();
export type StaffAppearance = { theme: StaffPortalTheme };

export const STAFF_PORTAL_THEMES = [
  {
    id: 'slate_operations',
    name: 'Slate Operations',
    description: 'Light workspace, navy navigation and clear blue actions.',
  },
  {
    id: 'graphite_night',
    name: 'Graphite Night',
    description: 'Dark graphite surfaces, soft blue actions and a service order board.',
  },
] as const;
