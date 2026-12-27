import { GUEST_MENU_SECTIONS } from '../guest-menu.js';
import { z } from '../zod.js';
import { LanguageTagSchema } from './language.js';

export const GuestDesignSchema = z.enum([
  'express',
  'boutique',
  'bistro',
  'gallery',
  'garden',
  'spotlight',
  'concierge',
  'market',
  'mosaic',
  'resort',
]);
export type GuestDesign = z.infer<typeof GuestDesignSchema>;

export const LanguageSwitcherDesignSchema = z.enum([
  'sheet',
  'dropdown',
  'native',
  'tabs',
  'inline',
  'search',
]);
export const LANGUAGE_SWITCHERS = {
  sheet: 'Compact globe and sheet',
  dropdown: 'Named dropdown',
  native: 'Device picker',
  tabs: 'Language tabs',
  inline: 'Expandable language row',
  search: 'Searchable picker',
} as const;

export const GuestMenuSectionSchema = z.enum(GUEST_MENU_SECTIONS);
export type GuestMenuSection = z.infer<typeof GuestMenuSectionSchema>;

export const GuestPresentationSchema = z
  .object({
    design: GuestDesignSchema.default('express'),
    languageSwitcher: LanguageSwitcherDesignSchema.default('sheet'),
    menuSwitcher: z.enum(['buttons', 'dropdown']).default('buttons'),
    defaultMenu: z.enum(['auto', ...GuestMenuSectionSchema.options]).default('auto'),
    colourMode: z.enum(['hotel', 'preset']).default('hotel'),
    density: z.enum(['comfortable', 'compact']).default('comfortable'),
    imageAspect: z.enum(['auto', 'square', 'landscape']).default('auto'),
    imageFit: z.enum(['cover', 'contain']).default('cover'),
    showDescriptions: z.boolean().default(true),
    showDietaryTags: z.boolean().default(true),
    showSearch: z.boolean().default(true),
    showServices: z.boolean().default(true),
    showReservationLink: z.boolean().default(true),
    stickyBasket: z.boolean().default(true),
    featuredMenuItemId: z.string().uuid().nullable().default(null),
    copy: z
      .partialRecord(
        LanguageTagSchema,
        z
          .object({
            heading: z.string().trim().max(80).default(''),
            subheading: z.string().trim().max(160).default(''),
          })
          .strict(),
      )
      .prefault({}),
  })
  .strict();
export type GuestPresentation = z.infer<typeof GuestPresentationSchema>;

const OutletGuestPresentationSchema = GuestPresentationSchema.extend({
  menuSwitcher: z.enum(['buttons', 'dropdown']).optional(),
  defaultMenu: z.enum(['auto', ...GuestMenuSectionSchema.options]).optional(),
});

export const GuestExperienceConfigSchema = z
  .object({
    default: GuestPresentationSchema.prefault({}),
    outletOverrides: z
      .record(z.string().uuid(), OutletGuestPresentationSchema)
      .refine(
        (value) => Object.keys(value).length <= 100,
        'At most 100 outlet overrides are supported',
      )
      .prefault({}),
  })
  .strict();
export type GuestExperienceConfig = z.infer<typeof GuestExperienceConfigSchema>;

export const UpdateGuestExperienceSchema = z
  .object({
    outletId: z.string().uuid().nullable().default(null),
    settings: OutletGuestPresentationSchema.nullable(),
    expectedUpdatedAt: z.string().datetime().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (!value.outletId && !value.settings)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['settings'],
        message: 'The hotel default cannot inherit from an outlet',
      });
  });
export type UpdateGuestExperience = z.infer<typeof UpdateGuestExperienceSchema>;

export function resolveGuestPresentation(value: unknown, outletId?: string): GuestPresentation {
  const parsed = GuestExperienceConfigSchema.safeParse(value);
  if (!parsed.success) return GuestPresentationSchema.parse({});
  const { default: defaults, outletOverrides } = parsed.data;
  const override = outletId ? outletOverrides[outletId] : undefined;
  if (!override) return defaults;
  return {
    ...override,
    menuSwitcher: override.menuSwitcher ?? defaults.menuSwitcher,
    defaultMenu: override.defaultMenu ?? defaults.defaultMenu,
  };
}

export { GUEST_DESIGNS } from '../guest-designs.js';
