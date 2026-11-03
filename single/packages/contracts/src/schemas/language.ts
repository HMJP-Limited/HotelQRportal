import { z } from '../zod.js';

/** Language tags rendered by the guest and staff applications. */
export const LanguageTagSchema = z.enum([
  'en',
  'en-NG',
  'pcm',
  'yo',
  'ha',
  'ig',
  'fr',
  'de',
  'es',
  'pt-BR',
  'zh-CN',
  'ja',
  'ar',
]);
export type LanguageTag = z.infer<typeof LanguageTagSchema>;
