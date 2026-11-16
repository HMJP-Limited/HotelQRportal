import { z } from '../zod.js';
export const SmsProviderSchema = z.enum(['termii', 'twilio', 'africastalking']);
export type SmsProvider = z.infer<typeof SmsProviderSchema>;
export const SmsProviderConfigSchema = z
  .object({
    senderId: z.string().trim().min(1).max(30),
    username: z.string().trim().max(100).default(''),
    accountSid: z.string().trim().max(40).default(''),
    baseUrl: z.string().url().max(250).default('https://v3.api.termii.com'),
    channel: z.enum(['dnd', 'generic']).default('dnd'),
  })
  .strict();
export const SaveSmsChannelSchema = z
  .object({
    provider: SmsProviderSchema,
    enabled: z.boolean(),
    revision: z.number().int().nonnegative(),
    config: SmsProviderConfigSchema,
    credential: z.string().trim().min(8).max(4096).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.provider === 'twilio' && !/^AC[0-9a-fA-F]{32}$/.test(value.config.accountSid))
      ctx.addIssue({
        code: 'custom',
        path: ['config', 'accountSid'],
        message: 'Enter a Twilio Account SID',
      });
    if (value.provider === 'africastalking' && !value.config.username)
      ctx.addIssue({
        code: 'custom',
        path: ['config', 'username'],
        message: 'An Africa’s Talking username is required',
      });
    if (value.provider === 'termii') {
      let url: URL;
      try {
        url = new URL(value.config.baseUrl);
      } catch {
        ctx.addIssue({
          code: 'custom',
          path: ['config', 'baseUrl'],
          message: 'Enter the HTTPS account base URL supplied by Termii',
        });
        return;
      }
      if (value.config.channel !== 'dnd')
        ctx.addIssue({
          code: 'custom',
          path: ['config', 'channel'],
          message: 'Use the DND route for transactional order updates and verification codes',
        });
      if (!/^[A-Za-z0-9 ]{3,11}$/.test(value.config.senderId))
        ctx.addIssue({
          code: 'custom',
          path: ['config', 'senderId'],
          message: 'Termii sender IDs must use 3–11 letters, digits or spaces',
        });
      if (
        url.protocol !== 'https:' ||
        !/(^|\.)termii\.com$/.test(url.hostname) ||
        url.username ||
        url.password ||
        (url.port && url.port !== '443') ||
        !['', '/'].includes(url.pathname) ||
        url.search ||
        url.hash
      )
        ctx.addIssue({
          code: 'custom',
          path: ['config', 'baseUrl'],
          message: 'Use the HTTPS account base URL supplied by Termii',
        });
    }
  });
export type SaveSmsChannel = z.infer<typeof SaveSmsChannelSchema>;
export const SmsTestSchema = z
  .object({
    phone: z.string().regex(/^\+[1-9]\d{5,14}$/),
    message: z.string().trim().max(320).default(''),
  })
  .strict();
export const SmsVerifySchema = z.object({ code: z.string().regex(/^\d{8}$/) }).strict();
export interface SmsChannelView {
  propertyId: string;
  provider: SmsProvider;
  enabled: boolean;
  revision: number;
  config: z.infer<typeof SmsProviderConfigSchema>;
  configs: Partial<Record<SmsProvider, z.infer<typeof SmsProviderConfigSchema>>>;
  configuredProviders: SmsProvider[];
  testedAt: string | null;
  verified: boolean;
  source: 'saved' | 'environment';
}
export const EmailConnectionTestSchema = z
  .object({
    subject: z
      .string()
      .trim()
      .min(1)
      .max(150)
      .refine((value) => !/[\r\n]/.test(value))
      .optional(),
    message: z.string().trim().max(1000).optional(),
  })
  .strict()
  .default({});
