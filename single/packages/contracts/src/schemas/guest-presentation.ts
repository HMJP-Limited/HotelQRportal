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

export const GuestMenuSectionSchema = z.enum(['food', 'drinks']);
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

export const GUEST_DESIGNS: Record<
  GuestDesign,
  {
    name: string;
    description: string;
    heading: string;
    subheading: string;
    primaryColor: string;
    primaryForegroundColor: string;
    accentColor: string;
    surfaceColor: string;
  }
> = {
  express: {
    name: 'Express',
    description: 'Compact photo rows for quick ordering.',
    heading: 'Dinner, delivered.',
    subheading: 'Fresh favourites. A few taps away.',
    primaryColor: '#2854a0',
    primaryForegroundColor: '#ffffff',
    accentColor: '#b8832f',
    surfaceColor: '#f6f8fb',
  },
  boutique: {
    name: 'Boutique',
    description: 'Editorial typography and generous thumbnails.',
    heading: 'A little indulgence.',
    subheading: 'Good food, enjoyed at your own pace.',
    primaryColor: '#255c3d',
    primaryForegroundColor: '#ffffff',
    accentColor: '#b8832f',
    surfaceColor: '#fffdf8',
  },
  bistro: {
    name: 'Bistro',
    description: 'Warm, generous photo tiles.',
    heading: 'Stay in. Eat well.',
    subheading: 'Big flavours. Your kind of evening.',
    primaryColor: '#943d25',
    primaryForegroundColor: '#ffffff',
    accentColor: '#b8832f',
    surfaceColor: '#faf2e7',
  },
  gallery: {
    name: 'Gallery',
    description: 'A signature dish leads into smaller cards.',
    heading: 'An evening to savour.',
    subheading: 'Explore a little. Find something you love.',
    primaryColor: '#725321',
    primaryForegroundColor: '#ffffff',
    accentColor: '#b8832f',
    surfaceColor: '#f7f5f1',
  },
  garden: {
    name: 'Garden',
    description: 'Circular photos and open, relaxed spacing.',
    heading: 'Simple pleasures.',
    subheading: 'Comforting dishes and refreshing sips.',
    primaryColor: '#326444',
    primaryForegroundColor: '#ffffff',
    accentColor: '#8b6a30',
    surfaceColor: '#f3f7ef',
  },
  spotlight: {
    name: 'Spotlight',
    description: 'Explore one dish at a time with photo navigation.',
    heading: 'Find your next favourite.',
    subheading: 'See each dish. Make it yours.',
    primaryColor: '#684990',
    primaryForegroundColor: '#ffffff',
    accentColor: '#b8832f',
    surfaceColor: '#f4f1f9',
  },
  concierge: {
    name: 'Concierge',
    description: 'A personal welcome and photo categories.',
    heading: 'Make yourself at home.',
    subheading: 'Your next meal is taken care of.',
    primaryColor: '#1d636b',
    primaryForegroundColor: '#ffffff',
    accentColor: '#b8832f',
    surfaceColor: '#eff6f6',
  },
  market: {
    name: 'Market',
    description: 'A category rail alongside larger dish images.',
    heading: 'Good things, freshly made.',
    subheading: 'Find your favourites, one category at a time.',
    primaryColor: '#4b6234',
    primaryForegroundColor: '#ffffff',
    accentColor: '#8b6a30',
    surfaceColor: '#fbfbf8',
  },
  mosaic: {
    name: 'Mosaic',
    description: 'An expressive, asymmetric photo collection.',
    heading: 'A feast for the eyes.',
    subheading: 'A little discovery. A lot of flavour.',
    primaryColor: '#983e58',
    primaryForegroundColor: '#ffffff',
    accentColor: '#a06c32',
    surfaceColor: '#faf1ed',
  },
  resort: {
    name: 'Resort',
    description: 'A welcoming hero and relaxed dining cards.',
    heading: 'A taste of the good life.',
    subheading: 'Something delicious, wherever you unwind.',
    primaryColor: '#1f6a88',
    primaryForegroundColor: '#ffffff',
    accentColor: '#a06c32',
    surfaceColor: '#f2f8fa',
  },
};
