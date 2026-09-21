import { describe, expect, it } from 'vitest';
import { CartItemInputSchema } from './cart.js';
import { PlaceOrderInputSchema } from './order.js';
import { AnalyticsRangeSchema, CreateStaffShiftSchema } from './operations.js';
import { BrandingConfigSchema, CurrencyDisplayInputSchema } from './property.js';
import { ScimPatchSchema } from './scim.js';
import {
  AuditQuerySchema,
  AcceptStaffCredentialSchema,
  CreateStaffInvitationSchema,
  DEFAULT_RETENTION_POLICY,
  FirsProviderConfigInputSchema,
  PropertyIntegrationConfigSchema,
  RetentionPolicySchema,
  UpdateStaffStatusSchema,
} from './admin.js';
import { textDirection } from '../direction.js';
import { AllergenPolicySchema, EU14_ALLERGENS, US9_ALLERGENS } from './menu.js';
import {
  BadgeLoginSchema,
  CreateStaffBadgeSchema,
  MfaVerificationCodeSchema,
  SsoStatusSchema,
  MobileStaffLoginSchema,
  MobileStaffRefreshSchema,
  StaffSuperAdminSetupSchema,
  StaffSuperAdminSetupStatusSchema,
} from './auth.js';
import {
  CloseBusinessDaySchema,
  CreateCashMovementSchema,
  CreateExpenseSchema,
  CreateMenuCategorySchema,
  CreateRecurringExpenseSchema,
  ExpenseRangeSchema,
  MergeTablesSchema,
  TransferOrderTableSchema,
} from './restaurant.js';

describe('NFR-MAINT-002 shared API contracts', () => {
  it('accepts a 10+ character mixed hotel super-admin password', () => {
    const base = {
      setupToken: 'a-secure-random-setup-token-with-32-characters',
      email: 'owner@example.invalid',
      name: 'Hotel Owner',
    };
    expect(
      StaffSuperAdminSetupSchema.safeParse({ ...base, password: 'pronu3498@#D' }).success,
    ).toBe(true);
    expect(StaffSuperAdminSetupSchema.safeParse({ ...base, password: 'Short1@' }).success).toBe(
      false,
    );
    expect(
      StaffSuperAdminSetupSchema.safeParse({ ...base, password: 'lowercase3498@#' }).success,
    ).toBe(false);
    expect(
      StaffSuperAdminSetupSchema.safeParse({ ...base, password: 'NoSymbol3498' }).success,
    ).toBe(false);
  });

  it('publishes the dedicated Super Admin origin with owner setup state', () => {
    expect(
      StaffSuperAdminSetupStatusSchema.parse({
        setupAvailable: true,
        setupConfigured: true,
        hotelName: 'Owner Hotel',
        superAdminOrigin: 'https://owner.example.invalid',
      }),
    ).toMatchObject({
      setupAvailable: true,
      superAdminOrigin: 'https://owner.example.invalid',
    });
    expect(
      StaffSuperAdminSetupStatusSchema.safeParse({
        setupAvailable: true,
        setupConfigured: true,
        hotelName: 'Owner Hotel',
        superAdminOrigin: '/setup',
      }).success,
    ).toBe(false);
  });

  it('accepts TOTP and formatted recovery codes while rejecting ambiguous inputs', () => {
    expect(MfaVerificationCodeSchema.parse('123456')).toBe('123456');
    expect(MfaVerificationCodeSchema.parse('abcd-efgh-jk23')).toBe('ABCD-EFGH-JK23');
    expect(MfaVerificationCodeSchema.safeParse('12345').success).toBe(false);
    expect(MfaVerificationCodeSchema.safeParse('ABCO-EFGH-JK23').success).toBe(false);
  });
  it('rejects fractional and negative cart quantities', () => {
    const base = {
      outletMenuItemId: 'c74a94bb-3f56-4df4-aa33-1bd17d9b6bc7',
      selectedModifiers: [],
      notes: null,
    };

    expect(CartItemInputSchema.safeParse({ ...base, quantity: 1 }).success).toBe(true);
    expect(CartItemInputSchema.safeParse({ ...base, quantity: 0 }).success).toBe(false);
    expect(CartItemInputSchema.safeParse({ ...base, quantity: 1.5 }).success).toBe(false);
  });

  it('requires explicit notification, buyer, and room-verification decisions at checkout', () => {
    const result = PlaceOrderInputSchema.safeParse({
      cartId: 'c74a94bb-3f56-4df4-aa33-1bd17d9b6bc7',
      paymentMethod: 'room_charge',
      scheduledFor: null,
      buyer: null,
      roomCharge: { roomNumber: '1402', guestName: 'Ada Okafor' },
      notify: null,
    });

    expect(result.success).toBe(true);
  });

  it('rejects inverted staff shifts and analytics ranges at the shared boundary', () => {
    const shift = {
      userId: 'c74a94bb-3f56-4df4-aa33-1bd17d9b6bc7',
      outletId: null,
      role: 'runner',
      section: null,
      floor: null,
      startsAt: '2026-09-04T16:00:00.000Z',
      endsAt: '2026-09-04T08:00:00.000Z',
      notes: null,
    };
    expect(CreateStaffShiftSchema.safeParse(shift).success).toBe(false);
    expect(AnalyticsRangeSchema.safeParse({ from: '2026-09-05', to: '2026-09-04' }).success).toBe(
      false,
    );
  });

  it('enforces accessible brand colours and positive display rates', () => {
    expect(BrandingConfigSchema.safeParse({}).success).toBe(true);
    expect(
      BrandingConfigSchema.safeParse({
        primaryColor: '#ffffff',
        primaryForegroundColor: '#eeeeee',
      }).success,
    ).toBe(false);
    expect(BrandingConfigSchema.safeParse({ logoUrl: 'javascript:alert(1)' }).success).toBe(false);
    expect(CurrencyDisplayInputSchema.safeParse({ rates: { USD: '0.00063' } }).success).toBe(true);
    expect(CurrencyDisplayInputSchema.safeParse({ rates: { USD: '0' } }).success).toBe(false);
  });

  it('normalizes SCIM operation casing while rejecting unknown operations', () => {
    expect(
      ScimPatchSchema.parse({ Operations: [{ op: 'Replace', path: 'active', value: false }] })
        .Operations[0]?.op,
    ).toBe('replace');
    expect(
      ScimPatchSchema.safeParse({ Operations: [{ op: 'execute', path: 'active' }] }).success,
    ).toBe(false);
  });

  it('bounds audit queries and rejects inverted time ranges', () => {
    const propertyId = 'c74a94bb-3f56-4df4-aa33-1bd17d9b6bc7';
    expect(AuditQuerySchema.parse({ propertyId })).toMatchObject({ limit: 100, offset: 0 });
    expect(AuditQuerySchema.safeParse({ propertyId, limit: 201 }).success).toBe(false);
    expect(
      AuditQuerySchema.safeParse({
        propertyId,
        from: '2026-09-05T12:00:00.000Z',
        to: '2026-09-05T11:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('resolves RTL direction from base language subtags', () => {
    expect(textDirection('ar')).toBe('rtl');
    expect(textDirection('ar-EG')).toBe('rtl');
    expect(textDirection('en-NG')).toBe('ltr');
  });

  it('requires complete jurisdictional allergen presets and permits reviewed custom subsets', () => {
    expect(EU14_ALLERGENS).toHaveLength(14);
    expect(US9_ALLERGENS).toHaveLength(9);
    expect(EU14_ALLERGENS).toContain('gluten');
    expect(EU14_ALLERGENS).not.toContain('wheat');
    expect(US9_ALLERGENS).toContain('wheat');
    expect(US9_ALLERGENS).not.toContain('gluten');
    expect(AllergenPolicySchema.safeParse({ standard: 'eu14', tags: EU14_ALLERGENS }).success).toBe(
      true,
    );
    expect(AllergenPolicySchema.safeParse({ standard: 'us9', tags: US9_ALLERGENS }).success).toBe(
      true,
    );
    expect(
      AllergenPolicySchema.safeParse({ standard: 'us9', tags: US9_ALLERGENS.slice(1) }).success,
    ).toBe(false);
    expect(
      AllergenPolicySchema.safeParse({ standard: 'custom', tags: ['milk', 'eggs'] }).success,
    ).toBe(true);
  });

  it('bounds every property retention record class', () => {
    expect(RetentionPolicySchema.safeParse(DEFAULT_RETENTION_POLICY).success).toBe(true);
    expect(
      RetentionPolicySchema.safeParse({ ...DEFAULT_RETENTION_POLICY, guestContactDays: 0 }).success,
    ).toBe(false);
    expect(
      RetentionPolicySchema.safeParse({ ...DEFAULT_RETENTION_POLICY, financialRecordDays: 364 })
        .success,
    ).toBe(false);
  });

  it('accepts only vault references and internally consistent integration modes', () => {
    expect(
      PropertyIntegrationConfigSchema.safeParse({
        pmsProvider: 'local_ledger',
        pmsCredentialsRef: null,
        pspProvider: 'paystack',
        pspCredentialsRef: 'vault://hotel/property/psp',
        printerProvider: 'epson_escpos',
        printerEndpoint: 'https://printer.example.invalid/tickets',
        printerCredentialsRef: 'aws-sm://hotel/property/printer',
      }).success,
    ).toBe(true);
    expect(
      PropertyIntegrationConfigSchema.safeParse({
        pmsProvider: 'none',
        pmsCredentialsRef: null,
        pspProvider: 'paystack',
        pspCredentialsRef: 'plain-text-secret',
        printerProvider: 'none',
        printerEndpoint: null,
        printerCredentialsRef: null,
      }).success,
    ).toBe(false);
    expect(
      FirsProviderConfigInputSchema.safeParse({
        provider: 'none',
        mode: 'disabled',
        merchantTin: null,
        credentialsRef: null,
        transmissionSchedule: '24h',
      }).success,
    ).toBe(true);
    expect(
      FirsProviderConfigInputSchema.safeParse({
        provider: 'local_sandbox',
        mode: 'live',
        merchantTin: '12345678-0001',
        credentialsRef: null,
        transmissionSchedule: 'immediate',
      }).success,
    ).toBe(false);
  });

  it('strictly validates modern staff authentication configuration and badge secrets', () => {
    expect(
      SsoStatusSchema.safeParse({
        enabled: false,
        issuer: null,
        theme: 'aura',
        hotelName: 'HotelQR',
        passkeyEnabled: true,
        badgeEnabled: false,
      }).success,
    ).toBe(true);
    expect(
      SsoStatusSchema.safeParse({
        enabled: false,
        issuer: null,
        theme: 'legacy',
        hotelName: 'HotelQR',
        passkeyEnabled: false,
        badgeEnabled: false,
      }).success,
    ).toBe(false);
    expect(
      BadgeLoginSchema.safeParse({
        credential: `hqr_badge_v1_c74a94bb-3f56-4df4-aa33-1bd17d9b6bc7_${'b'.repeat(43)}`,
        pin: '123456',
      }).success,
    ).toBe(true);
    expect(BadgeLoginSchema.safeParse({ credential: 'short', pin: '1234' }).success).toBe(false);
    expect(CreateStaffBadgeSchema.safeParse({ label: 'Lobby', pin: '123456' }).success).toBe(true);
  });

  it('bounds staff lifecycle invitations, reasons, and one-use credentials', () => {
    const propertyId = 'c74a94bb-3f56-4df4-aa33-1bd17d9b6bc7';
    expect(
      CreateStaffInvitationSchema.safeParse({
        email: 'Runner@Example.com',
        name: 'Ada Runner',
        propertyId,
        role: 'runner',
      }).success,
    ).toBe(true);
    expect(
      CreateStaffInvitationSchema.safeParse({
        email: 'runner@example.com',
        name: 'Ada Runner',
        propertyId,
        role: 'runner',
        expiresInHours: 500,
      }).success,
    ).toBe(false);
    expect(
      UpdateStaffStatusSchema.safeParse({ status: 'suspended', reason: 'too short' }).success,
    ).toBe(true);
    expect(
      UpdateStaffStatusSchema.safeParse({ status: 'deleted', reason: 'Approved access change' })
        .success,
    ).toBe(false);
    expect(
      AcceptStaffCredentialSchema.safeParse({
        token: `hqs_invite_${'a'.repeat(43)}`,
        password: 'a sufficiently long password',
      }).success,
    ).toBe(true);
    expect(
      AcceptStaffCredentialSchema.safeParse({
        token: `hqs_unknown_${'a'.repeat(43)}`,
        password: 'a sufficiently long password',
      }).success,
    ).toBe(false);
  });

  it('binds mobile staff sessions to an explicit operational app role', () => {
    const base = { email: 'waiter@example.com', password: 'a sufficiently long password' };
    expect(MobileStaffLoginSchema.safeParse({ ...base, appRole: 'waiter' }).success).toBe(true);
    expect(MobileStaffLoginSchema.safeParse({ ...base, appRole: 'manager' }).success).toBe(false);
    expect(
      MobileStaffRefreshSchema.safeParse({ refreshToken: `srt_${'a'.repeat(43)}`, appRole: 'bar' })
        .success,
    ).toBe(true);
  });

  it('enforces restaurant hierarchy, merge, transfer, and finance boundaries', () => {
    const id = 'c74a94bb-3f56-4df4-aa33-1bd17d9b6bc7';
    expect(
      CreateMenuCategorySchema.safeParse({
        propertyId: id,
        code: 'main_course',
        nameI18n: { en: 'Main courses' },
        sortOrder: 1,
      }).success,
    ).toBe(true);
    expect(
      MergeTablesSchema.safeParse({ outletId: id, label: 'Party', tableIds: [id, id] }).success,
    ).toBe(false);
    expect(
      TransferOrderTableSchema.safeParse({ tableId: id, reason: 'Guest moved tables' }).success,
    ).toBe(true);
    expect(TransferOrderTableSchema.safeParse({ tableId: id, reason: 'no' }).success).toBe(false);
    expect(
      CreateExpenseSchema.safeParse({
        propertyId: id,
        categoryId: id,
        incurredOn: '2026-09-05',
        amountMinor: 100,
        currency: 'NGN',
        paymentMethod: 'cash',
        remarks: 'Fresh produce',
      }).success,
    ).toBe(true);
    expect(
      ExpenseRangeSchema.safeParse({ propertyId: id, from: '2026-09-06', to: '2026-09-05' })
        .success,
    ).toBe(false);
    expect(
      CreateCashMovementSchema.safeParse({
        type: 'adjustment',
        amountMinor: 100,
        reason: 'Till correction',
      }).success,
    ).toBe(false);
    expect(CloseBusinessDaySchema.safeParse({ countedClosingCashMinor: -1 }).success).toBe(false);
    expect(
      CreateRecurringExpenseSchema.safeParse({
        propertyId: id,
        categoryId: id,
        name: 'Rent',
        amountMinor: 10000,
        currency: 'NGN',
        frequency: 'monthly',
        interval: 1,
        startsOn: '2026-09-05',
        nextDueOn: '2026-09-05',
      }).success,
    ).toBe(true);
  });
});
