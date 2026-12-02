import { z } from 'zod';
export const REPORT_PACKS = [
  {
    id: 'management',
    name: 'Owner management summary',
    description: 'Demand, receipts, expenses, service performance and exceptions.',
  },
  {
    id: 'operations',
    name: 'Service operations',
    description: 'Order stages, preparation, deliveries, outlet performance and guest requests.',
  },
  {
    id: 'finance',
    name: 'Finance and cash',
    description: 'Completed value, captures, refunds, approved costs, budgets and cash closeout.',
  },
  {
    id: 'payments',
    name: 'Payments and invoicing',
    description: 'Payment, PMS and FIRS status and outstanding reconciliation.',
  },
  {
    id: 'products',
    name: 'Products and stock',
    description: 'Product sales, recorded costs and tracked stock balances and movements.',
  },
  {
    id: 'access',
    name: 'Staff and access',
    description: 'Staff status, scoped assignments, scheduled shifts and privileged audit events.',
  },
  {
    id: 'reliability',
    name: 'System reliability',
    description: 'Recorded printing, payment, PMS and invoice processing exceptions.',
  },
] as const;
export const ReportPackSchema = z.enum([
  'management',
  'operations',
  'finance',
  'payments',
  'products',
  'access',
  'reliability',
]);
export type ReportPack = z.infer<typeof ReportPackSchema>;
export const ReportFrequencySchema = z.enum([
  'daily',
  'weekly',
  'monthly',
  'quarterly',
  'semiannual',
  'annual',
]);
export type ReportFrequency = z.infer<typeof ReportFrequencySchema>;
export const REPORT_FREQUENCIES = [
  { id: 'daily', name: 'Daily', day: 1, time: '07:00' },
  { id: 'weekly', name: 'Weekly', day: 1, time: '07:30' },
  { id: 'monthly', name: 'Monthly', day: 2, time: '08:00' },
  { id: 'quarterly', name: 'Quarterly', day: 3, time: '08:00' },
  { id: 'semiannual', name: 'Semiannual', day: 5, time: '08:00' },
  { id: 'annual', name: 'Annual', day: 10, time: '08:00' },
] as const;
export const ReportFormatSchema = z.enum(['pdf', 'xlsx', 'csv', 'json', 'zip']);
export type ReportFormat = z.infer<typeof ReportFormatSchema>;
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const ids = z
  .array(z.string().uuid())
  .max(100)
  .refine((a) => new Set(a).size === a.length, 'Duplicate IDs are not allowed');
const formats = z
  .array(ReportFormatSchema)
  .min(1)
  .max(5)
  .refine((a) => new Set(a).size === a.length, 'Duplicate formats');
const channels = z
  .array(z.enum(['email', 'in_app']))
  .min(1)
  .max(2)
  .refine((a) => new Set(a).size === a.length, 'Duplicate channels');
export const ReportGenerateSchema = z
  .object({
    propertyId: z.string().uuid(),
    pack: ReportPackSchema,
    title: z.string().trim().min(2).max(120),
    from: date,
    to: date,
    timeZone: z.string().min(1).max(80),
    outletIds: ids.default([]),
    formats: formats.default(['pdf', 'xlsx', 'csv']),
    recipientIds: ids.default([]),
    channels: channels.default(['in_app']),
    retentionDays: z.number().int().min(1).max(2190).default(90),
  })
  .strict();
export type ReportGenerate = z.infer<typeof ReportGenerateSchema>;
export const ReportScheduleSchema = ReportGenerateSchema.omit({ from: true, to: true })
  .extend({
    frequency: ReportFrequencySchema,
    localTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    weekStart: z.number().int().min(1).max(7).default(1),
    fiscalStartMonth: z.number().int().min(1).max(12).default(1),
    deliveryDay: z.number().int().min(1).max(28).default(1),
    graceHours: z.number().int().min(0).max(168).default(0),
    status: z.enum(['active', 'paused']).default('paused'),
  })
  .strict();
export type ReportScheduleInput = z.infer<typeof ReportScheduleSchema>;
export const ReportScheduleUpdateSchema = ReportScheduleSchema.omit({ propertyId: true }).extend({
  revision: z.number().int().min(0),
});
export const ReportQuerySchema = z
  .object({
    propertyId: z.string().uuid().optional(),
    outletId: z.string().uuid().optional(),
    pack: ReportPackSchema.optional(),
    status: z.string().max(30).optional(),
    frequency: z
      .enum(['on_demand', 'daily', 'weekly', 'monthly', 'quarterly', 'semiannual', 'annual'])
      .optional(),
    search: z.string().max(120).optional(),
    from: date.optional(),
    to: date.optional(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    cursor: z.string().uuid().optional(),
    limit: z.coerce.number().int().min(1).max(50).default(25),
  })
  .strict();
export type ReportQuery = z.infer<typeof ReportQuerySchema>;
export const ReportRecipientSchema = z
  .object({
    userId: z.string().uuid(),
    packs: z.array(ReportPackSchema).min(1).max(7),
    outletIds: ids.default([]),
    emailEnabled: z.boolean().default(false),
    inAppEnabled: z.boolean().default(true),
    revision: z.number().int().min(0).optional(),
  })
  .strict();
export const ReportEmailProviderSchema = z.enum(['smtp', 'resend', 'brevo']);
export type ReportEmailProvider = z.infer<typeof ReportEmailProviderSchema>;
export const ReportEmailSchema = z
  .object({
    provider: ReportEmailProviderSchema.default('smtp'),
    host: z.string().trim().max(253).default(''),
    port: z
      .number()
      .int()
      .refine((n) => [465, 587, 2525].includes(n), 'Use port 465, 587 or 2525')
      .default(587),
    secure: z.boolean().default(false),
    fromName: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .refine((v) => !/[\r\n]/.test(v)),
    fromEmail: z.string().email().max(254),
    username: z.string().trim().max(254).default(''),
    password: z.string().min(1).max(4096).optional(),
    apiKey: z.string().trim().min(10).max(4096).optional(),
    nativeWebhookSecret: z.string().trim().min(24).max(512).optional(),
    enabled: z.boolean().default(false),
    revision: z.number().int().min(0),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.provider === 'brevo' && v.nativeWebhookSecret && v.nativeWebhookSecret.length < 32)
      ctx.addIssue({
        code: 'custom',
        path: ['nativeWebhookSecret'],
        message: 'Use at least 32 characters for a Brevo webhook token',
      });
    if (v.provider === 'smtp') {
      if (!/^[a-zA-Z0-9.-]{3,253}$/.test(v.host))
        ctx.addIssue({ code: 'custom', path: ['host'], message: 'Enter a valid SMTP hostname' });
      if (!v.username)
        ctx.addIssue({
          code: 'custom',
          path: ['username'],
          message: 'An SMTP username is required',
        });
      if (v.secure !== (v.port === 465))
        ctx.addIssue({
          code: 'custom',
          path: ['port'],
          message: 'Use implicit TLS on 465 and STARTTLS on 587/2525',
        });
    }
    if (
      v.provider === 'resend' &&
      v.nativeWebhookSecret &&
      !/^whsec_[a-zA-Z0-9+/=_-]+$/.test(v.nativeWebhookSecret)
    )
      ctx.addIssue({
        code: 'custom',
        path: ['nativeWebhookSecret'],
        message: 'Use the signing secret from your Resend webhook settings',
      });
  });
export const ReportVerificationSchema = z
  .object({
    code: z
      .string()
      .trim()
      .regex(/^\d{8}$/),
  })
  .strict();
export const ReportWebhookSchema = z
  .object({
    eventId: z.string().min(8).max(120),
    deliveryId: z.string().uuid(),
    event: z.enum(['delivered', 'bounced', 'complained']),
    timestamp: z.number().int(),
  })
  .strict();
export interface ReportColumn {
  key: string;
  label: string;
  type: 'text' | 'number' | 'minor';
  currencyKey?: string;
}
export interface ReportTable {
  id: string;
  title: string;
  columns: ReportColumn[];
  rows: Array<Record<string, string | number | null>>;
  note?: string;
}
export interface ReportSnapshot {
  schemaVersion: 'report-v1';
  title: string;
  pack: ReportPack;
  property: { id: string; name: string; timeZone: string };
  period: { from: string; to: string; start: string; endExclusive: string; timeZone: string };
  generatedAt: string;
  revision: number;
  quality: 'preliminary' | 'final' | 'corrected';
  scope: { outletIds: string[]; outletNames: string[] };
  warnings: string[];
  definitions: string[];
  tables: ReportTable[];
  summary: Array<{ label: string; value: string; currency?: string }>;
}
export interface ReportRunView {
  id: string;
  propertyId: string;
  title: string;
  pack: ReportPack;
  frequency: string;
  timeZone: string;
  localFrom: string;
  localTo: string;
  status: string;
  quality: string;
  revision: number;
  supersedesId: string | null;
  createdAt: string;
  generatedAt: string | null;
  expiresAt: string;
  formats: ReportFormat[];
  warnings: string[];
  error: string | null;
  outletIds: string[];
  hold: boolean;
  artifacts: Array<{ id: string; format: ReportFormat; sizeBytes: number; sha256: string }>;
  preview?: {
    summary: ReportSnapshot['summary'];
    tables: ReportTable[];
    definitions: string[];
    scope: ReportSnapshot['scope'];
  } | null;
}
export interface ReportScheduleView extends ReportScheduleInput {
  id: string;
  ownerId: string;
  nextRunAt: string;
  lastRunAt: string | null;
  lastError: string | null;
  revision: number;
  createdAt: string;
}
export interface ReportRecipientView {
  id: string;
  propertyId: string;
  userId: string;
  packs: ReportPack[];
  outletIds: string[];
  emailEnabled: boolean;
  inAppEnabled: boolean;
  verifiedEmail: string | null;
  emailVerifiedAt: string | null;
  suppressedReason: string | null;
  revokedAt: string | null;
  revision: number;
  user: {
    id: string;
    name: string;
    email: string;
    status: string;
    roleAssignments: Array<{ role: string; propertyId: string; outletId: string | null }>;
  };
}
export interface ReportEmailView {
  provider: ReportEmailProvider;
  apiKeyConfigured: boolean;
  configuredApiProviders: string[];
  nativeWebhookConfigured: boolean;
  nativeWebhookUrl: string;
  propertyId: string;
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  fromName: string;
  fromEmail: string;
  username: string;
  passwordConfigured: boolean;
  revision: number;
  testedAt: string | null;
  testedRevision: number | null;
  webhookConfigured: boolean;
  storageConfigured: boolean;
}
export interface ReportDeliveryView {
  provider: string | null;
  providerMessageId: string | null;
  id: string;
  propertyId: string;
  channel: string;
  status: string;
  attempts: number;
  lastError: string | null;
  messageId: string | null;
  createdAt: string;
  deliveredAt: string | null;
  run: { id: string; title: string; localFrom: string; localTo: string; status: string };
  recipient: { id: string; user: { name: string; email: string } };
}
export interface ReportInboxData {
  items: Array<{
    id: string;
    title: string;
    body: string;
    runId: string;
    propertyId: string;
    readAt: string | null;
    createdAt: string;
  }>;
  unread: number;
  capped: boolean;
  recipients: Array<{
    id: string;
    propertyId: string;
    emailEnabled: boolean;
    inAppEnabled: boolean;
    emailVerifiedAt: string | null;
    verifiedEmail: string | null;
    suppressedReason: string | null;
  }>;
}
