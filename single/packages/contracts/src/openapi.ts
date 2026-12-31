import {
  SaveNotificationTemplateSchema,
  PreviewNotificationTemplateSchema,
  SaveNotificationRuleSchema,
  NotificationHistoryQuerySchema,
  NotificationRetrySchema,
} from './schemas/notification-centre.js';
import {
  SaveSmsChannelSchema,
  SmsTestSchema,
  SmsVerifySchema,
  EmailConnectionTestSchema,
} from './schemas/notification-settings.js';
import {
  ReportGenerateSchema,
  ReportScheduleSchema,
  ReportScheduleUpdateSchema,
  ReportQuerySchema,
  ReportRecipientSchema,
  ReportEmailSchema,
  ReportVerificationSchema,
  ReportWebhookSchema,
} from './schemas/reports.js';
import {
  StaffIdIssueSchema,
  StaffIdExportSchema,
  StaffBadgePinSchema,
  StaffBadgePolicySchema,
  CorporateSsoConfigSchema,
  ChangeOwnBadgePinSchema,
} from './schemas/staff-access.js';
import { UpdateStaffAuthAppearanceSchema } from './schemas/staff-auth-theme.js';
import {
  PublicAuthBrandingSchema,
  PublicGuestAppearanceSchema,
  BrandAssetKindSchema,
  BrandAssetUploadSchema,
  BrandRevisionSchema,
  UpdateBrandSettingsSchema,
} from './schemas/brand.js';
import {
  extendZodWithOpenApi,
  OpenAPIRegistry,
  OpenApiGeneratorV3,
} from '@asteasolutions/zod-to-openapi';
import {
  QrTokenSchema,
  SessionResponseSchema,
  UpdateSessionCurrencySchema,
  UpdateSessionLanguageSchema,
} from './schemas/qr-session.js';
import { GuestPropertyContextSchema, CurrencyDisplayInputSchema } from './schemas/property.js';
import { UpdateStaffAppearanceSchema } from './schemas/staff-appearance.js';
import {
  QrDesignSettingsSchema,
  UpdateQrDesignSchema,
  QrDesignPreviewQuerySchema,
  QrDesignPreviewSchema,
  QrExportQuerySchema,
  QrPdfQuerySchema,
} from './schemas/qr-design.js';
import {
  MfaConfirmationSchema,
  MfaEnrollmentSchema,
  MfaStepUpSchema,
  BadgeLoginSchema,
  CreateStaffBadgeSchema,
  PasskeySignInSchema,
  PasskeyRegistrationSchema,
  RefreshSessionSchema,
  SsoExchangeSchema,
  SsoStatusSchema,
  StaffLoginSchema,
  StaffSuperAdminSetupSchema,
  StaffSuperAdminSetupStatusSchema,
  MobileStaffLoginSchema,
  MobileStaffRefreshSchema,
} from './schemas/auth.js';
import {
  ScimListResponseSchema,
  ScimPatchSchema,
  ScimUserInputSchema,
  ScimUserResourceSchema,
} from './schemas/scim.js';
import { LanguageTagSchema } from './schemas/language.js';
import { GetMenuQuerySchema, MenuItemDetailSchema, MenuResponseSchema } from './schemas/menu.js';
import { CartItemInputSchema, CartResponseSchema } from './schemas/cart.js';
import {
  IdempotencyKeySchema,
  PlaceOrderInputSchema,
  PlaceOrderResponseSchema,
} from './schemas/order.js';
import { CreatePaymentIntentInputSchema, PaymentIntentResponseSchema } from './schemas/payment.js';
import {
  FirsBlockSchema,
  FirsClearanceOverrideSchema,
  FirsRecordQuerySchema,
} from './schemas/firs.js';
import { z } from './zod.js';
import { UpdateGuestExperienceSchema } from './schemas/guest-presentation.js';
import {
  BindOutletMenuItemSchema,
  AuditQuerySchema,
  AcceptStaffCredentialSchema,
  ChangeStaffPasswordSchema,
  CreateStaffInvitationSchema,
  CreateMenuItemSchema,
  CreateMenuRecommendationSchema,
  CreateMenuItemTranslationSchema,
  CreateOutletSchema,
  CreatePropertySchema,
  CreatePromotionSchema,
  CreateRoomSchema,
  CreateTableSchema,
  DaypartOverrideInputSchema,
  GenerateQrBatchResponseSchema,
  GenerateQrBatchSchema,
  RotateQrBatchSchema,
  SyncRoomStaySchema,
  UpdateMenuItemSchema,
  ProductWorkspaceUpdateSchema,
  UpdateOutletMenuItemSchema,
  UpdateOutletSchema,
  UpdatePropertySchema,
  UpdatePromotionSchema,
  UpdateAllergenPolicySchema,
  RetentionPolicySchema,
  FinancialArchiveMetadataSchema,
  PropertyIntegrationConfigSchema,
  FirsProviderConfigInputSchema,
  IssueStaffPasswordResetSchema,
  StaffCredentialTokenSchema,
  StaffDirectoryQuerySchema,
  StaffSensitiveActionSchema,
  UpdateStaffProfileSchema,
  UpdateStaffStatusSchema,
} from './schemas/admin.js';
import { WebVitalSchema } from './schemas/telemetry.js';
import {
  AllergyMessageInputSchema,
  AllergyMessageSchema,
  CreateServiceRequestSchema,
  ConfirmDeliveryProofSchema,
  CreateDeliveryProofUploadSchema,
  DeliveryProofSchema,
  DeliveryProofUploadResponseSchema,
  DeliveryExceptionInputSchema,
  OrderReviewInputSchema,
  OrderReviewSchema,
  ServiceRequestSchema,
  ServiceOfferSchema,
} from './schemas/experience.js';
import {
  AnalyticsRangeSchema,
  CreateStaffShiftSchema,
  PropertyAnalyticsSchema,
  ScheduleRangeSchema,
  StaffShiftSchema,
  UpdateStaffShiftSchema,
} from './schemas/operations.js';
import {
  CreateWebhookSubscriptionSchema,
  UpdateWebhookSubscriptionSchema,
} from './schemas/webhook.js';
import { WarehouseExportQuerySchema, WarehouseExportResponseSchema } from './schemas/warehouse.js';
import { ReservationHandoffResponseSchema } from './schemas/reservation.js';
import {
  AdjustLoyaltyPointsSchema,
  CreateLoyaltyAccountSchema,
  LoyaltyCredentialsSchema,
  MobileLoyaltyEntrySchema,
  MobileLoyaltyLoginSchema,
  MobileLoyaltyProfileSchema,
  MobileLoyaltySessionResponseSchema,
} from './schemas/loyalty.js';
import {
  BusinessDayQuerySchema,
  CloseBusinessDaySchema,
  CreateBudgetSchema,
  CreateCashMovementSchema,
  CreateExpenseCategorySchema,
  CreateExpenseSchema,
  CreateMenuCategorySchema,
  CreateRecurringExpenseSchema,
  CreateSupplierSchema,
  DecideExpenseSchema,
  ExpenseRangeSchema,
  MergeTablesSchema,
  OpenBusinessDaySchema,
  SplitTablesSchema,
  TransferOrderTableSchema,
  UpdateBudgetSchema,
  UpdateExpenseCategorySchema,
  UpdateExpenseSchema,
  UpdateMenuCategorySchema,
  UpdateRecurringExpenseSchema,
  UpdateSupplierSchema,
} from './schemas/restaurant.js';

extendZodWithOpenApi(z);

export const registry = new OpenAPIRegistry();

/** Shared components */
registry.register('LanguageTag', LanguageTagSchema);
registry.registerComponent('securitySchemes', 'staffBearer', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
});
registry.registerComponent('securitySchemes', 'scimBearer', {
  type: 'http',
  scheme: 'bearer',
});
registry.registerComponent('securitySchemes', 'mobileLoyaltyBearer', {
  type: 'http',
  scheme: 'bearer',
});
const adminSecurity = [{ staffBearer: [] }];
const idParams = z.object({ id: z.string().uuid() });
const StaffSetupResponseSchema = z.object({
  created: z.literal(true),
  user: z.object({
    id: z.string().uuid(),
    email: z.string().email(),
    name: z.string(),
  }),
  role: z.literal('group_admin'),
  mfaEnrollmentRequired: z.literal(true),
});
const LoyaltyAccountResponseSchema = z.object({
  id: z.string().uuid(),
  propertyId: z.string().uuid(),
  memberCode: z.string(),
  name: z.string(),
  pointsBalance: z.number().int(),
  status: z.string(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/admin/menu-items/{id}/history',
  tags: ['admin'],
  summary: 'Read the latest 100 product and outlet change audit entries',
  security: adminSecurity,
  request: { params: idParams },
  responses: {
    200: { description: 'Product change history, newest first' },
    403: { description: 'Out of role scope' },
    404: { description: 'Product not found' },
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/auth/branding',
  tags: ['Auth'],
  summary: 'Public hotel logos and browser identity for authentication pages',
  responses: {
    200: {
      description: 'Only the configured hotel public brand assets',
      content: { 'application/json': { schema: PublicAuthBrandingSchema } },
    },
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/auth/guest-appearance',
  tags: ['auth'],
  summary: 'Public hotel default guest design and branding, without outlet overrides or staff data',
  responses: {
    200: {
      description: 'Public guest appearance',
      content: { 'application/json': { schema: PublicGuestAppearanceSchema } },
    },
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/staff/appearance',
  tags: ['staff'],
  summary: 'Read the saved staff portal theme for the authenticated hotel scope',
  security: adminSecurity,
  responses: {
    200: {
      description: 'Saved theme',
      content: { 'application/json': { schema: UpdateStaffAppearanceSchema } },
    },
    401: { description: 'Authentication required' },
    403: { description: 'Hotel assignment required' },
  },
});
registry.registerPath({
  method: 'put',
  path: '/api/v1/staff/appearance',
  tags: ['superadmin'],
  summary: 'Save and audit the active staff theme across the hotel super admin scope',
  security: adminSecurity,
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: UpdateStaffAppearanceSchema } },
    },
  },
  responses: {
    200: {
      description: 'Theme saved',
      content: { 'application/json': { schema: UpdateStaffAppearanceSchema } },
    },
    400: { description: 'Unsupported theme or unexpected input' },
    401: { description: 'Authentication required' },
    403: { description: 'Hotel super admin role required' },
  },
});

for (const method of ['get', 'put'] as const) {
  registry.registerPath({
    method,
    path: '/api/v1/staff/auth-appearance',
    tags: ['superadmin'],
    summary:
      method === 'get'
        ? 'Read the active staff authentication theme'
        : 'Save and audit the staff authentication theme across the owner hotel scope',
    security: adminSecurity,
    ...(method === 'put'
      ? {
          request: {
            body: {
              required: true,
              content: { 'application/json': { schema: UpdateStaffAuthAppearanceSchema } },
            },
          },
        }
      : {}),
    responses: {
      200: {
        description: 'Authentication appearance',
        content: { 'application/json': { schema: UpdateStaffAuthAppearanceSchema } },
      },
      400: { description: 'Unsupported theme or unexpected input' },
      401: { description: 'Authentication required' },
      403: { description: 'Hotel super admin role required' },
    },
  });
}

registry.registerPath({
  method: 'get',
  path: '/api/v1/auth/setup/status',
  tags: ['auth'],
  summary: 'Report one-time hotel super-admin setup availability',
  responses: {
    200: {
      description: 'Setup availability without setup-code disclosure',
      content: { 'application/json': { schema: StaffSuperAdminSetupStatusSchema } },
    },
    429: { description: 'Per-client setup status rate limit exceeded' },
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/superadmin/overview',
  tags: ['superadmin'],
  summary: 'Return the single-Super Admin command overview',
  security: adminSecurity,
  responses: {
    200: {
      description: 'Hotel-wide operations, staff, finance exception, property and audit summary',
      content: {
        'application/json': {
          schema: z.object({
            generatedAt: z.coerce.date(),
            scope: z.object({ mode: z.literal('single_hotel'), properties: z.number().int() }),
            navigation: z.object({ staffPortalOrigin: z.string().url() }),
            metrics: z.object({
              activeOrders: z.number().int(),
              atRiskOrders: z.number().int(),
              completedOrders24h: z.number().int(),
              revenue24h: z.array(
                z.object({ currency: z.string(), amountMinor: z.number().int() }),
              ),
              openServiceRequests: z.number().int(),
              activeStaff: z.number().int(),
              pendingManagerActions: z.number().int(),
              openBusinessDays: z.number().int(),
              failedPrintJobs: z.number().int(),
              blockedInvoices: z.number().int(),
            }),
            properties: z.array(z.record(z.string(), z.unknown())),
            recentOrders: z.array(z.record(z.string(), z.unknown())),
            recentAudit: z.array(z.record(z.string(), z.unknown())),
          }),
        },
      },
    },
    401: { description: 'Authentication required' },
    403: { description: 'Hotel Super Admin role required' },
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/setup',
  tags: ['auth'],
  summary: 'Atomically create the first hotel super administrator',
  request: {
    body: { content: { 'application/json': { schema: StaffSuperAdminSetupSchema } } },
  },
  responses: {
    201: {
      description: 'First hotel super administrator created; MFA enrollment is required',
      content: { 'application/json': { schema: StaffSetupResponseSchema } },
    },
    403: { description: 'Setup code rejected or first-account setup is permanently closed' },
    409: { description: 'The email address already belongs to an account' },
    429: { description: 'Per-client setup attempt rate limit exceeded' },
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/login',
  tags: ['auth'],
  summary: 'Create a staff session with password and required TOTP assurance',
  request: { body: { content: { 'application/json': { schema: StaffLoginSchema } } } },
  responses: {
    200: { description: 'Staff access token, identity, and HttpOnly rotating refresh cookie' },
    401: { description: 'Credentials or authenticator code rejected' },
    403: { description: 'Privileged staff must enroll an authenticator' },
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/passkeys/authentication/options',
  tags: ['auth'],
  summary: 'Begin a discoverable passkey sign-in ceremony',
  responses: { 200: { description: 'One-use WebAuthn challenge and browser options' } },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/passkeys/authentication/verify',
  tags: ['auth'],
  summary: 'Verify a passkey assertion or complete the Director authenticator challenge',
  request: { body: { content: { 'application/json': { schema: PasskeySignInSchema } } } },
  responses: {
    200: {
      description:
        'Director authenticator challenge with optional setup, or a staff session with a rotating HttpOnly refresh cookie',
    },
    401: { description: 'Challenge or authenticator verification failed' },
  },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/passkeys/registration/options',
  tags: ['auth'],
  summary: 'Begin passkey registration for the authenticated staff member',
  security: adminSecurity,
  responses: {
    200: { description: 'One-use WebAuthn registration challenge and browser options' },
  },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/passkeys/registration/verify',
  tags: ['auth'],
  summary: 'Verify and store a passkey for the authenticated staff member',
  security: adminSecurity,
  request: { body: { content: { 'application/json': { schema: PasskeyRegistrationSchema } } } },
  responses: { 200: { description: 'Registered passkey metadata' } },
});
registry.registerPath({
  method: 'get',
  path: '/api/v1/auth/passkeys',
  tags: ['auth'],
  summary: 'List the authenticated staff member’s passkeys',
  security: adminSecurity,
  responses: { 200: { description: 'Passkey metadata without public keys' } },
});
registry.registerPath({
  method: 'delete',
  path: '/api/v1/auth/passkeys/{id}',
  tags: ['auth'],
  summary: 'Remove one of the authenticated staff member’s passkeys',
  security: adminSecurity,
  request: { params: z.object({ id: z.string().min(1) }) },
  responses: { 200: { description: 'Passkey removed' } },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/badge/login',
  tags: ['auth'],
  summary: 'Authenticate a shared-terminal staff badge and separate PIN',
  request: { body: { content: { 'application/json': { schema: BadgeLoginSchema } } } },
  responses: {
    200: { description: 'Staff access token, identity, and HttpOnly rotating refresh cookie' },
    401: { description: 'Badge, PIN, or required authenticator code is invalid' },
  },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/credentials/inspect',
  tags: ['auth', 'staff-management'],
  summary: 'Inspect a one-use staff invitation or password-reset credential',
  request: { body: { content: { 'application/json': { schema: StaffCredentialTokenSchema } } } },
  responses: {
    200: { description: 'Credential purpose, staff identity, and expiry' },
    401: { description: 'Credential is invalid, consumed, revoked, or expired' },
  },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/credentials/badge-pin',
  tags: ['auth', 'staff-management'],
  summary: 'Choose a staff badge PIN with a single-use email link',
  request: {
    body: {
      content: {
        'application/json': {
          schema: StaffCredentialTokenSchema.extend({
            badgePin: z.string().regex(/^\d{6}$/),
          }).strict(),
        },
      },
    },
  },
  responses: {
    200: { description: 'Badge PIN set' },
    400: { description: 'Invalid PIN' },
    401: { description: 'Invalid or expired badge setup link' },
  },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/credentials/complete',
  tags: ['auth', 'staff-management'],
  summary: 'Accept an invitation or complete a password reset exactly once',
  request: { body: { content: { 'application/json': { schema: AcceptStaffCredentialSchema } } } },
  responses: {
    200: { description: 'Credential completed; prior sessions remain revoked' },
    401: { description: 'Credential is invalid, consumed, revoked, or expired' },
  },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/password/change',
  tags: ['auth', 'staff-management'],
  summary: 'Change the current staff password and revoke all refresh sessions',
  security: adminSecurity,
  request: { body: { content: { 'application/json': { schema: ChangeStaffPasswordSchema } } } },
  responses: { 200: { description: 'Password changed and sessions revoked' } },
});
registry.registerPath({
  method: 'get',
  path: '/api/v1/auth/sessions',
  tags: ['auth', 'staff-management'],
  summary: 'List the current staff member’s active refresh-session families',
  security: adminSecurity,
  responses: { 200: { description: 'Active session metadata without token hashes' } },
});
registry.registerPath({
  method: 'delete',
  path: '/api/v1/auth/sessions',
  tags: ['auth', 'staff-management'],
  summary: 'Revoke every active session for the current staff member',
  security: adminSecurity,
  responses: { 200: { description: 'All refresh-session families revoked' } },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/admin/staff',
  tags: ['staff-management'],
  summary: 'Search a property-scoped staff directory',
  security: adminSecurity,
  request: { query: StaffDirectoryQuerySchema },
  responses: { 200: { description: 'Cursor-ready staff records and lifecycle totals' } },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/staff/invitations',
  tags: ['staff-management'],
  summary: 'Invite staff using the Super Admin’s MFA-authenticated login session',
  security: adminSecurity,
  request: { body: { content: { 'application/json': { schema: CreateStaffInvitationSchema } } } },
  responses: {
    201: { description: 'Invited identity and one-use activation URL' },
    403: { description: 'Owner access, property scope or MFA assurance is missing' },
  },
});
registry.registerPath({
  method: 'patch',
  path: '/api/v1/admin/staff/{id}/profile',
  tags: ['staff-management'],
  summary: 'Update employment metadata for an in-scope staff member',
  security: adminSecurity,
  request: {
    params: idParams,
    body: { content: { 'application/json': { schema: UpdateStaffProfileSchema } } },
  },
  responses: { 200: { description: 'Updated staff profile' } },
});
registry.registerPath({
  method: 'patch',
  path: '/api/v1/admin/staff/{id}/status',
  tags: ['staff-management'],
  summary: 'Activate, suspend, or deactivate a staff identity with a reason',
  security: adminSecurity,
  request: {
    params: idParams,
    body: { content: { 'application/json': { schema: UpdateStaffStatusSchema } } },
  },
  responses: {
    200: { description: 'Lifecycle state changed and access revoked where required' },
    409: { description: 'The operation would remove the last active administrator' },
  },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/staff/{id}/password-reset',
  tags: ['staff-management'],
  summary: 'Issue a one-use password reset and revoke existing sessions',
  security: adminSecurity,
  request: {
    params: idParams,
    body: { content: { 'application/json': { schema: IssueStaffPasswordResetSchema } } },
  },
  responses: { 201: { description: 'One-use password reset URL and expiry' } },
});
for (const operation of [
  { method: 'post' as const, suffix: 'mfa-reset', summary: 'Reset staff MFA enrollment' },
  { method: 'delete' as const, suffix: 'sessions', summary: 'Revoke all staff sessions' },
]) {
  registry.registerPath({
    method: operation.method,
    path: `/api/v1/admin/staff/{id}/${operation.suffix}`,
    tags: ['staff-management'],
    summary: operation.summary,
    security: adminSecurity,
    request: {
      params: idParams,
      body: { content: { 'application/json': { schema: StaffSensitiveActionSchema } } },
    },
    responses: { 200: { description: 'Sensitive credential action completed and audited' } },
  });
}
registry.registerPath({
  method: 'get',
  path: '/api/v1/admin/staff/{id}/sessions',
  tags: ['staff-management'],
  summary: 'List active session families for an in-scope staff member',
  security: adminSecurity,
  request: { params: idParams },
  responses: { 200: { description: 'Active session metadata without secrets' } },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/users/{id}/badges',
  tags: ['admin', 'auth'],
  summary: 'Issue a revocable staff badge and return its QR credential once',
  security: adminSecurity,
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: { content: { 'application/json': { schema: CreateStaffBadgeSchema } } },
  },
  responses: { 201: { description: 'Badge metadata, one-time credential, and QR data URL' } },
});
registry.registerPath({
  method: 'get',
  path: '/api/v1/admin/users/{id}/badges',
  tags: ['admin', 'auth'],
  summary: 'List revocable badge metadata for a staff member',
  security: adminSecurity,
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: { 200: { description: 'Badge metadata without credential or PIN hashes' } },
});
registry.registerPath({
  method: 'delete',
  path: '/api/v1/admin/badges/{id}',
  tags: ['admin', 'auth'],
  summary: 'Revoke a staff badge immediately',
  security: adminSecurity,
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: { 200: { description: 'Badge revoked' } },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/admin/properties/{id}/retention-policy',
  tags: ['admin'],
  summary: 'Read the effective property retention policy',
  security: adminSecurity,
  request: { params: idParams },
  responses: {
    200: {
      description: 'Effective retention policy',
      content: { 'application/json': { schema: RetentionPolicySchema } },
    },
  },
});

for (const integration of [
  {
    path: '/api/v1/admin/properties/{id}/integrations',
    summary: 'Read effective PMS, PSP, and kitchen-printer integration configuration',
    schema: PropertyIntegrationConfigSchema,
  },
  {
    path: '/api/v1/admin/properties/{id}/integrations/firs',
    summary: 'Read effective FIRS provider configuration and disabled state',
    schema: FirsProviderConfigInputSchema,
  },
]) {
  registry.registerPath({
    method: 'get',
    path: integration.path,
    tags: ['admin'],
    summary: integration.summary,
    security: adminSecurity,
    request: { params: idParams },
    responses: {
      200: {
        description: 'Effective property integration configuration',
        content: { 'application/json': { schema: integration.schema } },
      },
    },
  });
}

registry.registerPath({
  method: 'get',
  path: '/api/v1/admin/properties/{id}/financial-archives',
  tags: ['admin'],
  summary: 'List integrity and retention metadata for annual financial archives',
  security: adminSecurity,
  request: { params: idParams },
  responses: {
    200: {
      description: 'Annual archive metadata',
      content: { 'application/json': { schema: z.array(FinancialArchiveMetadataSchema) } },
    },
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/properties/{id}/financial-archives/{year}',
  tags: ['admin'],
  summary: 'Idempotently archive one completed financial year',
  security: adminSecurity,
  request: {
    params: z.object({ id: z.string().uuid(), year: z.coerce.number().int().min(2000) }),
  },
  responses: {
    200: {
      description: 'Created or existing annual archive metadata',
      content: { 'application/json': { schema: FinancialArchiveMetadataSchema } },
    },
  },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/mfa/enroll',
  tags: ['auth'],
  summary: 'Start password-reauthenticated TOTP enrollment',
  request: { body: { content: { 'application/json': { schema: MfaEnrollmentSchema } } } },
  responses: { 200: { description: 'Short-lived TOTP provisioning secret and URI' } },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/mfa/confirm',
  tags: ['auth'],
  summary: 'Confirm TOTP enrollment and create an MFA-assured session',
  request: { body: { content: { 'application/json': { schema: MfaConfirmationSchema } } } },
  responses: {
    200: { description: 'Staff access token, identity, and HttpOnly rotating refresh cookie' },
  },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/mfa/step-up',
  tags: ['auth'],
  summary: 'Issue a five-minute user-bound proof after fresh TOTP verification',
  security: adminSecurity,
  request: { body: { content: { 'application/json': { schema: MfaStepUpSchema } } } },
  responses: { 200: { description: 'Short-lived step-up token' } },
});
for (const path of ['/api/v1/auth/refresh', '/api/v1/auth/logout'] as const) {
  registry.registerPath({
    method: 'post',
    path,
    tags: ['auth'],
    summary:
      path === '/api/v1/auth/refresh'
        ? 'Rotate the HttpOnly staff refresh cookie and preserve MFA assurance'
        : 'Revoke a staff refresh-token family',
    request: { body: { content: { 'application/json': { schema: RefreshSessionSchema } } } },
    responses: { 200: { description: 'Session operation completed' } },
  });
}

registry.registerPath({
  method: 'post',
  path: '/api/v1/loyalty/balance',
  tags: ['guest', 'loyalty'],
  summary: 'Authenticate a membership and return its points balance',
  request: {
    body: { content: { 'application/json': { schema: LoyaltyCredentialsSchema } } },
  },
  responses: {
    201: { description: 'Current balance and point valuation' },
    401: { description: 'Membership code or PIN is invalid' },
  },
});

const mobileSecurity = [{ mobileLoyaltyBearer: [] }];
registry.registerPath({
  method: 'post',
  path: '/api/v1/mobile/loyalty/sessions',
  tags: ['mobile', 'loyalty'],
  summary: 'Exchange property and membership credentials for a revocable mobile session',
  request: { body: { content: { 'application/json': { schema: MobileLoyaltyLoginSchema } } } },
  responses: {
    201: {
      description: 'Mobile loyalty session',
      content: { 'application/json': { schema: MobileLoyaltySessionResponseSchema } },
    },
    401: { description: 'Property, membership code, or PIN is invalid' },
    429: { description: 'Too many sign-in attempts' },
  },
});
registry.registerPath({
  method: 'get',
  path: '/api/v1/mobile/loyalty/profile',
  tags: ['mobile', 'loyalty'],
  summary: 'Return the authenticated member profile and current points balance',
  security: mobileSecurity,
  responses: {
    200: {
      description: 'Current loyalty profile',
      content: { 'application/json': { schema: MobileLoyaltyProfileSchema } },
    },
    401: { description: 'Mobile session is invalid or expired' },
  },
});
registry.registerPath({
  method: 'get',
  path: '/api/v1/mobile/loyalty/entries',
  tags: ['mobile', 'loyalty'],
  summary: 'Return up to 50 recent points ledger entries',
  security: mobileSecurity,
  responses: {
    200: {
      description: 'Recent loyalty activity',
      content: { 'application/json': { schema: z.array(MobileLoyaltyEntrySchema) } },
    },
  },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/mobile/loyalty/reservation-handoff',
  tags: ['mobile', 'pms'],
  summary: 'Record a native-app handoff and return the configured PMS booking URL',
  security: mobileSecurity,
  responses: {
    201: {
      description: 'HTTPS PMS or booking-engine destination',
      content: { 'application/json': { schema: ReservationHandoffResponseSchema } },
    },
    404: { description: 'Online reservations are not configured' },
  },
});
registry.registerPath({
  method: 'delete',
  path: '/api/v1/mobile/loyalty/session',
  tags: ['mobile', 'loyalty'],
  summary: 'Revoke the current mobile loyalty session',
  security: mobileSecurity,
  responses: { 200: { description: 'Session revoked' } },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/reservations/handoff',
  tags: ['guest', 'pms'],
  summary: 'Record a QR-guest handoff and return the configured PMS booking URL',
  responses: {
    201: {
      description: 'HTTPS PMS or booking-engine destination',
      content: { 'application/json': { schema: ReservationHandoffResponseSchema } },
    },
    404: { description: 'Online reservations are not configured' },
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/admin/properties/{id}/loyalty',
  tags: ['admin', 'loyalty'],
  summary: 'List property loyalty accounts without PIN hashes',
  security: adminSecurity,
  request: { params: idParams },
  responses: {
    200: {
      description: 'Property loyalty accounts',
      content: { 'application/json': { schema: z.array(LoyaltyAccountResponseSchema) } },
    },
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/properties/{id}/loyalty',
  tags: ['admin', 'loyalty'],
  summary: 'Create a property loyalty account',
  security: adminSecurity,
  request: {
    params: idParams,
    body: { content: { 'application/json': { schema: CreateLoyaltyAccountSchema } } },
  },
  responses: {
    201: {
      description: 'Loyalty account created',
      content: { 'application/json': { schema: LoyaltyAccountResponseSchema } },
    },
  },
});

registry.registerPath({
  method: 'patch',
  path: '/api/v1/admin/properties/{id}/loyalty/{accountId}/points',
  tags: ['admin', 'loyalty'],
  summary: 'Apply an idempotent, reasoned points adjustment',
  security: adminSecurity,
  request: {
    params: z.object({ id: z.string().uuid(), accountId: z.string().uuid() }),
    body: { content: { 'application/json': { schema: AdjustLoyaltyPointsSchema } } },
  },
  responses: {
    200: {
      description: 'Adjusted loyalty account',
      content: { 'application/json': { schema: LoyaltyAccountResponseSchema } },
    },
  },
});

const webhookParams = z.object({ id: z.string().uuid(), subscriptionId: z.string().uuid() });

registry.registerPath({
  method: 'get',
  path: '/api/v1/admin/properties/{id}/warehouse-export',
  tags: ['admin', 'integrations', 'warehouse'],
  summary: 'Export a privacy-minimized operational dataset with an opaque cursor',
  security: adminSecurity,
  request: { params: idParams, query: WarehouseExportQuerySchema },
  responses: {
    200: {
      description: 'Versioned at-least-once dataset page',
      content: { 'application/json': { schema: WarehouseExportResponseSchema } },
    },
    400: { description: 'Invalid or malformed cursor' },
  },
});
const WebhookSubscriptionResponseSchema = z.object({
  id: z.string().uuid(),
  propertyId: z.string().uuid(),
  name: z.string(),
  url: z.string().url(),
  events: z.array(z.string()),
  status: z.enum(['active', 'disabled']),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
  secret: z.string().optional().describe('Returned only at creation or rotation'),
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/admin/properties/{id}/webhooks',
  tags: ['integrations'],
  summary: 'List public webhook subscriptions',
  security: adminSecurity,
  request: { params: idParams },
  responses: {
    200: {
      description: 'Subscriptions without signing secrets',
      content: { 'application/json': { schema: z.array(WebhookSubscriptionResponseSchema) } },
    },
  },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/properties/{id}/webhooks',
  tags: ['integrations'],
  summary: 'Create a public webhook subscription',
  security: adminSecurity,
  request: {
    params: idParams,
    body: { content: { 'application/json': { schema: CreateWebhookSubscriptionSchema } } },
  },
  responses: {
    201: {
      description: 'Subscription and one-time signing secret',
      content: { 'application/json': { schema: WebhookSubscriptionResponseSchema } },
    },
  },
});
registry.registerPath({
  method: 'patch',
  path: '/api/v1/admin/properties/{id}/webhooks/{subscriptionId}',
  tags: ['integrations'],
  summary: 'Update or disable a public webhook subscription',
  security: adminSecurity,
  request: {
    params: webhookParams,
    body: { content: { 'application/json': { schema: UpdateWebhookSubscriptionSchema } } },
  },
  responses: {
    200: {
      description: 'Updated subscription',
      content: { 'application/json': { schema: WebhookSubscriptionResponseSchema } },
    },
  },
});
registry.registerPath({
  method: 'delete',
  path: '/api/v1/admin/properties/{id}/webhooks/{subscriptionId}',
  tags: ['integrations'],
  summary: 'Delete a public webhook subscription',
  security: adminSecurity,
  request: { params: webhookParams },
  responses: { 200: { description: 'Subscription deleted' } },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/properties/{id}/webhooks/{subscriptionId}/rotate-secret',
  tags: ['integrations'],
  summary: 'Rotate and return a webhook signing secret once',
  security: adminSecurity,
  request: { params: webhookParams },
  responses: {
    201: {
      description: 'Subscription and replacement one-time signing secret',
      content: { 'application/json': { schema: WebhookSubscriptionResponseSchema } },
    },
  },
});
registry.registerPath({
  method: 'get',
  path: '/api/v1/admin/properties/{id}/webhooks/{subscriptionId}/deliveries',
  tags: ['integrations'],
  summary: 'Inspect recent webhook deliveries and dead letters',
  security: adminSecurity,
  request: {
    params: webhookParams,
    query: z.object({
      status: z.enum(['pending', 'delivered', 'dead_letter', 'cancelled']).optional(),
    }),
  },
  responses: { 200: { description: 'Up to 100 recent deliveries' } },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/properties/{id}/webhooks/deliveries/{deliveryId}/replay',
  tags: ['integrations'],
  summary: 'Replay a pending or dead-letter webhook delivery',
  security: adminSecurity,
  request: { params: z.object({ id: z.string().uuid(), deliveryId: z.string().uuid() }) },
  responses: { 201: { description: 'Delivery reset to pending' } },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/auth/sso/status',
  tags: ['auth'],
  summary: 'Report whether server-side OIDC is configured',
  responses: {
    200: {
      description: 'SSO availability',
      content: { 'application/json': { schema: SsoStatusSchema } },
    },
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/admin/audit',
  tags: ['admin', 'audit'],
  summary: 'Query immutable property-scoped audit history',
  security: adminSecurity,
  request: { query: AuditQuerySchema },
  responses: {
    200: { description: 'Newest-first filtered audit records' },
    403: { description: 'Property scope is outside the administrator assignment' },
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/scim/v2/Users',
  tags: ['scim'],
  summary: 'List or filter property-scoped staff identities',
  security: [{ scimBearer: [] }],
  request: {
    query: z.object({
      filter: z.string().optional(),
      startIndex: z.coerce.number().int().positive().optional(),
      count: z.coerce.number().int().min(0).max(100).optional(),
    }),
  },
  responses: {
    200: {
      description: 'SCIM list response',
      content: { 'application/scim+json': { schema: ScimListResponseSchema } },
    },
    401: { description: 'Invalid SCIM bearer token' },
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/scim/v2/Users',
  tags: ['scim'],
  summary: 'Provision or reconcile a staff identity',
  security: [{ scimBearer: [] }],
  request: { body: { content: { 'application/scim+json': { schema: ScimUserInputSchema } } } },
  responses: {
    201: {
      description: 'SCIM user',
      content: { 'application/scim+json': { schema: ScimUserResourceSchema } },
    },
  },
});

for (const method of ['get', 'put', 'patch', 'delete'] as const) {
  registry.registerPath({
    method,
    path: '/api/v1/scim/v2/Users/{id}',
    tags: ['scim'],
    summary: `${method.toUpperCase()} a property-scoped SCIM staff identity`,
    security: [{ scimBearer: [] }],
    request: {
      params: idParams,
      ...(method === 'put'
        ? { body: { content: { 'application/scim+json': { schema: ScimUserInputSchema } } } }
        : method === 'patch'
          ? { body: { content: { 'application/scim+json': { schema: ScimPatchSchema } } } }
          : {}),
    },
    responses:
      method === 'delete'
        ? { 204: { description: 'Staff identity deactivated' } }
        : {
            200: {
              description: 'SCIM user',
              content: { 'application/scim+json': { schema: ScimUserResourceSchema } },
            },
          },
  });
}

registry.registerPath({
  method: 'get',
  path: '/api/v1/auth/sso/start',
  tags: ['auth'],
  summary: 'Start an OIDC authorization-code flow with PKCE',
  responses: {
    302: { description: 'Redirect to the configured identity provider' },
    503: { description: 'SSO is not configured' },
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/auth/sso/exchange',
  tags: ['auth'],
  summary: 'Exchange a one-time callback code for HotelQR staff tokens',
  request: { body: { content: { 'application/json': { schema: SsoExchangeSchema } } } },
  responses: {
    200: { description: 'HotelQR access and refresh session' },
    401: { description: 'Code is invalid, expired, or already used' },
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/auth/sso/callback',
  tags: ['auth'],
  summary: 'Complete the provider callback and redirect with a one-time HotelQR exchange code',
  request: { query: z.object({ code: z.string(), state: z.string() }) },
  responses: {
    302: { description: 'Redirect to the staff SSO callback route' },
    401: { description: 'State or provider identity rejected' },
  },
});

/** POST /session — FR-GS-001 */
registry.registerPath({
  method: 'post',
  path: '/api/v1/session',
  tags: ['guest'],
  summary: 'Exchange QR token for a guest session',
  request: { body: { content: { 'application/json': { schema: QrTokenSchema } } } },
  responses: {
    200: {
      description: 'Guest session issued',
      content: { 'application/json': { schema: SessionResponseSchema } },
    },
    400: { description: 'Invalid or revoked QR token' },
    429: { description: 'Rate-limited per QR token and per IP' },
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/session/context',
  tags: ['guest'],
  summary: 'Resolve property branding and safe display-currency context for this guest session',
  responses: {
    200: {
      description: 'Guest property context',
      content: { 'application/json': { schema: GuestPropertyContextSchema } },
    },
    401: { description: 'Session required' },
  },
});

registry.registerPath({
  method: 'patch',
  path: '/api/v1/session/currency',
  tags: ['guest'],
  summary: 'Persist a configured display currency without changing settlement currency',
  request: { body: { content: { 'application/json': { schema: UpdateSessionCurrencySchema } } } },
  responses: {
    200: {
      description: 'Updated display context',
      content: { 'application/json': { schema: GuestPropertyContextSchema } },
    },
    404: { description: 'Display currency is not configured' },
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/outlet-menu/{id}/promotions',
  tags: ['admin', 'manager', 'merchandising'],
  summary: 'Create a bounded or recurring local-time promotion for an outlet item',
  security: adminSecurity,
  request: {
    params: idParams,
    body: { content: { 'application/json': { schema: CreatePromotionSchema } } },
  },
  responses: {
    201: { description: 'Promotion created' },
    400: { description: 'Invalid promotional price or schedule' },
  },
});

registry.registerPath({
  method: 'put',
  path: '/api/v1/admin/promotions/{id}',
  tags: ['admin', 'manager', 'merchandising'],
  summary: 'Update or deactivate a promotion',
  security: adminSecurity,
  request: {
    params: idParams,
    body: { content: { 'application/json': { schema: UpdatePromotionSchema } } },
  },
  responses: {
    200: { description: 'Promotion updated' },
    403: { description: 'Out of outlet scope' },
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/outlet-menu/{id}/recommendations',
  tags: ['admin', 'manager', 'merchandising'],
  summary: 'Attach an outlet-scoped upsell or cross-sell recommendation',
  security: adminSecurity,
  request: {
    params: idParams,
    body: { content: { 'application/json': { schema: CreateMenuRecommendationSchema } } },
  },
  responses: {
    201: { description: 'Recommendation saved' },
    400: { description: 'Items are identical or belong to different outlets' },
  },
});

/** POST /payments/intent — FR-PA-002/004. */
registry.registerPath({
  method: 'post',
  path: '/api/v1/payments/intent',
  tags: ['guest'],
  summary: 'Create an idempotent PSP-hosted checkout for card, USSD, or pay-by-bank',
  request: {
    headers: z.object({ 'idempotency-key': IdempotencyKeySchema }),
    body: { content: { 'application/json': { schema: CreatePaymentIntentInputSchema } } },
  },
  responses: {
    200: {
      description: 'Hosted checkout initialized',
      content: { 'application/json': { schema: PaymentIntentResponseSchema } },
    },
    409: { description: 'Idempotency key reused with a different request' },
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/telemetry/web-vitals',
  tags: ['telemetry'],
  summary: 'Record anonymous guest Core Web Vitals',
  request: { body: { content: { 'application/json': { schema: WebVitalSchema } } } },
  responses: { 202: { description: 'Metric accepted' }, 429: { description: 'Rate limited' } },
});

registry.registerPath({
  method: 'patch',
  path: '/api/v1/session/language',
  tags: ['guest'],
  summary: 'Persist the guest session language',
  request: { body: { content: { 'application/json': { schema: UpdateSessionLanguageSchema } } } },
  responses: { 200: { description: 'Language updated' }, 401: { description: 'Session required' } },
});

/** GET /menu — FR-CM-001 */
registry.registerPath({
  method: 'get',
  path: '/api/v1/menu',
  tags: ['guest'],
  summary: 'Outlet menu resolved to guest language and active daypart',
  request: { query: GetMenuQuerySchema },
  responses: {
    200: { description: 'Menu', content: { 'application/json': { schema: MenuResponseSchema } } },
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/menu/item/{id}',
  tags: ['guest'],
  summary: 'Guest-bound menu item detail with modifiers and allergen disclosure',
  request: {
    params: z.object({ id: z.string().uuid() }),
    query: z.object({ lang: LanguageTagSchema.optional() }),
  },
  responses: {
    200: {
      description: 'Menu item detail',
      content: { 'application/json': { schema: MenuItemDetailSchema } },
    },
    404: { description: 'Item is not in the session outlet' },
  },
});

registry.registerPath({
  method: 'put',
  path: '/api/v1/admin/properties/{propertyId}/brand',
  tags: ['admin'],
  security: adminSecurity,
  summary: 'Update identity, accessible colours and typography with revision protection',
  request: {
    params: z.object({ propertyId: z.string().uuid() }),
    body: { content: { 'application/json': { schema: UpdateBrandSettingsSchema } } },
  },
  responses: {
    200: { description: 'Updated brand kit' },
    409: { description: 'Brand revision changed' },
  },
});
registry.registerPath({
  method: 'get',
  path: '/api/v1/admin/properties/{propertyId}/brand',
  tags: ['admin'],
  security: adminSecurity,
  summary: 'Read the property brand kit, revision and uploaded asset metadata',
  request: { params: z.object({ propertyId: z.string().uuid() }) },
  responses: {
    200: { description: 'Saved identity, palette and asset metadata' },
    403: { description: 'Property-wide administrator access required' },
  },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/properties/{propertyId}/brand/assets/{kind}',
  tags: ['admin'],
  security: adminSecurity,
  summary: 'Validate and upload a still PNG/JPEG/WebP brand asset, up to 5 MiB and 25 megapixels',
  request: {
    params: z.object({ propertyId: z.string().uuid(), kind: BrandAssetKindSchema }),
    body: { content: { 'application/json': { schema: BrandAssetUploadSchema } } },
  },
  responses: {
    201: { description: 'Updated brand kit with content-hashed public asset URL' },
    409: { description: 'Brand revision changed' },
  },
});
registry.registerPath({
  method: 'delete',
  path: '/api/v1/admin/properties/{propertyId}/brand/assets/{kind}',
  tags: ['admin'],
  security: adminSecurity,
  summary: 'Remove an uploaded brand asset with revision protection',
  request: {
    params: z.object({ propertyId: z.string().uuid(), kind: BrandAssetKindSchema }),
    body: { content: { 'application/json': { schema: BrandRevisionSchema } } },
  },
  responses: { 200: { description: 'Updated brand kit' } },
});
registry.registerPath({
  method: 'get',
  path: '/api/v1/admin/properties/{propertyId}/brand/kit',
  tags: ['admin'],
  security: adminSecurity,
  summary: 'Download an offline ZIP of uploaded assets, palette, fonts, licences and brand guide',
  request: { params: z.object({ propertyId: z.string().uuid() }) },
  responses: {
    200: {
      description: 'Brand kit ZIP archive',
      content: {
        'application/zip': { schema: z.string().openapi({ type: 'string', format: 'binary' }) },
      },
    },
  },
});
registry.registerPath({
  method: 'get',
  path: '/api/v1/brand-assets/{propertyId}/{kind}/{filename}',
  tags: ['branding'],
  summary: 'Read a public immutable normalized PNG/WebP brand asset',
  request: {
    params: z.object({
      propertyId: z.string().uuid(),
      kind: BrandAssetKindSchema,
      filename: z.string(),
    }),
  },
  responses: {
    200: { description: 'Normalized raster bytes with content-hash cache headers' },
    404: { description: 'Missing asset or obsolete hash' },
  },
});

for (const definition of [
  {
    method: 'post' as const,
    path: '/api/v1/admin/properties',
    schema: CreatePropertySchema,
    summary: 'Create property',
  },
  {
    method: 'put' as const,
    path: '/api/v1/admin/properties/{id}',
    schema: UpdatePropertySchema,
    summary: 'Update property',
  },
  {
    method: 'put' as const,
    path: '/api/v1/admin/properties/{id}/guest-experience',
    schema: UpdateGuestExperienceSchema,
    summary: 'Configure an audited guest design default or an owned outlet override',
  },
  {
    method: 'put' as const,
    path: '/api/v1/admin/properties/{id}/currency-display',
    schema: CurrencyDisplayInputSchema,
    summary: 'Configure audited manual guest display-currency rates',
  },
  {
    method: 'put' as const,
    path: '/api/v1/admin/properties/{id}/allergen-policy',
    schema: UpdateAllergenPolicySchema,
    summary: 'Configure the property allergen jurisdiction and allowed structured tags',
  },
  {
    method: 'put' as const,
    path: '/api/v1/admin/properties/{id}/retention-policy',
    schema: RetentionPolicySchema,
    summary: 'Configure retention independently for each property record class',
  },
  {
    method: 'put' as const,
    path: '/api/v1/admin/properties/{id}/integrations',
    schema: PropertyIntegrationConfigSchema,
    summary: 'Configure property PMS, PSP, and kitchen-printer integrations',
  },
  {
    method: 'put' as const,
    path: '/api/v1/admin/properties/{id}/integrations/firs',
    schema: FirsProviderConfigInputSchema,
    summary: 'Configure property FIRS provider, mode, schedule, and vault reference',
  },
  {
    method: 'post' as const,
    path: '/api/v1/admin/outlets',
    schema: CreateOutletSchema,
    summary: 'Create outlet',
  },
  {
    method: 'put' as const,
    path: '/api/v1/admin/outlets/{id}',
    schema: UpdateOutletSchema,
    summary: 'Update outlet',
  },
  {
    method: 'post' as const,
    path: '/api/v1/admin/rooms',
    schema: CreateRoomSchema,
    summary: 'Create room destination',
  },
  {
    method: 'post' as const,
    path: '/api/v1/admin/tables',
    schema: CreateTableSchema,
    summary: 'Create table destination',
  },
  {
    method: 'post' as const,
    path: '/api/v1/admin/menu-items',
    schema: CreateMenuItemSchema,
    summary: 'Create shared dish',
  },
  {
    method: 'put' as const,
    path: '/api/v1/admin/menu-items/{id}',
    schema: UpdateMenuItemSchema,
    summary: 'Update shared dish',
  },
  {
    method: 'post' as const,
    path: '/api/v1/admin/menu-items/{id}/translations',
    schema: CreateMenuItemTranslationSchema,
    summary: 'Create reviewed translation version',
  },
  {
    method: 'put' as const,
    path: '/api/v1/admin/product-workspace',
    schema: ProductWorkspaceUpdateSchema,
    summary:
      'Atomically update product defaults, assignments and outlet settings with revision checks',
  },
  {
    method: 'post' as const,
    path: '/api/v1/admin/outlet-menu',
    schema: BindOutletMenuItemSchema,
    summary: 'Bind dish to outlet',
  },
  {
    method: 'put' as const,
    path: '/api/v1/admin/outlet-menu/{id}',
    schema: UpdateOutletMenuItemSchema,
    summary: 'Update outlet price and availability',
  },
  {
    method: 'post' as const,
    path: '/api/v1/admin/qr/rotate',
    schema: RotateQrBatchSchema,
    summary: 'Rotate QR resolution records without changing printed URLs',
  },
]) {
  registry.registerPath({
    method: definition.method,
    path: definition.path,
    tags: ['admin'],
    summary: definition.summary,
    security: adminSecurity,
    request: {
      ...(definition.path.includes('{id}') ? { params: idParams } : {}),
      body: { content: { 'application/json': { schema: definition.schema } } },
    },
    responses: { 200: { description: 'Success' }, 403: { description: 'Out of role scope' } },
  });
}

registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/qr/generate',
  tags: ['admin'],
  summary: 'Generate stable QR cards and a print-ready PDF batch',
  security: adminSecurity,
  request: { body: { content: { 'application/json': { schema: GenerateQrBatchSchema } } } },
  responses: {
    200: {
      description: 'QR batch generated',
      content: { 'application/json': { schema: GenerateQrBatchResponseSchema } },
    },
  },
});

for (const method of ['get', 'post'] as const)
  registry.registerPath({
    method,
    path: '/api/v1/admin/properties/{id}/qr-design',
    tags: ['admin'],
    security: adminSecurity,
    summary:
      method === 'get'
        ? 'Read the active property QR card design'
        : 'Change the active property QR card design with optimistic concurrency and audit',
    request: {
      params: idParams,
      ...(method === 'post'
        ? { body: { content: { 'application/json': { schema: UpdateQrDesignSchema } } } }
        : {}),
    },
    responses: {
      200: {
        description: 'Active design and revision',
        content: { 'application/json': { schema: QrDesignSettingsSchema } },
      },
      403: { description: 'Outside administrator scope' },
      409: { description: 'A newer design choice must be reviewed first' },
    },
  });
registry.registerPath({
  method: 'get',
  path: '/api/v1/admin/properties/{id}/qr-design/preview',
  tags: ['admin'],
  security: adminSecurity,
  summary: 'Preview a bundled QR design without issuing guest QR tokens',
  request: { params: idParams, query: QrDesignPreviewQuerySchema },
  responses: {
    200: {
      description: 'Outlined SVG artwork for a clearly marked sample location',
      content: { 'application/json': { schema: QrDesignPreviewSchema } },
    },
  },
});
for (const path of ['/api/v1/admin/qr/pdf', '/api/v1/admin/qr/export'])
  registry.registerPath({
    method: 'get',
    path,
    tags: ['admin'],
    security: adminSecurity,
    summary: 'Export scoped active QR cards using the current property design',
    request: { query: path.endsWith('/pdf') ? QrPdfQuerySchema : QrExportQuerySchema },
    responses: {
      200: {
        description:
          'A4/A5/A6 PDF (one location per sheet) or 4961 × 6993 px PNG/JPEG or scalable SVG ZIP; private, no-store; X-QR-Design identifies the design and X-QR-Paper-Size the PDF paper',
        content: {
          'application/pdf': { schema: z.string().openapi({ format: 'binary' }) },
          'application/zip': { schema: z.string().openapi({ format: 'binary' }) },
        },
      },
      400: { description: 'Invalid, duplicate or oversized card selection' },
      403: { description: 'Outside administrator scope' },
      404: { description: 'A card is missing, revoked or outside the selected outlet' },
      503: { description: 'The bounded export pool is busy; retry shortly' },
    },
  });

registry.registerPath({
  method: 'post',
  path: '/api/v1/staff/orders/{id}/print/retry',
  tags: ['staff'],
  summary: 'Retry a failed or DLQ thermal kitchen ticket',
  security: adminSecurity,
  request: { params: idParams },
  responses: { 200: { description: 'Print job queued or already printed' } },
});

/** POST /cart/items — FR-CO-001/CO-002 */
registry.registerPath({
  method: 'post',
  path: '/api/v1/cart/items',
  tags: ['guest'],
  summary: 'Add item + modifiers + notes (allergen-conflict warnings returned)',
  request: { body: { content: { 'application/json': { schema: CartItemInputSchema } } } },
  responses: {
    200: {
      description: 'Updated cart with allergen warnings',
      content: { 'application/json': { schema: CartResponseSchema } },
    },
    422: { description: 'Allergen conflict requires explicit acknowledgement' },
  },
});

/** POST /orders — FR-CO-005/PA-001/FE-002/PA-006+GS-008 */
registry.registerPath({
  method: 'post',
  path: '/api/v1/orders',
  tags: ['guest'],
  summary: 'Place order (B2C fire-and-report; B2B/B2G pre-clearance gated)',
  request: {
    headers: z.object({ 'idempotency-key': IdempotencyKeySchema }),
    body: { content: { 'application/json': { schema: PlaceOrderInputSchema } } },
  },
  responses: {
    200: {
      description: 'Order placed',
      content: { 'application/json': { schema: PlaceOrderResponseSchema } },
    },
    409: { description: 'B2B/B2G awaiting FIRS clearance — folio cannot be issued yet' },
  },
});

/** GET /orders/{id} — FR-OL-001 revision re-sync anchor */
registry.registerPath({
  method: 'get',
  path: '/api/v1/orders/{id}',
  tags: ['guest'],
  summary: 'Order status, ETA, items, totals (re-sync anchor for reconnecting WS clients)',
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      description: 'Order',
      content: { 'application/json': { schema: PlaceOrderResponseSchema } },
    },
  },
});

import { CustomerReceiptSchema, ReceiptPaperSchema } from './schemas/receipt-printing.js';
registry.registerPath({
  method: 'get',
  path: '/api/v1/orders/{id}/receipt',
  tags: ['guest'],
  summary: 'Receipt data with payment and B2B/B2G FIRS issuance gates enforced',
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: {
      description: 'Customer document and VAT invoice availability',
      content: { 'application/json': { schema: CustomerReceiptSchema } },
    },
    409: { description: 'Payment pending or B2B/B2G FIRS clearance pending' },
  },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/orders/{id}/receipt.pdf',
  tags: ['guest'],
  summary: 'Download a printable PDF receipt after the same payment and FIRS gates',
  request: {
    params: z.object({ id: z.string().uuid() }),
    query: z.object({
      paper: ReceiptPaperSchema.optional(),
      document: z.enum(['check', 'sales', 'vat', 'digital', 'refund']).optional(),
      reprint: z.literal('1').optional(),
    }),
  },
  responses: {
    200: { description: 'PDF receipt', content: { 'application/pdf': { schema: z.string() } } },
    409: { description: 'Payment pending or B2B/B2G FIRS clearance pending' },
  },
});

for (const operation of [
  {
    path: '/api/v1/orders/{id}/cancel',
    summary: 'Cancel an owned order within the configured guest grace window',
    schema: PlaceOrderResponseSchema,
  },
  {
    path: '/api/v1/orders/{id}/repeat',
    summary:
      'Rebuild the cart from immutable order lines using the current catalog and safety rules',
    schema: CartResponseSchema,
  },
] as const) {
  registry.registerPath({
    method: 'post',
    path: operation.path,
    tags: ['guest'],
    summary: operation.summary,
    request: { params: idParams },
    responses: {
      200: {
        description: 'Operation completed',
        content: { 'application/json': { schema: operation.schema } },
      },
      409: { description: 'Operation is not allowed in the current order or safety state' },
    },
  });
}

registry.registerPath({
  method: 'get',
  path: '/api/v1/service/catalogue',
  tags: ['guest', 'service'],
  summary: 'Available guest services and unit prices at the session outlet',
  responses: {
    200: {
      description: 'Guest service offers',
      content: { 'application/json': { schema: ServiceOfferSchema.array() } },
    },
  },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/service/cart',
  tags: ['guest', 'service'],
  summary: 'Add a priced service to the guest cart for checkout',
  request: { body: { content: { 'application/json': { schema: CreateServiceRequestSchema } } } },
  responses: {
    201: {
      description: 'Updated cart',
      content: { 'application/json': { schema: CartResponseSchema } },
    },
    409: { description: 'Service unavailable, complimentary, or requested time invalid' },
  },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/service/requests',
  tags: ['guest', 'service'],
  summary: 'Create a durable waiter, bill, housekeeping, towels, concierge, or spa request',
  request: {
    body: { content: { 'application/json': { schema: CreateServiceRequestSchema } } },
  },
  responses: {
    201: {
      description: 'Request created or matching active request returned',
      content: { 'application/json': { schema: ServiceRequestSchema } },
    },
    409: {
      description: 'Service requires checkout, is unavailable or has an invalid appointment time',
    },
  },
});

registry.registerPath({
  method: 'patch',
  path: '/api/v1/orders/{id}/review',
  tags: ['guest'],
  summary: 'Create or update an owned post-delivery rating and optional feedback',
  request: {
    params: idParams,
    body: { content: { 'application/json': { schema: OrderReviewInputSchema } } },
  },
  responses: {
    200: {
      description: 'Review saved',
      content: { 'application/json': { schema: OrderReviewSchema } },
    },
    409: { description: 'Order has not been delivered' },
  },
});

for (const prefix of ['/api/v1/orders', '/api/v1/staff/orders'] as const) {
  registry.registerPath({
    method: 'get',
    path: `${prefix}/{id}/allergy-chat`,
    tags: [prefix.includes('/staff/') ? 'staff' : 'guest', 'allergy-chat', 'realtime'],
    summary: 'List the immutable allergy-clarification history for an order',
    ...(prefix.includes('/staff/') ? { security: adminSecurity } : {}),
    request: { params: idParams },
    responses: {
      200: {
        description: 'Chronological allergy messages',
        content: { 'application/json': { schema: z.array(AllergyMessageSchema) } },
      },
      404: { description: 'Order is missing or not owned by this guest' },
    },
  });
  registry.registerPath({
    method: 'post',
    path: `${prefix}/{id}/allergy-chat`,
    tags: [prefix.includes('/staff/') ? 'staff' : 'guest', 'allergy-chat', 'realtime'],
    summary: 'Send an order-scoped allergy clarification',
    ...(prefix.includes('/staff/') ? { security: adminSecurity } : {}),
    request: {
      params: idParams,
      body: { content: { 'application/json': { schema: AllergyMessageInputSchema } } },
    },
    responses: {
      201: {
        description: 'Message persisted and realtime notification emitted',
        content: { 'application/json': { schema: AllergyMessageSchema } },
      },
      409: { description: 'The order is outside the active kitchen clarification states' },
    },
  });
}

for (const operation of [
  { path: '/api/v1/service/call', summary: 'Call a waiter for the current room or table' },
  {
    path: '/api/v1/service/bill-request',
    summary: 'Request the bill for the current room or table',
  },
] as const) {
  registry.registerPath({
    method: 'post',
    path: operation.path,
    tags: ['guest', 'service'],
    summary: operation.summary,
    responses: {
      201: {
        description: 'Durable request created or active request returned',
        content: { 'application/json': { schema: ServiceRequestSchema } },
      },
    },
  });
}

registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/room-stays',
  tags: ['admin', 'pms'],
  summary: 'Register a vacant room or acknowledge an identical active stay',
  security: adminSecurity,
  request: { body: { content: { 'application/json': { schema: SyncRoomStaySchema } } } },
  responses: {
    201: { description: 'Room stay synchronized' },
    403: { description: 'Out of role scope' },
  },
});

registry.registerPath({
  method: 'delete',
  path: '/api/v1/admin/room-stays/{roomId}',
  tags: ['admin', 'pms'],
  summary: 'Close the active room stay and invalidate new room-charge verification',
  security: adminSecurity,
  request: {
    params: z.object({ roomId: z.string().uuid() }),
    query: z.object({ stayId: z.string().uuid() }),
  },
  responses: { 200: { description: 'Stay closed' }, 403: { description: 'Out of role scope' } },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/admin/firs/records',
  tags: ['admin', 'firs'],
  summary: 'Property-scoped FIRS reconciliation records',
  security: adminSecurity,
  request: {
    query: FirsRecordQuerySchema,
  },
  responses: { 200: { description: 'FIRS records' }, 403: { description: 'Out of role scope' } },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/firs/records/{id}/retry',
  tags: ['admin', 'firs'],
  summary: 'Reset and retry a failed FIRS transmission',
  security: adminSecurity,
  request: { params: idParams },
  responses: {
    201: { description: 'Transmission retried' },
    403: { description: 'Out of role scope' },
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/admin/firs/records/{id}/clear-blocking',
  tags: ['admin', 'firs'],
  summary: 'Audit-log an emergency B2B/B2G clearance override',
  security: adminSecurity,
  request: {
    params: idParams,
    body: { content: { 'application/json': { schema: FirsClearanceOverrideSchema } } },
  },
  responses: {
    201: { description: 'Override recorded' },
    403: { description: 'Out of role scope' },
  },
});

const pushSubscriptionSchema = z.object({
  endpoint: z.string().url(),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});
registry.registerPath({
  method: 'get',
  path: '/api/v1/notifications/push-key',
  tags: ['guest', 'notifications'],
  summary: 'Return the public VAPID key and Web Push availability',
  responses: { 200: { description: 'Public push configuration' } },
});
registry.registerPath({
  method: 'post',
  path: '/api/v1/notifications/push-subscriptions',
  tags: ['guest', 'notifications'],
  summary: 'Register or rotate a browser push subscription for this guest session',
  request: { body: { content: { 'application/json': { schema: pushSubscriptionSchema } } } },
  responses: {
    201: { description: 'Subscription stored' },
    400: { description: 'Invalid subscription' },
  },
});

const staffOrderParams = z.object({ id: z.string().uuid() });
const staffOutletParams = z.object({ id: z.string().uuid() });
const staffOperation = (
  method: 'get' | 'post' | 'patch' | 'delete',
  path: string,
  summary: string,
  params: z.ZodObject<z.ZodRawShape>,
  body?: z.ZodTypeAny,
) =>
  registry.registerPath({
    method,
    path,
    tags: ['staff', 'realtime'],
    summary,
    security: adminSecurity,
    request: {
      params,
      ...(body ? { body: { content: { 'application/json': { schema: body } } } } : {}),
    },
    responses: {
      200: { description: 'Operation completed' },
      403: { description: 'Out of role or property/outlet scope' },
    },
  });

staffOperation(
  'get',
  '/api/v1/staff/outlet/{id}/kds',
  'Active non-synthetic KDS tickets',
  staffOutletParams,
);

registry.registerPath({
  method: 'post',
  path: '/api/v1/staff/orders/{id}/delivery-proof/upload',
  tags: ['staff', 'runner', 'delivery-proof'],
  summary: 'Authorize an encrypted, size-bound direct photo upload',
  security: adminSecurity,
  request: {
    params: idParams,
    body: { content: { 'application/json': { schema: CreateDeliveryProofUploadSchema } } },
  },
  responses: {
    201: {
      description: 'Short-lived object-store upload URL and required signed headers',
      content: { 'application/json': { schema: DeliveryProofUploadResponseSchema } },
    },
    409: { description: 'Storage unavailable or proof already confirmed' },
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/staff/orders/{id}/delivery-proof/confirm',
  tags: ['staff', 'runner', 'delivery-proof'],
  summary: 'Confirm proof only after server-side object metadata verification',
  security: adminSecurity,
  request: {
    params: idParams,
    body: { content: { 'application/json': { schema: ConfirmDeliveryProofSchema } } },
  },
  responses: {
    201: {
      description: 'Confirmed proof metadata',
      content: { 'application/json': { schema: DeliveryProofSchema } },
    },
    409: { description: 'Upload missing or metadata mismatch' },
  },
});
staffOperation(
  'patch',
  '/api/v1/staff/outlet/{id}/daypart-override',
  'Temporarily override the guest menu daypart for up to seven days',
  staffOutletParams,
  DaypartOverrideInputSchema,
);
staffOperation(
  'delete',
  '/api/v1/staff/outlet/{id}/daypart-override',
  'Clear an operational daypart override',
  staffOutletParams,
);
staffOperation(
  'post',
  '/api/v1/staff/orders/{id}/accept',
  'Accept a placed kitchen ticket',
  staffOrderParams,
);

registry.registerPath({
  method: 'get',
  path: '/api/v1/staff/service-requests',
  tags: ['staff', 'service', 'realtime'],
  summary: 'List active section-routed guest service requests',
  security: adminSecurity,
  request: {
    query: z.object({
      outletId: z.string().uuid(),
      status: z.enum(['open', 'claimed', 'completed']).optional(),
    }),
  },
  responses: {
    200: {
      description: 'Service requests',
      content: { 'application/json': { schema: z.array(ServiceRequestSchema) } },
    },
    403: { description: 'Out of role or outlet scope' },
  },
});

for (const operation of [
  {
    path: '/api/v1/staff/service-requests/{id}/claim',
    summary: 'Atomically claim a guest service request',
  },
  {
    path: '/api/v1/staff/service-requests/{id}/complete',
    summary: 'Complete a request assigned to the current staff member',
  },
] as const) {
  registry.registerPath({
    method: 'post',
    path: operation.path,
    tags: ['staff', 'service', 'realtime'],
    summary: operation.summary,
    security: adminSecurity,
    request: { params: idParams },
    responses: {
      200: {
        description: 'Service request updated',
        content: { 'application/json': { schema: ServiceRequestSchema } },
      },
      409: { description: 'Request was claimed or is assigned to another staff member' },
    },
  });
}
staffOperation(
  'post',
  '/api/v1/staff/orders/{id}/reject',
  'Reject and financially unwind a placed ticket',
  staffOrderParams,
  z.object({ reason: z.string().min(1) }),
);
staffOperation(
  'patch',
  '/api/v1/staff/orders/{id}/status',
  'Advance a kitchen ticket to preparing or ready',
  staffOrderParams,
  z.object({ status: z.enum(['preparing', 'ready']) }),
);
staffOperation(
  'get',
  '/api/v1/staff/outlet/{id}/ready-queue',
  'Ready and claimed runner tickets',
  staffOutletParams,
);
staffOperation(
  'get',
  '/api/v1/staff/outlet/{id}/replacement-items',
  'Available same-outlet replacement choices with allergen tags',
  staffOutletParams,
);
staffOperation(
  'post',
  '/api/v1/staff/orders/{id}/claim',
  'Atomically claim a ready ticket',
  staffOrderParams,
);
staffOperation(
  'post',
  '/api/v1/staff/orders/{id}/out',
  'Mark a claimed ticket out for delivery',
  staffOrderParams,
);
staffOperation(
  'post',
  '/api/v1/staff/orders/{id}/delivered',
  'Mark a dispatched ticket delivered',
  staffOrderParams,
);
staffOperation(
  'post',
  '/api/v1/staff/orders/{id}/delivery-exception',
  'Record a missing or guest-approved substituted item and execute its financial adjustment',
  staffOrderParams,
  DeliveryExceptionInputSchema,
);

for (const definition of [
  {
    method: 'get' as const,
    path: '/api/v1/staff/property/{id}/staff-directory',
    summary: 'List schedulable active staff and their property/outlet roles',
  },
  {
    method: 'get' as const,
    path: '/api/v1/staff/property/{id}/shifts',
    summary: 'List property shifts overlapping a date range',
  },
] as const) {
  registry.registerPath({
    ...definition,
    tags: ['staff', 'operations'],
    security: adminSecurity,
    request: {
      params: idParams,
      ...(definition.path.endsWith('/shifts') ? { query: ScheduleRangeSchema } : {}),
    },
    responses: { 200: { description: 'Property-scoped staff operations data' } },
  });
}

registry.registerPath({
  method: 'post',
  path: '/api/v1/staff/property/{id}/shifts',
  tags: ['staff', 'operations'],
  summary: 'Schedule a non-overlapping property/outlet staff shift',
  security: adminSecurity,
  request: {
    params: idParams,
    body: { content: { 'application/json': { schema: CreateStaffShiftSchema } } },
  },
  responses: {
    201: {
      description: 'Shift scheduled',
      content: { 'application/json': { schema: StaffShiftSchema } },
    },
    409: { description: 'Staff member has an overlapping shift' },
  },
});

registry.registerPath({
  method: 'put',
  path: '/api/v1/staff/shifts/{id}',
  tags: ['staff', 'operations'],
  summary: 'Update a scheduled shift',
  security: adminSecurity,
  request: {
    params: idParams,
    body: { content: { 'application/json': { schema: UpdateStaffShiftSchema } } },
  },
  responses: { 200: { description: 'Shift updated' }, 409: { description: 'Shift overlaps' } },
});

registry.registerPath({
  method: 'delete',
  path: '/api/v1/staff/shifts/{id}',
  tags: ['staff', 'operations'],
  summary: 'Cancel a scheduled shift without deleting its audit evidence',
  security: adminSecurity,
  request: { params: idParams },
  responses: { 200: { description: 'Shift cancelled' } },
});

registry.registerPath({
  method: 'get',
  path: '/api/v1/staff/property/{id}/analytics',
  tags: ['staff', 'analytics'],
  summary:
    'Property analytics for orders, revenue, items, conversion, ratings, and recommendations',
  security: adminSecurity,
  request: { params: idParams, query: AnalyticsRangeSchema },
  responses: {
    200: {
      description: 'Property analytics',
      content: { 'application/json': { schema: PropertyAnalyticsSchema } },
    },
  },
});

const MobileStaffSessionSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  user: z.object({
    id: z.string().uuid(),
    email: z.string().email(),
    name: z.string(),
    roles: z.array(
      z.object({
        role: z.string(),
        propertyId: z.string().uuid(),
        outletId: z.string().uuid().nullable().optional(),
      }),
    ),
  }),
});
for (const operation of [
  {
    path: '/api/v1/auth/mobile/login',
    schema: MobileStaffLoginSchema,
    summary: 'Sign in to a role-bound waiter, kitchen, or bar app',
  },
  {
    path: '/api/v1/auth/mobile/refresh',
    schema: MobileStaffRefreshSchema,
    summary: 'Rotate a role-bound mobile refresh session',
  },
] as const) {
  registry.registerPath({
    method: 'post',
    path: operation.path,
    tags: ['staff-auth', 'mobile'],
    summary: operation.summary,
    request: { body: { content: { 'application/json': { schema: operation.schema } } } },
    responses: {
      200: {
        description: 'Role-bound mobile session',
        content: { 'application/json': { schema: MobileStaffSessionSchema } },
      },
      401: { description: 'Invalid credentials or refresh token' },
      403: { description: 'Account is not assigned to this app' },
    },
  });
}

function restaurantAdmin(
  method: 'get' | 'post' | 'put',
  path: string,
  summary: string,
  body?: z.ZodTypeAny,
  query?: z.ZodTypeAny,
) {
  registry.registerPath({
    method,
    path,
    tags: ['restaurant-admin'],
    summary,
    security: adminSecurity,
    request: {
      ...(path.includes('{id}') ? { params: idParams } : {}),
      ...(query ? { query: query as any } : {}),
      ...(body ? { body: { content: { 'application/json': { schema: body } } } } : {}),
    },
    responses: {
      200: { description: 'Operation completed' },
      201: { description: 'Resource created' },
      400: { description: 'Invalid operation' },
      403: { description: 'Outside assigned scope' },
      409: { description: 'Concurrent or lifecycle conflict' },
    },
  });
}
restaurantAdmin(
  'get',
  '/api/v1/admin/menu-categories',
  'List hierarchical menu categories',
  undefined,
  z.object({ propertyId: z.string().uuid() }),
);
restaurantAdmin(
  'post',
  '/api/v1/admin/menu-categories',
  'Create a menu category',
  CreateMenuCategorySchema,
);
restaurantAdmin(
  'put',
  '/api/v1/admin/menu-categories/{id}',
  'Edit, move, activate, or deactivate a menu category',
  UpdateMenuCategorySchema,
);
restaurantAdmin(
  'get',
  '/api/v1/admin/table-merges',
  'List table merge history',
  undefined,
  z.object({ outletId: z.string().uuid() }),
);
restaurantAdmin(
  'post',
  '/api/v1/admin/table-merges',
  'Atomically merge two or more tables',
  MergeTablesSchema,
);
restaurantAdmin(
  'post',
  '/api/v1/admin/table-merges/{id}/split',
  'Split an active table merge',
  SplitTablesSchema,
);
restaurantAdmin(
  'post',
  '/api/v1/staff/orders/{id}/table-transfer',
  'Transfer an active order to another table with immutable location history',
  TransferOrderTableSchema,
);
restaurantAdmin(
  'get',
  '/api/v1/staff/outlet/{id}/waiter-board',
  'Get active tables, payment state, orders, and guest requests for waiters',
);

function financeOperation(
  method: 'get' | 'post' | 'put',
  path: string,
  summary: string,
  body?: z.ZodTypeAny,
  query?: z.ZodTypeAny,
) {
  registry.registerPath({
    method,
    path,
    tags: ['finance'],
    summary,
    security: adminSecurity,
    request: {
      ...(path.includes('{id}')
        ? { params: idParams }
        : path.includes('{through}')
          ? { params: z.object({ through: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }) }
          : {}),
      ...(query ? { query: query as any } : {}),
      ...(body ? { body: { content: { 'application/json': { schema: body } } } } : {}),
    },
    responses: {
      200: { description: 'Finance operation completed' },
      201: { description: 'Finance resource created' },
      400: { description: 'Invalid finance operation' },
      403: { description: 'Role, scope, or dual-control restriction' },
      409: { description: 'Lifecycle or concurrency conflict' },
    },
  });
}
financeOperation(
  'get',
  '/api/v1/admin/finance/expense-categories',
  'List expense categories',
  undefined,
  z.object({ propertyId: z.string().uuid() }),
);
financeOperation(
  'post',
  '/api/v1/admin/finance/expense-categories',
  'Create an expense category',
  CreateExpenseCategorySchema,
);
financeOperation(
  'put',
  '/api/v1/admin/finance/expense-categories/{id}',
  'Update an expense category',
  UpdateExpenseCategorySchema,
);
financeOperation(
  'get',
  '/api/v1/admin/finance/suppliers',
  'List suppliers',
  undefined,
  z.object({ propertyId: z.string().uuid() }),
);
financeOperation(
  'post',
  '/api/v1/admin/finance/suppliers',
  'Create a supplier',
  CreateSupplierSchema,
);
financeOperation(
  'put',
  '/api/v1/admin/finance/suppliers/{id}',
  'Update a supplier',
  UpdateSupplierSchema,
);
financeOperation(
  'get',
  '/api/v1/admin/finance/expenses',
  'List expenses for a date range',
  undefined,
  ExpenseRangeSchema,
);
financeOperation(
  'post',
  '/api/v1/admin/finance/expenses',
  'Create an expense draft',
  CreateExpenseSchema,
);
financeOperation(
  'put',
  '/api/v1/admin/finance/expenses/{id}',
  'Update a draft or rejected expense',
  UpdateExpenseSchema,
);
financeOperation(
  'post',
  '/api/v1/admin/finance/expenses/{id}/submit',
  'Submit an expense for independent approval',
);
financeOperation(
  'post',
  '/api/v1/admin/finance/expenses/{id}/decision',
  'Approve, reject, or void an expense',
  DecideExpenseSchema,
);
financeOperation(
  'get',
  '/api/v1/admin/finance/recurring-expenses',
  'List recurring expense schedules',
  undefined,
  z.object({ propertyId: z.string().uuid() }),
);
financeOperation(
  'post',
  '/api/v1/admin/finance/recurring-expenses',
  'Create a recurring expense schedule',
  CreateRecurringExpenseSchema,
);
financeOperation(
  'put',
  '/api/v1/admin/finance/recurring-expenses/{id}',
  'Update a recurring expense schedule',
  UpdateRecurringExpenseSchema,
);
financeOperation(
  'post',
  '/api/v1/admin/finance/recurring-expenses/generate/{through}',
  'Idempotently generate due recurring expense drafts',
);
financeOperation(
  'get',
  '/api/v1/admin/finance/budgets',
  'List expense budgets',
  undefined,
  z.object({ propertyId: z.string().uuid() }),
);
financeOperation(
  'post',
  '/api/v1/admin/finance/budgets',
  'Create an expense budget',
  CreateBudgetSchema,
);
financeOperation(
  'put',
  '/api/v1/admin/finance/budgets/{id}',
  'Update an expense budget',
  UpdateBudgetSchema,
);
financeOperation(
  'get',
  '/api/v1/admin/finance/report',
  'Report revenue, COGS, gross profit, expenses, contribution, and budget variance',
  undefined,
  ExpenseRangeSchema,
);
financeOperation(
  'get',
  '/api/v1/admin/finance/business-days',
  'List business-day closeouts',
  undefined,
  BusinessDayQuerySchema,
);
financeOperation(
  'post',
  '/api/v1/admin/finance/business-days/open',
  'Open an outlet business day with a cash float',
  OpenBusinessDaySchema,
);
financeOperation(
  'post',
  '/api/v1/admin/finance/business-days/{id}/movements',
  'Append an immutable cash movement',
  CreateCashMovementSchema,
);
financeOperation(
  'get',
  '/api/v1/admin/finance/business-days/{id}/close-preview',
  'Calculate expected closing cash',
);
financeOperation(
  'post',
  '/api/v1/admin/finance/business-days/{id}/close',
  'Close the business day and record cash variance',
  CloseBusinessDaySchema,
);

/** A thin wrapper for callers: an Order response may include a `firs` block — FR-FE-006. */
registry.register('FirsBlock', FirsBlockSchema);

// QR Admin is the owner-only home of workforce access and configuration.
function staffAccessOperation(
  method: 'get' | 'post' | 'put' | 'patch' | 'delete',
  path: string,
  summary: string,
  body?: z.ZodTypeAny,
  stepUp = false,
) {
  registry.registerPath({
    method,
    path,
    tags: ['staff-access'],
    summary,
    security: adminSecurity,
    request: {
      ...(path.includes('{id}') ? { params: idParams } : {}),
      ...(stepUp ? { headers: z.object({ 'x-step-up-token': z.string().min(1) }) } : {}),
      ...(body ? { body: { content: { 'application/json': { schema: body } } } } : {}),
    },
    responses: {
      200: { description: 'Operation completed' },
      201: { description: 'Resource created or protected file exported' },
      400: { description: 'Invalid request' },
      401: { description: 'Authentication required' },
      403: { description: 'Super Admin scope or fresh step-up required' },
    },
  });
}
const accessBase = '/api/v1/superadmin/staff-access';
staffAccessOperation(
  'get',
  `${accessBase}/properties/{id}`,
  'Read owner-only badge and corporate SSO settings; no client secrets',
);
staffAccessOperation(
  'put',
  `${accessBase}/properties/{id}/sso`,
  'Configure Entra ID, Google Workspace, Okta or custom OIDC',
  CorporateSsoConfigSchema,
  true,
);
staffAccessOperation(
  'post',
  `${accessBase}/properties/{id}/sso/test`,
  'Test saved discovery and signing keys; client verification requires a sign-in',
);
staffAccessOperation(
  'put',
  `${accessBase}/properties/{id}/badges`,
  'Enable or disable badge/PIN access',
  StaffBadgePolicySchema,
  true,
);
staffAccessOperation(
  'get',
  `${accessBase}/properties/{id}/cards`,
  'Page and search issued staff ID cards without credential material',
);
staffAccessOperation(
  'get',
  `${accessBase}/staff/{id}/badge-pin`,
  'Read badge PIN setup status without credentials',
);
staffAccessOperation(
  'post',
  `${accessBase}/staff/{id}/badge-pin`,
  'Send a one-hour badge PIN setup link to active staff',
  undefined,
  true,
);
staffAccessOperation(
  'get',
  `${accessBase}/staff/{id}/cards`,
  'List a staff member’s ID cards without credential material',
);
staffAccessOperation(
  'post',
  `${accessBase}/staff/{id}/cards`,
  'Issue or atomically replace an expiring staff ID card',
  StaffIdIssueSchema,
  true,
);
staffAccessOperation(
  'delete',
  `${accessBase}/staff/{id}/sso`,
  'Unlink a corporate identity and revoke sessions',
  z.object({ reason: z.string().min(8).max(500) }),
  true,
);
staffAccessOperation(
  'patch',
  `${accessBase}/cards/{id}/pin`,
  'Reset a staff PIN and revoke sessions',
  StaffBadgePinSchema,
  true,
);
staffAccessOperation(
  'delete',
  `${accessBase}/cards/{id}`,
  'Revoke a lost card and all staff sessions',
  z.object({ reason: z.string().min(8).max(500) }),
  true,
);
staffAccessOperation(
  'get',
  `${accessBase}/cards/preview`,
  'Preview a non-credential sample card as SVG',
);
staffAccessOperation(
  'post',
  `${accessBase}/cards/export`,
  'Export protected CR80/A4 PDF, 300-dpi PNG, vector SVG or ZIP ID cards',
  StaffIdExportSchema,
  true,
);
staffAccessOperation(
  'get',
  '/api/v1/auth/badges',
  'List only the signed-in staff member’s card metadata',
);
staffAccessOperation(
  'post',
  '/api/v1/auth/badges/{id}/pin',
  'Change an own-card PIN using its current PIN; revoke sessions',
  ChangeOwnBadgePinSchema,
);

// Reporting uses authenticated streams, immutable versions and property-scoped grants.
function reportOperation(
  method: 'get' | 'post' | 'put' | 'patch' | 'delete',
  path: string,
  summary: string,
  body?: z.ZodTypeAny,
  query?: z.ZodTypeAny,
) {
  const full = '/api/v1/reports' + path;
  registry.registerPath({
    method,
    path: full,
    summary,
    tags: ['Reports'],
    security: [{ staffBearer: [] }],
    request: {
      ...(body ? { body: { content: { 'application/json': { schema: body } } } } : {}),
      ...(query ? { query: query as any } : {}),
      ...(path.includes('{id}') ? { params: z.object({ id: z.string().uuid() }) } : {}),
      ...(path.includes('{propertyId}')
        ? { params: z.object({ propertyId: z.string().uuid() }) }
        : {}),
      ...(path === '/runs' || path.endsWith('/regenerate')
        ? { headers: z.object({ 'idempotency-key': z.string().min(16).max(120).optional() }) }
        : {}),
    },
    responses: {
      200: { description: 'Scoped result or private authenticated export stream' },
      201: { description: 'Durable report request or settings saved' },
      400: { description: 'Invalid input' },
      401: { description: 'Authentication required' },
      403: { description: 'Report pack or outlet access not granted' },
      409: { description: 'Revision, verification, lifecycle or idempotency conflict' },
      503: { description: 'Private storage or email temporarily unavailable' },
    },
  });
}
reportOperation('get', '/meta', 'Owner report packs, properties and storage readiness');
reportOperation('get', '/runs', 'Search owner report library', undefined, ReportQuerySchema);
reportOperation(
  'get',
  '/my',
  'Reports available under the staff member’s explicit current grants',
  undefined,
  ReportQuerySchema,
);
reportOperation(
  'post',
  '/runs',
  'Queue a report using a required idempotency-key header',
  ReportGenerateSchema,
);
reportOperation('get', '/runs/{id}', 'Read report metadata and bounded preview');
registry.registerPath({
  method: 'get',
  path: '/api/v1/reports/runs/{id}/download/{format}',
  summary: 'Download a private PDF/XLSX/CSV/JSON/ZIP; optional dataset CSV',
  tags: ['Reports'],
  security: [{ staffBearer: [] }],
  request: {
    params: z.object({
      id: z.string().uuid(),
      format: z.enum(['pdf', 'xlsx', 'csv', 'json', 'zip']),
    }),
    query: z.object({ dataset: z.string().optional() }),
  },
  responses: {
    200: { description: 'Authenticated no-store attachment; report checksum verified' },
    403: { description: 'Access revoked' },
    409: { description: 'Report is unavailable or expired' },
  },
});
reportOperation(
  'post',
  '/runs/{id}/regenerate',
  'Queue an immutable corrected revision',
  z.object({ reason: z.string().min(8).max(500) }),
);
reportOperation('post', '/runs/{id}/retry', 'Retry failed generation');
reportOperation('post', '/runs/{id}/cancel', 'Cancel generation and pending deliveries');
reportOperation(
  'patch',
  '/runs/{id}/hold',
  'Set or release a retention hold',
  z.object({ hold: z.boolean(), reason: z.string().min(8).max(500) }),
);
reportOperation(
  'get',
  '/schedules',
  'List owner schedules',
  undefined,
  z.object({ propertyId: z.string().uuid().optional() }),
);
reportOperation(
  'post',
  '/schedules/preview',
  'Preview the next three calendar periods and deliveries',
  ReportScheduleSchema,
);
reportOperation(
  'post',
  '/schedules',
  'Create one of the six calendar schedules',
  ReportScheduleSchema,
);
reportOperation(
  'put',
  '/schedules/{id}',
  'Update schedule with optimistic revision control',
  ReportScheduleUpdateSchema,
);
reportOperation(
  'post',
  '/schedules/{id}/pause',
  'Pause even when recipients or email are unavailable',
  z.object({ revision: z.number().int() }),
);
reportOperation(
  'delete',
  '/schedules/{id}',
  'Delete a paused schedule without deleting report history',
  z.object({ revision: z.number().int() }),
);
reportOperation(
  'get',
  '/properties/{propertyId}/recipients',
  'List recipient permissions and eligible active staff',
);
reportOperation(
  'post',
  '/properties/{propertyId}/recipients',
  'Grant scoped report access and notification channels',
  ReportRecipientSchema,
);
reportOperation(
  'post',
  '/properties/{propertyId}/recipients/self',
  'Create the owner’s recipient record',
);
reportOperation('delete', '/recipients/{id}', 'Revoke access and cancel pending deliveries');
reportOperation(
  'post',
  '/recipients/{id}/suppression',
  'Suppress or restore email with an audited reason',
  z.object({ suppressed: z.boolean(), reason: z.string().min(8).max(500) }),
);
reportOperation(
  'post',
  '/recipients/{id}/verification',
  'Send an address-bound recipient verification code',
);
reportOperation(
  'post',
  '/recipients/{id}/verify',
  'Verify own recipient email',
  ReportVerificationSchema,
);
reportOperation(
  'patch',
  '/recipients/{id}/preferences',
  'Change own report notification preferences',
  z.object({ emailEnabled: z.boolean(), inAppEnabled: z.boolean() }),
);
reportOperation(
  'get',
  '/properties/{propertyId}/channel',
  'Read redacted email and private storage status',
);
reportOperation(
  'put',
  '/properties/{propertyId}/channel',
  'Save encrypted SMTP configuration',
  ReportEmailSchema,
);
reportOperation(
  'post',
  '/properties/{propertyId}/channel/test',
  'Send a connection test to the owner account email',
  EmailConnectionTestSchema,
);
reportOperation(
  'post',
  '/properties/{propertyId}/channel/verify',
  'Confirm receipt of the connection test',
  ReportVerificationSchema,
);
reportOperation(
  'post',
  '/properties/{propertyId}/channel/webhook-secret',
  'Rotate the signed email-event adapter secret',
);
reportOperation(
  'post',
  '/properties/{propertyId}/storage/test',
  'Verify private encrypted put/get/delete',
);
reportOperation(
  'get',
  '/deliveries',
  'Search channel delivery history',
  undefined,
  ReportQuerySchema,
);
reportOperation(
  'post',
  '/deliveries/{id}/retry',
  'Retry after explicitly acknowledging ambiguous SMTP duplication',
  z.object({ acknowledgeUnknown: z.boolean() }),
);
reportOperation('get', '/inbox', 'Current user’s authorized report notifications and preferences');
reportOperation('post', '/inbox/read', 'Mark own report notifications as read');
reportOperation('post', '/inbox/{id}/read', 'Mark one own notification as read');
registry.registerPath({
  method: 'post',
  path: '/api/v1/reports/email-events/{propertyId}',
  tags: ['Reports'],
  summary:
    'Receive adapter-signed delivered/bounced/complained events with five-minute replay protection',
  request: {
    params: z.object({ propertyId: z.string().uuid() }),
    headers: z.object({ 'x-hotelqr-report-signature': z.string() }),
    body: { content: { 'application/json': { schema: ReportWebhookSchema } } },
  },
  responses: {
    201: { description: 'Event accepted or already processed' },
    403: { description: 'Invalid or expired signature' },
  },
});

registry.registerPath({
  method: 'post',
  path: '/api/v1/reports/provider-events/{propertyId}/{provider}',
  tags: ['Reports'],
  summary: 'Receive Resend raw-body Svix signatures or Brevo Bearer-authenticated delivery events',
  request: {
    params: z.object({ propertyId: z.string().uuid(), provider: z.enum(['resend', 'brevo']) }),
    headers: z.object({
      authorization: z.string().optional(),
      'svix-id': z.string().optional(),
      'svix-timestamp': z.string().optional(),
      'svix-signature': z.string().optional(),
    }),
    body: { content: { 'application/json': { schema: z.record(z.string(), z.unknown()) } } },
  },
  responses: {
    200: { description: 'Event received or already processed' },
    403: { description: 'Invalid signature or provider authentication' },
  },
});

for (const [method, suffix, schema, summary] of [
  ['get', '', undefined, 'Read public SMS configuration; credentials are never returned'],
  ['put', '', SaveSmsChannelSchema, 'Save encrypted SMS settings with revision checks'],
  ['post', '/test', SmsTestSchema, 'Send an owner-requested SMS receipt verification'],
  ['post', '/verify', SmsVerifySchema, 'Confirm SMS receipt before enabling delivery'],
] as const)
  registry.registerPath({
    method,
    path: '/api/v1/admin/properties/{id}/notifications/sms' + suffix,
    tags: ['Notifications'],
    security: [{ bearerAuth: [] }],
    request: {
      params: z.object({ id: z.string().uuid() }),
      ...(schema ? { body: { content: { 'application/json': { schema } } } } : {}),
    },
    summary,
    responses: {
      200: { description: 'SMS settings or verification result' },
      400: { description: 'Invalid or unverified connection' },
      403: { description: 'Super Admin access required' },
      409: { description: 'Settings revision conflict or test cooldown' },
    },
  });

for (const [method, suffix, schema, summary] of [
  [
    'get',
    'catalogue',
    undefined,
    'List supported notification events, staff email recipients and push readiness',
  ],
  ['get', 'templates', undefined, 'Read locale-specific system defaults and published templates'],
  [
    'put',
    'templates',
    SaveNotificationTemplateSchema,
    'Publish a notification template with revision checks',
  ],
  [
    'post',
    'templates/preview',
    PreviewNotificationTemplateSchema,
    'Preview a draft using fictional data without sending',
  ],
  [
    'post',
    'templates/reset',
    SaveNotificationTemplateSchema,
    'Restore the system template with an audited new revision',
  ],
  ['get', 'rules', undefined, 'Read event-to-channel routing and verified staff recipients'],
  [
    'put',
    'rules',
    SaveNotificationRuleSchema,
    'Save an audited event rule with optimistic revision checks',
  ],
  ['get', 'history', undefined, 'Page the unified email, SMS and push delivery ledger'],
  [
    'get',
    'history/{delivery}',
    undefined,
    'Inspect a scoped delivery and retained encrypted snapshot',
  ],
  [
    'post',
    'history/{delivery}/retry',
    NotificationRetrySchema,
    'Retry an eligible delivery after duplicate-risk acknowledgement',
  ],
] as const)
  registry.registerPath({
    method,
    path: '/api/v1/admin/properties/{id}/notifications/' + suffix,
    tags: ['Notifications'],
    summary,
    security: [{ bearerAuth: [] }],
    request: {
      params: z.object({
        id: z.string().uuid(),
        ...(suffix.includes('{delivery}')
          ? { delivery: z.string().regex(/^[nr]:[a-f0-9-]{36}$/) }
          : {}),
      }),
      ...(suffix === 'history' ? { query: NotificationHistoryQuerySchema } : {}),
      ...(schema ? { body: { content: { 'application/json': { schema } } } } : {}),
    },
    responses: {
      200: { description: 'Notification centre result' },
      400: { description: 'Invalid template, routing or filter input' },
      403: { description: 'Super Admin access required' },
      404: { description: 'Scoped resource not found' },
      409: {
        description:
          'Revision conflict, ineligible retry or duplicate-risk acknowledgement required',
      },
    },
  });

export const openApiDocument = new OpenApiGeneratorV3(registry.definitions).generateDocument({
  openapi: '3.0.3',
  info: {
    title: 'Hotel QR Code Ordering Platform',
    version: '0.0.1',
    description:
      'Single-tenant per-hotel API. Tweaks at the image boundary, not the contract. See docs-single/12-srs.md.',
  },
});
