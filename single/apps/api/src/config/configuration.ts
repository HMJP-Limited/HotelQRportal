import { StaffAuthThemeSchema } from '@hotelqr/contracts';

export default () => ({
  nodeEnv: process.env.NODE_ENV ?? 'development',
  deploymentMode: process.env.DEPLOYMENT_MODE ?? 'single',
  port: Number(process.env.PORT ?? '3001'),
  host: process.env.HOST ?? '0.0.0.0',

  database: {
    url:
      process.env.DATABASE_URL ??
      'postgresql://hotelqr:hotelqr@hotelqrportal-postgres:5432/hotelqr',
  },

  valkey: {
    url: process.env.VALKEY_URL ?? 'redis://hotelqrportal-valkey:6379',
  },

  jwt: {
    secret: process.env.JWT_SECRET,
  },
  mfa: {
    encryptionKey: process.env.MFA_ENCRYPTION_KEY,
    issuer: process.env.MFA_ISSUER ?? 'HotelQR',
  },

  sso: {
    issuer: process.env.SSO_OIDC_ISSUER ?? '',
    clientId: process.env.SSO_OIDC_CLIENT_ID ?? '',
    clientSecret: process.env.SSO_OIDC_CLIENT_SECRET ?? '',
    redirectUri: process.env.SSO_OIDC_REDIRECT_URI ?? '',
    allowedEmailDomains: (process.env.SSO_ALLOWED_EMAIL_DOMAINS ?? '')
      .split(',')
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean),
    defaultPropertyId: process.env.SSO_DEFAULT_PROPERTY_ID ?? '',
    defaultRole: process.env.SSO_DEFAULT_ROLE ?? 'front_desk',
    autoProvision: process.env.SSO_AUTO_PROVISION === 'true',
    scimBearerToken: process.env.SCIM_BEARER_TOKEN ?? '',
  },

  qr: {
    signingSecret: process.env.QR_SIGNING_SECRET,
  },

  session: {
    signingSecret: process.env.SESSION_SIGNING_SECRET,
  },

  firs: {
    provider: process.env.FIRS_PROVIDER ?? 'none',
    mode: process.env.FIRS_MODE ?? 'disabled',
    merchantTin: process.env.FIRS_MERCHANT_TIN ?? '',
    baseUrl: process.env.FIRS_BASE_URL ?? '',
    tokenUrl: process.env.FIRS_TOKEN_URL ?? '',
    clientId: process.env.FIRS_CLIENT_ID ?? '',
    clientSecret: process.env.FIRS_CLIENT_SECRET ?? '',
    businessId: process.env.FIRS_BUSINESS_ID ?? '',
    supplierEmail: process.env.FIRS_SUPPLIER_EMAIL ?? '',
    supplierPhone: process.env.FIRS_SUPPLIER_PHONE ?? '',
    supplierStreet: process.env.FIRS_SUPPLIER_STREET ?? '',
    supplierCity: process.env.FIRS_SUPPLIER_CITY ?? '',
    supplierPostalZone: process.env.FIRS_SUPPLIER_POSTAL_ZONE ?? '',
    supplierLga: process.env.FIRS_SUPPLIER_LGA ?? '',
    supplierState: process.env.FIRS_SUPPLIER_STATE ?? '',
    b2cReportDeadlineHours: Number(process.env.FIRS_B2C_REPORT_DEADLINE_HOURS ?? '24'),
  },

  psp: {
    propertyOnly: process.env.PSP_CREDENTIAL_SOURCE === 'property',
    provider: process.env.PSP_PROVIDER ?? 'paystack',
    secretKey: process.env.PSP_SECRET_KEY ?? '',
    paystackSecretKey: process.env.PAYSTACK_SECRET_KEY ?? process.env.PSP_SECRET_KEY ?? '',
    flutterwaveSecretKey: process.env.FLUTTERWAVE_SECRET_KEY ?? process.env.PSP_SECRET_KEY ?? '',
    publicKey: process.env.PSP_PUBLIC_KEY ?? '',
    webhookSecret: process.env.PSP_WEBHOOK_SECRET ?? '',
    flutterwaveWebhookSecret:
      process.env.FLUTTERWAVE_WEBHOOK_SECRET ?? process.env.PSP_WEBHOOK_SECRET ?? '',
    stripeSecretKey: process.env.STRIPE_SECRET_KEY ?? process.env.PSP_SECRET_KEY ?? '',
    stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? process.env.PSP_WEBHOOK_SECRET ?? '',
  },

  pms: {
    adapter: process.env.PMS_ADAPTER ?? 'local_ledger',
  },

  sms: {
    provider: process.env.SMS_PROVIDER ?? 'termii',
    apiKey: process.env.SMS_API_KEY ?? '',
    baseUrl: process.env.SMS_BASE_URL ?? '',
    senderId: process.env.SMS_SENDER_ID ?? '',
    channel: process.env.SMS_CHANNEL ?? 'dnd',
  },

  webPush: {
    subject: process.env.WEB_PUSH_VAPID_SUBJECT ?? '',
    publicKey: process.env.WEB_PUSH_VAPID_PUBLIC_KEY ?? '',
    privateKey: process.env.WEB_PUSH_VAPID_PRIVATE_KEY ?? '',
  },

  hotel: {
    id: process.env.HOTEL_ID ?? 'dev',
    brandName: process.env.HOTEL_BRAND_NAME ?? 'Dev Hotel',
    brandDomain: process.env.HOTEL_BRAND_DOMAIN ?? 'hotelqrportal-guest',
    guestOrigin:
      process.env.GUEST_ORIGIN ??
      (process.env.HOTEL_BRAND_DOMAIN
        ? `https://${process.env.HOTEL_BRAND_DOMAIN}`
        : 'http://hotelqrportal-guest:3000'),
    defaultCurrency: process.env.DEFAULT_CURRENCY ?? 'NGN',
    vatRate: Number(process.env.VAT_RATE ?? '0.075'),
    serviceChargeRate: Number(process.env.SERVICE_CHARGE_RATE ?? '0.10'),
    defaultLanguage: process.env.DEFAULT_LANGUAGE ?? 'en',
    guestLanguages: (process.env.GUEST_LANGUAGES ?? 'en,pcm').split(','),
  },

  staff: {
    authPropertyId: process.env.STAFF_AUTH_PROPERTY_ID ?? '',
    setupToken: process.env.SUPERADMIN_SETUP_TOKEN ?? '',
    authTheme: StaffAuthThemeSchema.catch('aura').parse(process.env.STAFF_AUTH_THEME),
    publicOrigin: process.env.STAFF_PUBLIC_ORIGIN ?? '',
    cookieDomain: process.env.STAFF_COOKIE_DOMAIN ?? '',
    sharedPasskeyRpId: process.env.STAFF_WEBAUTHN_SHARED_RP_ID ?? '',
    webauthnRpId: process.env.STAFF_WEBAUTHN_RP_ID ?? '',
    webauthnOrigin: process.env.STAFF_WEBAUTHN_ORIGIN ?? '',
    badgeAuthEnabled: process.env.STAFF_BADGE_AUTH_ENABLED === 'true',
  },
  superAdmin: {
    publicOrigin: process.env.SUPERADMIN_PUBLIC_ORIGIN ?? 'http://hotelqrportal-superadmin:3003',
  },

  guestPhoneRetentionDays: Number(process.env.GUEST_PHONE_RETENTION_DAYS ?? '30'),
  orderCancelGraceMinutes: Number(process.env.ORDER_CANCEL_GRACE_MINUTES ?? '5'),
  managerApprovalThresholdMinor: Number(process.env.MANAGER_APPROVAL_THRESHOLD_MINOR ?? '500000'),
  loyalty: {
    pointValueMinor: Number(process.env.LOYALTY_POINT_VALUE_MINOR ?? '100'),
    earnMinorPerPoint: Number(process.env.LOYALTY_EARN_MINOR_PER_POINT ?? '10000'),
    mobileSessionDays: Number(process.env.MOBILE_LOYALTY_SESSION_DAYS ?? '30'),
  },
  deliveryProof: {
    endpoint: process.env.S3_ENDPOINT ?? process.env.AWS_ENDPOINT ?? '',
    region: process.env.S3_REGION ?? process.env.AWS_REGION ?? 'us-east-1',
    accessKeyId: process.env.S3_ACCESS_KEY ?? process.env.AWS_ACCESS_KEY_ID ?? '',
    secretAccessKey: process.env.S3_SECRET_KEY ?? process.env.AWS_SECRET_ACCESS_KEY ?? '',
    bucket: process.env.DELIVERY_PROOF_S3_BUCKET ?? process.env.S3_BUCKET ?? '',
    prefix: process.env.DELIVERY_PROOF_S3_PREFIX ?? 'delivery-proofs',
    forcePathStyle:
      (process.env.S3_FORCE_PATH_STYLE ?? process.env.AWS_S3_FORCE_PATH_STYLE) === 'true',
    serverSideEncryption: process.env.DELIVERY_PROOF_S3_SSE ?? '',
    retentionDays: Number(process.env.DELIVERY_PROOF_RETENTION_DAYS ?? '30'),
  },
  reports: {
    endpoint: process.env.REPORT_S3_ENDPOINT ?? process.env.S3_ENDPOINT ?? '',
    region: process.env.REPORT_S3_REGION ?? process.env.S3_REGION ?? 'us-east-1',
    accessKeyId: process.env.REPORT_S3_ACCESS_KEY ?? process.env.S3_ACCESS_KEY ?? '',
    secretAccessKey: process.env.REPORT_S3_SECRET_KEY ?? process.env.S3_SECRET_KEY ?? '',
    bucket: process.env.REPORT_S3_BUCKET ?? '',
    forcePathStyle:
      (process.env.REPORT_S3_FORCE_PATH_STYLE ?? process.env.S3_FORCE_PATH_STYLE) === 'true',
  },
  financialArchive: {
    endpoint: process.env.FINANCIAL_ARCHIVE_S3_ENDPOINT ?? process.env.S3_ENDPOINT ?? '',
    region: process.env.FINANCIAL_ARCHIVE_S3_REGION ?? process.env.S3_REGION ?? 'us-east-1',
    accessKeyId: process.env.FINANCIAL_ARCHIVE_S3_ACCESS_KEY ?? process.env.S3_ACCESS_KEY ?? '',
    secretAccessKey: process.env.FINANCIAL_ARCHIVE_S3_SECRET_KEY ?? process.env.S3_SECRET_KEY ?? '',
    bucket: process.env.FINANCIAL_ARCHIVE_S3_BUCKET ?? '',
    prefix: process.env.FINANCIAL_ARCHIVE_S3_PREFIX ?? 'financial-archives',
    forcePathStyle: (process.env.FINANCIAL_ARCHIVE_S3_FORCE_PATH_STYLE ?? 'false') === 'true',
    serverSideEncryption: process.env.FINANCIAL_ARCHIVE_S3_SSE ?? 'AES256',
  },
  qrRateLimit: {
    perToken: Number(process.env.QR_RATE_LIMIT_PER_TOKEN ?? '300'),
    perNetwork: Number(process.env.QR_RATE_LIMIT_PER_NETWORK ?? '300'),
  },

  privacy: {
    encryptionKey: process.env.PII_ENCRYPTION_KEY,
    encryptionKeyId: process.env.PII_ENCRYPTION_KEY_ID ?? 'hotelqr-local-v1',
  },
});
