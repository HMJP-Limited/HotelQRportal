import { z, partialWithoutDefaults } from '../zod.js';
import {
  AllergenTagSchema,
  DaypartSchema,
  DaypartWindowSchema,
  DietaryTagSchema,
  KitchenStationSchema,
  AllergenPolicySchema,
} from './menu.js';
import { LanguageTagSchema } from './language.js';
import { CurrencyCodeSchema } from './money.js';
import { BrandingConfigSchema } from './property.js';

const I18nTextSchema = z.partialRecord(LanguageTagSchema, z.string().min(1));
const I18nDescriptionSchema = z.partialRecord(LanguageTagSchema, z.string());
const HttpsUrlSchema = z
  .string()
  .url()
  .refine((value) => new URL(value).protocol === 'https:', {
    message: 'Reservation handoff URLs must use HTTPS',
  });

export const CreatePropertySchema = z.object({
  name: z.string().trim().min(1).max(160),
  groupId: z.string().uuid().optional(),
  mobileCode: z
    .string()
    .trim()
    .toUpperCase()
    .min(3)
    .max(24)
    .regex(/^[A-Z0-9-]+$/)
    .optional(),
  reservationUrl: HttpsUrlSchema.nullable().optional(),
  baseCurrency: CurrencyCodeSchema.default('NGN'),
  timeZone: z.string().min(1).default('Africa/Lagos'),
  locale: LanguageTagSchema.default('en-NG'),
  taxConfig: z.record(z.string(), z.unknown()).optional(),
  serviceChargePolicy: z.record(z.string(), z.unknown()).optional(),
  gratuityPolicy: z.record(z.string(), z.unknown()).optional(),
  branding: BrandingConfigSchema.optional(),
});
export type CreateProperty = z.infer<typeof CreatePropertySchema>;

export const UpdatePropertySchema = partialWithoutDefaults(CreatePropertySchema).strict();
export type UpdateProperty = z.infer<typeof UpdatePropertySchema>;

export const UpdateAllergenPolicySchema = z.intersection(
  AllergenPolicySchema,
  z.object({ enabled: z.boolean().optional() }),
);
export type UpdateAllergenPolicy = z.infer<typeof UpdateAllergenPolicySchema>;

export const RetentionPolicySchema = z
  .object({
    guestContactDays: z.number().int().min(1).max(365),
    deliveryProofDays: z.number().int().min(1).max(365),
    abandonedCartDays: z.number().int().min(1).max(365),
    pushSubscriptionDays: z.number().int().min(1).max(730),
    financialRecordDays: z.number().int().min(365).max(7_300),
    auditLogDays: z.number().int().min(365).max(7_300),
  })
  .strict();
export type RetentionPolicy = z.infer<typeof RetentionPolicySchema>;

export const DEFAULT_RETENTION_POLICY: RetentionPolicy = {
  guestContactDays: 30,
  deliveryProofDays: 30,
  abandonedCartDays: 30,
  pushSubscriptionDays: 90,
  financialRecordDays: 2_190,
  auditLogDays: 2_555,
};

export const FinancialArchiveMetadataSchema = z.object({
  id: z.string().uuid(),
  propertyId: z.string().uuid(),
  calendarYear: z.number().int().min(2000),
  objectKey: z.string().min(1),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  sizeBytes: z.number().int().positive(),
  recordCount: z.number().int().nonnegative(),
  retainedUntil: z.coerce.date(),
  createdAt: z.coerce.date(),
});
export type FinancialArchiveMetadata = z.infer<typeof FinancialArchiveMetadataSchema>;

export const CredentialReferenceSchema = z
  .string()
  .min(8)
  .max(512)
  .regex(/^(vault|aws-sm|gcp-sm|azure-kv):\/\/[A-Za-z0-9._~!$&'()*+,;=:@/?%-]+$/);

export const PropertyIntegrationConfigSchema = z
  .object({
    pmsProvider: z.enum(['none', 'local_ledger', 'opera', 'protel', 'cloudbeds', 'mews']),
    pmsCredentialsRef: CredentialReferenceSchema.nullable(),
    pspProvider: z.enum(['paystack', 'flutterwave', 'stripe']),
    pspCredentialsRef: CredentialReferenceSchema.nullable(),
    printerProvider: z.enum(['none', 'epson_escpos', 'star_escpos']),
    printerEndpoint: z
      .string()
      .url()
      .refine((value) => value.startsWith('https://'), 'Printer endpoint must use HTTPS')
      .nullable(),
    printerCredentialsRef: CredentialReferenceSchema.nullable(),
  })
  .strict()
  .superRefine((config, context) => {
    if (config.printerProvider !== 'none' && !config.printerEndpoint) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['printerEndpoint'],
        message: 'A printer endpoint is required when printing is enabled',
      });
    }
    if (config.printerProvider === 'none' && config.printerEndpoint) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['printerEndpoint'],
        message: 'A disabled printer cannot have an endpoint',
      });
    }
  });
export type PropertyIntegrationConfig = z.infer<typeof PropertyIntegrationConfigSchema>;

export const FirsProviderConfigInputSchema = z
  .object({
    provider: z.enum(['none', 'local_sandbox', 'nibss_ninvoicex']),
    mode: z.enum(['disabled', 'sandbox', 'live']),
    merchantTin: z.string().min(8).max(32).nullable(),
    credentialsRef: CredentialReferenceSchema.or(z.literal('managed')).nullable(),
    transmissionSchedule: z.enum(['immediate', '24h']),
  })
  .strict()
  .superRefine((config, context) => {
    if (config.mode === 'disabled' && config.provider !== 'none') {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['provider'],
        message: 'Disabled FIRS must use provider none',
      });
    }
    if (config.mode !== 'disabled' && (!config.merchantTin || config.provider === 'none')) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['merchantTin'],
        message: 'Enabled FIRS requires a provider and hotel TIN',
      });
    }
    if (config.mode === 'live' && config.provider !== 'nibss_ninvoicex') {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['provider'],
        message: 'Live mode requires a licensed provider',
      });
    }
    if (config.provider === 'nibss_ninvoicex' && !config.credentialsRef) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['credentialsRef'],
        message: 'NIBSS NInvoiceX requires saved credentials',
      });
    }
  });
export type FirsProviderConfigInput = z.infer<typeof FirsProviderConfigInputSchema>;

export const CreateOutletSchema = z
  .object({
    propertyId: z.string().uuid(),
    nameI18n: I18nTextSchema,
    type: z.enum(['in_room_dining', 'restaurant', 'lobby_bar', 'pool_bar', 'spa']),
    daypartConfig: z.array(DaypartWindowSchema).default([]),
    leadTimeMinutes: z.number().int().min(0).max(480).default(15),
    minOrderAmount: z.number().int().nonnegative().nullable().default(null),
    maxOrderAmount: z.number().int().positive().nullable().default(null),
  })
  .refine(
    (value) =>
      value.minOrderAmount === null ||
      value.maxOrderAmount === null ||
      value.minOrderAmount <= value.maxOrderAmount,
    { path: ['maxOrderAmount'], message: 'Maximum order must not be below minimum order' },
  );
export type CreateOutlet = z.infer<typeof CreateOutletSchema>;

export const UpdateOutletSchema = z
  .object({
    nameI18n: I18nTextSchema.optional(),
    type: z.enum(['in_room_dining', 'restaurant', 'lobby_bar', 'pool_bar', 'spa']).optional(),
    daypartConfig: z.array(DaypartWindowSchema).optional(),
    leadTimeMinutes: z.number().int().min(0).max(480).optional(),
    minOrderAmount: z.number().int().nonnegative().nullable().optional(),
    maxOrderAmount: z.number().int().positive().nullable().optional(),
  })
  .strict();
export type UpdateOutlet = z.infer<typeof UpdateOutletSchema>;

export const CreateRoomSchema = z.object({
  propertyId: z.string().uuid(),
  number: z.string().trim().min(1).max(32),
  floor: z.string().trim().max(64).optional(),
  wing: z.string().trim().max(80).optional(),
  section: z.string().trim().max(80).optional(),
  directions: z.string().trim().max(1000).optional(),
  mapUrl: z.string().url().optional(),
});
export type CreateRoom = z.infer<typeof CreateRoomSchema>;

export const UpdateRoomSchema = partialWithoutDefaults(
  CreateRoomSchema.omit({ propertyId: true }),
).strict();
export type UpdateRoom = z.infer<typeof UpdateRoomSchema>;

export const CreateTableSchema = z.object({
  outletId: z.string().uuid(),
  label: z.string().trim().min(1).max(48),
  section: z.string().trim().max(80).optional(),
  directions: z.string().trim().max(1000).optional(),
  mapUrl: z.string().url().optional(),
  seats: z.number().int().positive().max(100).optional(),
});
export type CreateTable = z.infer<typeof CreateTableSchema>;

export const UpdateTableSchema = partialWithoutDefaults(
  CreateTableSchema.omit({ outletId: true }),
).strict();
export type UpdateTable = z.infer<typeof UpdateTableSchema>;

export const CreateMenuItemSchema = z.object({
  catalogueGroup: z.enum(['red', 'blue', 'other']).optional(),
  propertyId: z.string().uuid(),
  categoryId: z.string().uuid().nullable().optional(),
  sku: z.string().trim().min(1).max(80),
  baseNameI18n: I18nTextSchema,
  baseDescI18n: I18nDescriptionSchema.prefault({}),
  allergenTags: z.array(AllergenTagSchema).default([]),
  dietaryTags: z.array(DietaryTagSchema).default([]),
  imageUrl: z
    .string()
    .url()
    .refine(
      (value) => ['http:', 'https:'].includes(new URL(value).protocol),
      'Menu photos must use HTTP or HTTPS',
    )
    .nullable()
    .optional(),
  costPriceMinor: z.number().int().nonnegative().max(2147483647).nullable().optional(),
  brand: z.string().trim().max(120).nullable().optional(),
  packageSize: z.string().trim().max(120).nullable().optional(),
  alcoholic: z.boolean().nullable().optional(),
  reviewRequired: z.boolean().default(false),
  reviewNote: z.string().trim().max(2000).nullable().optional(),
  imageSourceUrl: z
    .string()
    .url()
    .max(2000)
    .refine((value) => /^https?:\/\//i.test(value), 'Use an HTTP or HTTPS source page')
    .nullable()
    .optional(),
  catalogManaged: z.boolean().default(true),
  catalogOutletId: z.string().uuid().nullable().optional(),
  basePriceMinor: z.number().int().nonnegative().max(2147483647).nullable().optional(),
  kitchenStation: KitchenStationSchema.default('general'),
  stockTracked: z.boolean().default(false),
  stockUnit: z.string().trim().min(1).max(40).default('unit'),
  isActive: z.boolean().default(true),
});
export type CreateMenuItem = z.infer<typeof CreateMenuItemSchema>;

export const UpdateMenuItemSchema = partialWithoutDefaults(
  CreateMenuItemSchema.omit({ propertyId: true, catalogueGroup: true }),
)
  .extend({ expectedRevision: z.number().int().nonnegative().optional() })
  .strict();
export type UpdateMenuItem = z.infer<typeof UpdateMenuItemSchema>;

export const StockAdjustmentSchema = z
  .object({
    locationKey: z.union([z.literal('shared'), z.string().uuid()]),
    kind: z.enum(['receipt', 'adjustment', 'return']),
    quantity: z
      .number()
      .int()
      .min(-1000000)
      .max(1000000)
      .refine((value) => value !== 0),
    reason: z.string().trim().min(3).max(500),
    expectedRevision: z.number().int().nonnegative(),
    idempotencyKey: z.string().uuid(),
  })
  .strict();
export type StockAdjustment = z.infer<typeof StockAdjustmentSchema>;

export const ProductOutletSettingsSchema = z
  .object({
    outletId: z.string().uuid(),
    priceOverrideMinor: z.number().int().nonnegative().max(2147483647).nullable(),
    stockMode: z.enum(['shared', 'outlet']),
    expectedRevision: z.number().int().nonnegative(),
  })
  .strict();
export type ProductOutletSettings = z.infer<typeof ProductOutletSettingsSchema>;

export const ProductWorkspaceOutletSchema = z
  .object({
    outletId: z.string().uuid(),
    expectedRevision: z.number().int().nonnegative().nullable(),
    priceMode: z.enum(['default', 'custom']).optional(),
    priceMinor: z.number().int().nonnegative().max(2147483647).optional(),
    isAvailable: z.boolean().optional(),
    stockMode: z.enum(['shared', 'outlet']).optional(),
    kitchenStation: KitchenStationSchema.optional(),
    availabilityWindows: z.array(DaypartSchema).min(1).max(10).optional(),
    featured: z.boolean().optional(),
    sortOrder: z.number().int().min(-100000).max(100000).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.priceMode === 'custom' && value.priceMinor === undefined)
      context.addIssue({ code: 'custom', path: ['priceMinor'], message: 'Enter the custom price' });
    if (value.priceMinor !== undefined && value.priceMode !== 'custom')
      context.addIssue({
        code: 'custom',
        path: ['priceMode'],
        message: 'A price requires custom mode',
      });
  });
export const ProductWorkspaceProductSchema = z
  .object({
    menuItemId: z.string().uuid(),
    expectedRevision: z.number().int().nonnegative(),
    basePriceMinor: z.number().int().nonnegative().max(2147483647).optional(),
    assignedOutletIds: z.array(z.string().uuid()).max(250).optional(),
    outlets: z.array(ProductWorkspaceOutletSchema).max(250).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.assignedOutletIds &&
      new Set(value.assignedOutletIds).size !== value.assignedOutletIds.length
    )
      context.addIssue({
        code: 'custom',
        path: ['assignedOutletIds'],
        message: 'Outlet assignments must be unique',
      });
    if (
      value.outlets &&
      new Set(value.outlets.map((entry) => entry.outletId)).size !== value.outlets.length
    )
      context.addIssue({
        code: 'custom',
        path: ['outlets'],
        message: 'Each outlet can be edited only once',
      });
  });
export const ProductWorkspaceUpdateSchema = z
  .object({
    propertyId: z.string().uuid(),
    products: z.array(ProductWorkspaceProductSchema).min(1).max(100),
  })
  .strict()
  .superRefine((value, context) => {
    if (new Set(value.products.map((entry) => entry.menuItemId)).size !== value.products.length)
      context.addIssue({
        code: 'custom',
        path: ['products'],
        message: 'Each product can be edited only once',
      });
    if (value.products.reduce((count, item) => count + (item.outlets?.length ?? 0), 0) > 1000)
      context.addIssue({
        code: 'custom',
        path: ['products'],
        message: 'Save at most 1,000 outlet changes at once',
      });
  });
export type ProductWorkspaceOutlet = z.infer<typeof ProductWorkspaceOutletSchema>;
export type ProductWorkspaceProduct = z.infer<typeof ProductWorkspaceProductSchema>;
export type ProductWorkspaceUpdate = z.infer<typeof ProductWorkspaceUpdateSchema>;

export const ProductGalleryUpdateSchema = z
  .object({
    expectedRevision: z.number().int().nonnegative(),
    imageFit: z.enum(['contain', 'cover']).nullable(),
    photos: z
      .array(z.object({ url: z.string().min(1), alt: z.string().trim().max(200) }).strict())
      .max(5)
      .refine(
        (photos) => new Set(photos.map((photo) => photo.url)).size === photos.length,
        'Duplicate photo',
      ),
  })
  .strict();
export type ProductGalleryUpdate = z.infer<typeof ProductGalleryUpdateSchema>;

export const ProductImageUploadSchema = z
  .object({
    data: z.string().min(1).max(950000),
    append: z.boolean().optional(),
    replaceUrl: z.string().optional(),
    sourceUrl: z
      .string()
      .url()
      .max(2000)
      .refine((value) => /^https?:\/\//i.test(value), 'Use an HTTP or HTTPS source page')
      .nullable()
      .optional(),
    expectedRevision: z.number().int().nonnegative(),
  })
  .strict();
export type ProductImageUpload = z.infer<typeof ProductImageUploadSchema>;

export const CreateMenuItemTranslationSchema = z.object({
  language: LanguageTagSchema,
  name: z.string().trim().min(1),
  description: z.string().trim().optional(),
  allergenDisclosure: z.string().trim().optional(),
  status: z.enum(['pending', 'approved']).default('pending'),
});
export type CreateMenuItemTranslation = z.infer<typeof CreateMenuItemTranslationSchema>;

export const CreateModifierGroupSchema = z
  .object({
    nameI18n: I18nTextSchema,
    type: z.enum(['single', 'multiple']),
    min: z.number().int().min(0).default(0),
    max: z.number().int().positive().optional(),
    options: z
      .array(
        z.object({
          nameI18n: I18nTextSchema,
          priceDeltaMinor: z.number().int(),
          allergenTags: z.array(AllergenTagSchema).default([]),
        }),
      )
      .min(1),
  })
  .refine((value) => value.max === undefined || value.min <= value.max, {
    message: 'min must be less than or equal to max',
    path: ['min'],
  });
export type CreateModifierGroup = z.infer<typeof CreateModifierGroupSchema>;

export const BindOutletMenuItemSchema = z.object({
  outletId: z.string().uuid(),
  menuItemId: z.string().uuid(),
  priceMinor: z.number().int().nonnegative(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .default('NGN'),
  availabilityWindows: z.array(DaypartSchema).default(['all_day']),
  sortOrder: z.number().int().default(0),
  featured: z.boolean().default(false),
  kitchenStation: KitchenStationSchema.default('general'),
});
export type BindOutletMenuItem = z.infer<typeof BindOutletMenuItemSchema>;

export const UpdateOutletMenuItemSchema = partialWithoutDefaults(
  BindOutletMenuItemSchema.omit({
    outletId: true,
    menuItemId: true,
  }),
)
  .extend({ isAvailable: z.boolean().optional() })
  .strict();
export type UpdateOutletMenuItem = z.infer<typeof UpdateOutletMenuItemSchema>;

const ClockTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const CreatePromotionSchema = z
  .object({
    nameI18n: I18nTextSchema,
    priceMinor: z.number().int().nonnegative(),
    startsAt: z.string().datetime().nullable().default(null),
    endsAt: z.string().datetime().nullable().default(null),
    daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).default([]),
    dailyStart: ClockTimeSchema.nullable().default(null),
    dailyEnd: ClockTimeSchema.nullable().default(null),
    priority: z.number().int().min(-1000).max(1000).default(0),
    isActive: z.boolean().default(true),
  })
  .superRefine((value, context) => {
    if ((value.dailyStart === null) !== (value.dailyEnd === null)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dailyEnd'],
        message: 'Daily start and end must be provided together',
      });
    }
    if (value.startsAt && value.endsAt && value.startsAt >= value.endsAt) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endsAt'],
        message: 'Promotion end must be after its start',
      });
    }
  });
export type CreatePromotion = z.infer<typeof CreatePromotionSchema>;

export const UpdatePromotionSchema = z.object({
  nameI18n: I18nTextSchema.optional(),
  priceMinor: z.number().int().nonnegative().optional(),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  dailyStart: ClockTimeSchema.nullable().optional(),
  dailyEnd: ClockTimeSchema.nullable().optional(),
  priority: z.number().int().min(-1000).max(1000).optional(),
  isActive: z.boolean().optional(),
});
export type UpdatePromotion = z.infer<typeof UpdatePromotionSchema>;

export const CreateMenuRecommendationSchema = z.object({
  targetOutletMenuItemId: z.string().uuid(),
  type: z.enum(['upsell', 'cross_sell']),
  sortOrder: z.number().int().default(0),
});
export type CreateMenuRecommendation = z.infer<typeof CreateMenuRecommendationSchema>;

export const DaypartOverrideInputSchema = z.object({
  daypart: DaypartSchema,
  expiresAt: z.string().datetime(),
});
export type DaypartOverrideInput = z.infer<typeof DaypartOverrideInputSchema>;

export const QrPlacementSchema = z.enum(['nightstand', 'desk', 'bathroom', 'table_tent']);
export type QrPlacement = z.infer<typeof QrPlacementSchema>;

export const GenerateQrBatchSchema = z
  .object({
    outletId: z.string().uuid(),
    type: z.enum(['room', 'table', 'outlet']),
    placement: QrPlacementSchema,
    targetIds: z.array(z.string().uuid()).min(1).max(500).optional(),
  })
  .strict();
export type GenerateQrBatch = z.infer<typeof GenerateQrBatchSchema>;

export const RotateQrBatchSchema = z.object({ outletId: z.string().uuid() });
export type RotateQrBatch = z.infer<typeof RotateQrBatchSchema>;

export const StaffRoleSchema = z.enum([
  'group_admin',
  'property_admin',
  'kitchen',
  'runner',
  'front_desk',
  'accountant',
  'stock_keeper',
  'director',
  'hotel_manager',
  'supervisor',
  'security',
  'ceo',
  'cashier',
  'waiter',
  'bar',
]);

export const CreateAdminUserSchema = z.object({
  email: z
    .string()
    .email()
    .transform((value) => value.toLowerCase()),
  name: z.string().trim().min(1).max(160),
  propertyId: z.string().uuid(),
  password: z.string().min(12).max(256),
});
export type CreateAdminUser = z.infer<typeof CreateAdminUserSchema>;

export const AssignRoleSchema = z.object({
  propertyId: z.string().uuid(),
  role: StaffRoleSchema,
  outletId: z.string().uuid().optional(),
  scope: z.string().max(120).optional(),
});
export type AssignRole = z.infer<typeof AssignRoleSchema>;

export const StaffEmploymentTypeSchema = z.enum(['employee', 'contractor', 'temporary', 'agency']);

export const StaffLifecycleStatusSchema = z.enum(['active', 'suspended', 'inactive']);

export const StaffPhoneNumberSchema = z
  .string()
  .trim()
  .max(40)
  .transform((value) => value.replace(/[ ()-]/g, ''))
  .transform((value) => (/^0[1-9]\d{9}$/.test(value) ? '+234' + value.slice(1) : value))
  .pipe(
    z
      .string()
      .regex(
        /^\+[1-9]\d{6,14}$/,
        'Enter an 11-digit Nigerian number or include the international country code.',
      ),
  );

const StaffProfileFields = {
  name: z.string().trim().min(1).max(160),
  employeeNumber: z.string().trim().min(1).max(80).nullable().optional(),
  jobTitle: z.string().trim().min(1).max(120).nullable().optional(),
  department: z.string().trim().min(1).max(120).nullable().optional(),
  employmentType: StaffEmploymentTypeSchema.default('employee'),
};

export const CreateStaffInvitationSchema = z.object({
  email: z
    .string()
    .trim()
    .email()
    .max(320)
    .transform((value) => value.toLowerCase()),
  ...StaffProfileFields,
  propertyId: z.string().uuid(),
  role: StaffRoleSchema,
  outletId: z
    .union([z.string().uuid(), z.literal('unassigned')])
    .nullable()
    .optional(),
  expiresInHours: z.number().int().min(1).max(168).optional(),
});
export type CreateStaffInvitation = z.infer<typeof CreateStaffInvitationSchema>;

export const UpdateStaffProfileSchema = partialWithoutDefaults(
  z.object({
    ...StaffProfileFields,
    phoneNumber: StaffPhoneNumberSchema.nullable().optional(),
    photoDataUrl: z
      .string()
      .max(220_000)
      .regex(/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/)
      .nullable()
      .optional(),
  }),
).refine((value) => Object.keys(value).length > 0, 'At least one profile field is required');
export type UpdateStaffProfile = z.infer<typeof UpdateStaffProfileSchema>;

export const UpdateStaffStatusSchema = z.object({
  status: StaffLifecycleStatusSchema,
  reason: z.string().trim().min(8).max(500),
});
export type UpdateStaffStatus = z.infer<typeof UpdateStaffStatusSchema>;

export const StaffDirectoryQuerySchema = z.object({
  propertyId: z.string().uuid().optional(),
  status: z.enum(['invited', 'active', 'suspended', 'inactive']).optional(),
  role: StaffRoleSchema.optional(),
  search: z.string().trim().max(160).optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type StaffDirectoryQuery = z.infer<typeof StaffDirectoryQuerySchema>;

export const StaffCredentialTokenSchema = z.object({
  token: z.string().regex(/^hqs_(invite|reset|pin)_[A-Za-z0-9_-]{43}$/),
});
export type StaffCredentialToken = z.infer<typeof StaffCredentialTokenSchema>;

export const AcceptStaffCredentialSchema = StaffCredentialTokenSchema.extend({
  badgePin: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
  password: z.string().min(12).max(256),
  profile: z
    .object({
      name: StaffProfileFields.name,
      phoneNumber: StaffPhoneNumberSchema.optional(),
      employeeNumber: StaffProfileFields.employeeNumber,
      department: StaffProfileFields.department,
      jobTitle: StaffProfileFields.jobTitle,
    })
    .strict()
    .optional(),
});
export type AcceptStaffCredential = z.infer<typeof AcceptStaffCredentialSchema>;

export const IssueStaffPasswordResetSchema = z.object({
  expiresInHours: z.number().int().min(1).max(24).optional(),
  reason: z.string().trim().min(8).max(500),
});
export type IssueStaffPasswordReset = z.infer<typeof IssueStaffPasswordResetSchema>;

export const StaffSensitiveActionSchema = z.object({
  reason: z.string().trim().min(8).max(500),
});
export type StaffSensitiveAction = z.infer<typeof StaffSensitiveActionSchema>;

export const ChangeStaffPasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(256),
    newPassword: z.string().min(12).max(256),
  })
  .refine((value) => value.currentPassword !== value.newPassword, {
    path: ['newPassword'],
    message: 'New password must be different',
  });
export type ChangeStaffPassword = z.infer<typeof ChangeStaffPasswordSchema>;

export const QrCardSchema = z.object({
  id: z.string().uuid(),
  label: z.string().min(1),
  type: z.enum(['room', 'table', 'outlet']),
  placement: QrPlacementSchema,
  publicRef: z.string().min(1),
  url: z.string().url(),
});
export type QrCard = z.infer<typeof QrCardSchema>;

export const GenerateQrBatchResponseSchema = z.object({
  outletId: z.string().uuid(),
  generated: z.number().int().nonnegative(),
  cards: z.array(QrCardSchema),
  pdfPath: z.string().startsWith('/api/v1/admin/qr/pdf?'),
});
export type GenerateQrBatchResponse = z.infer<typeof GenerateQrBatchResponseSchema>;

/** Front-desk/PMS occupancy sync; the API stores only a keyed name digest. */
export const SyncRoomStaySchema = z.object({
  expectedDeparture: z.iso.datetime({ local: true, offset: true }).optional(),
  roomId: z.string().uuid(),
  guestName: z.string().trim().min(2).max(200),
  folioRef: z.string().trim().min(1).max(128),
  checkedInAt: z.string().datetime().optional(),
});
export type SyncRoomStay = z.infer<typeof SyncRoomStaySchema>;

export const AuditQuerySchema = z
  .object({
    propertyId: z.string().uuid(),
    actorId: z.string().trim().min(1).max(200).optional(),
    action: z.string().trim().min(1).max(200).optional(),
    targetType: z.string().trim().min(1).max(120).optional(),
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
    limit: z.coerce.number().int().min(1).max(200).default(100),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .refine((value) => !value.from || !value.to || value.from <= value.to, {
    path: ['to'],
    message: 'Audit end time must not precede start time',
  });
export type AuditQuery = z.infer<typeof AuditQuerySchema>;

export const StaffTimeoutPolicySchema = z
  .object({
    idleMinutes: z.number().int().min(2).max(240),
    loginHours: z.number().int().min(1).max(168),
    inviteHours: z.number().int().min(1).max(168),
    resetHours: z.number().int().min(1).max(24),
  })
  .strict();
export type StaffTimeoutPolicy = z.infer<typeof StaffTimeoutPolicySchema>;
export const DEFAULT_STAFF_TIMEOUTS: StaffTimeoutPolicy = {
  idleMinutes: 15,
  loginHours: 12,
  inviteHours: 48,
  resetHours: 2,
};
export const SaveStaffTimeoutPolicySchema = z
  .object({
    policy: StaffTimeoutPolicySchema,
    revision: z.number().int().nonnegative(),
  })
  .strict();

// These are the fields consumed by the hosted checkout, folio and NInvoiceX adapters.
// Network destinations stay under deployment control.
const gatewayFields = { secretKey: 'Secret API key', webhookSecret: 'Webhook signing secret' };
const bridgeFields = { token: 'Folio bridge token' };
const invoiceFields = {
  clientId: 'Client ID',
  clientSecret: 'Client secret',
  businessId: 'Business ID',
  supplierEmail: 'Supplier email',
  supplierPhone: 'Supplier phone',
  supplierStreet: 'Street address',
  supplierCity: 'City',
  supplierPostalZone: 'Postal code',
  supplierLga: 'Local government area',
  supplierState: 'State',
};
export const integrationFields = {
  paystack: {
    secretKey: 'Secret API key',
    webhookSecret: 'Webhook signing secret (optional)',
    previousWebhookSecret: 'Previous signing secret during rotation (optional)',
  },
  flutterwave: gatewayFields,
  stripe: gatewayFields,
  opera: bridgeFields,
  protel: bridgeFields,
  cloudbeds: bridgeFields,
  mews: bridgeFields,
  'nibss-sandbox': invoiceFields,
  'nibss-live': invoiceFields,
};
export type IntegrationService = keyof typeof integrationFields;
export const IntegrationServiceSchema = z.enum(
  Object.keys(integrationFields) as [IntegrationService, ...IntegrationService[]],
);
export const privateIntegrationField = (field: string) =>
  ['secretKey', 'webhookSecret', 'previousWebhookSecret', 'token', 'clientSecret'].includes(field);
export const IntegrationWriteSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    values: z.record(
      z.string().max(40),
      z
        .string()
        .trim()
        .min(1)
        .max(2048)
        .regex(/^[^\p{Cc}]+$/u),
    ),
  })
  .strict();
export type IntegrationWrite = z.infer<typeof IntegrationWriteSchema>;
export interface IntegrationStatus {
  revision: number;
  fields: Record<string, string>;
  endpointReady: boolean;
  serverConfigured: boolean;
}
