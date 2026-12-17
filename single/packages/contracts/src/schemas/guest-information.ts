import { z } from 'zod';

// This stationery collection owns its palettes, frames and selection independently.
export const GUEST_CARD_DESIGNS = {
  signature_evergreen: ['Signature Evergreen', '#123e33', '#d2ba77', 'double'],
  ivory_editorial: ['Ivory Editorial', '#473e31', '#d4c6a9', 'ledger'],
  midnight_brass: ['Midnight Brass', '#142724', '#d6ad66', 'arch'],
  sage_retreat: ['Sage Retreat', '#405a48', '#bdcea7', 'leaves'],
  poolside_azure: ['Poolside Azure', '#105263', '#9cddd9', 'waves'],
  champagne_deco: ['Champagne Deco', '#664d34', '#e7ca92', 'steps'],
  terracotta_courtyard: ['Terracotta Courtyard', '#81402e', '#eabb97', 'arch'],
  gallery_minimal: ['Gallery Minimal', '#26312d', '#d3d5bf', 'corners'],
  burgundy_reserve: ['Burgundy Reserve', '#57243a', '#dbb988', 'double'],
  asaba_mosaic: ['Asaba Mosaic', '#12483c', '#d9ac75', 'diamonds'],
  cobalt_atelier: ['Cobalt Atelier', '#283fa2', '#d8e584', 'corners'],
  dew_afterglow: ['Dew Afterglow', '#202c52', '#96cec6', 'waves'],
  rose_quartz: ['Rose Quartz', '#752b45', '#eac0be', 'petals'],
  monochrome_studio: ['Monochrome Studio', '#212521', '#d8e085', 'ledger'],
  palm_pavilion: ['Palm Pavilion', '#1d4739', '#ecbe94', 'leaves'],
  imperial_crest: ['Imperial Crest', '#16392d', '#d9bb7b', 'crest'],
  porcelain_court: ['Porcelain Court', '#274970', '#c3d6e5', 'petals'],
  regency_ribbon: ['Regency Ribbon', '#333849', '#e4cca1', 'ribbon'],
  royal_meridian: ['Royal Meridian', '#162d40', '#d1b582', 'rays'],
  heritage_ledger: ['Heritage Ledger', '#553e2d', '#d7bd98', 'ledger'],
  pearl_salon: ['Pearl Salon', '#664855', '#ebcbd2', 'petals'],
  botanical_conservatory: ['Botanical Conservatory', '#3c5438', '#c3d6a5', 'leaves'],
  grand_colonnade: ['Grand Colonnade', '#514a40', '#ddd1b9', 'columns'],
  onyx_atelier: ['Onyx Atelier', '#252526', '#bca377', 'ribbon'],
  silk_residence: ['Silk Residence', '#635546', '#e2d1bd', 'arch'],
} as const;
export type GuestCardDesign = keyof typeof GUEST_CARD_DESIGNS;
const field = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[\u0020-\u007e\u0080-\u{10ffff}]+$/u, 'Use printable text.');
export const GUEST_HEADING_FONTS = {
  'barlow-semi-condensed': 'Barlow Semi Condensed',
  spectral: 'Spectral',
  'alegreya-sans': 'Alegreya Sans',
} as const;
export type GuestHeading = 'title' | 'directory' | 'notices';
export const GUEST_HEADING_SIZES = {
  title: { min: 22, max: 36, default: 30 },
  directory: { min: 13, max: 22, default: 17 },
  notices: { min: 13, max: 22, default: 17 },
} as const;
function headingStyle(key: GuestHeading) {
  const { min, max } = GUEST_HEADING_SIZES[key];
  return z.object({
    family: z.enum(['barlow-semi-condensed', 'spectral', 'alegreya-sans']),
    weight: z.union([z.literal(400), z.literal(500), z.literal(700)]),
    size: z.number().int().min(min).max(max),
  });
}
export type GuestHeadingStyle = z.infer<ReturnType<typeof headingStyle>>;
export function defaultGuestHeading(key: GuestHeading): GuestHeadingStyle {
  return { family: 'barlow-semi-condensed', weight: 700, size: GUEST_HEADING_SIZES[key].default };
}
export const WHATSAPP_NOTICE_DESIGNS = {
  stripe: 'Concierge Stripe',
  banner: 'Signature Banner',
  frame: 'Classic Double Frame',
  ticket: 'Concierge Ticket',
  bubble: 'Chat Bubble',
  rule: 'Editorial Rule',
  split: 'Split Panel',
} as const;
export type WhatsAppNoticeDesign = keyof typeof WHATSAPP_NOTICE_DESIGNS;
export function guestWhatsAppUrl(number: string) {
  const cleaned = number
    .trim()
    .replace(/[\s().-]/g, '')
    .replace(/^00/, '+');
  return /^\+[1-9]\d{6,14}$/.test(cleaned) ? 'https://wa.me/' + cleaned.slice(1) : undefined;
}
export const GuestCardSchema = z
  .object({
    design: z.enum(Object.keys(GUEST_CARD_DESIGNS) as [GuestCardDesign, ...GuestCardDesign[]]),
    title: field(64),
    whatsappNotice: z
      .object({
        design: z.enum(
          Object.keys(WHATSAPP_NOTICE_DESIGNS) as [WhatsAppNoticeDesign, ...WhatsAppNoticeDesign[]],
        ),
        showQr: z.boolean(),
      })
      .optional(),
    typography: z
      .object({
        title: headingStyle('title'),
        directory: headingStyle('directory'),
        notices: headingStyle('notices'),
      })
      .partial()
      .optional(),
    directoryHeading: field(50),
    noticeHeading: field(50),
    extensionHeading: field(24).optional(),
    contacts: z
      .array(
        z.object({
          label: field(64),
          number: field(44),
          kind: z.enum(['extension', 'phone', 'whatsapp']).optional(),
          emphasized: z.boolean().optional(),
        }),
      )
      .max(40),
    notices: z
      .array(
        z.object({
          text: field(260),
          fee: z
            .object({
              amount: z.string().regex(/^(0|[1-9]\d{0,8})(\.\d{1,2})?$/),
              currency: z.string().regex(/^[A-Z]{3}$/),
            })
            .optional(),
        }),
      )
      .max(20),
  })
  .superRefine((card, ctx) => {
    if (!card.whatsappNotice?.showQr) return;
    card.contacts.forEach((contact, index) => {
      if (guestContactKind(contact) === 'whatsapp' && !guestWhatsAppUrl(contact.number)) {
        ctx.addIssue({
          code: 'custom',
          path: ['contacts', index, 'number'],
          message:
            'Use an international WhatsApp number with + and the country code to print a chat QR code.',
        });
      }
    });
  });
export type GuestCard = z.infer<typeof GuestCardSchema>;
type GuestContact = GuestCard['contacts'][number];
export function guestContactKind(contact: GuestContact): NonNullable<GuestContact['kind']> {
  if (contact.kind) return contact.kind;
  if (/whats\s*app/i.test(contact.label)) return 'whatsapp';
  return contact.number.trim().startsWith('+') || contact.number.replace(/\D/g, '').length >= 7
    ? 'phone'
    : 'extension';
}
export function guestContactEmphasis(contact: GuestContact) {
  return contact.emphasized ?? /^(reception|security)$/i.test(contact.label.trim());
}
export const blankGuestCard = (): GuestCard => ({
  design: 'signature_evergreen',
  title: 'Guest information',
  directoryHeading: 'Hotel directory',
  noticeHeading: 'House notices',
  contacts: [],
  notices: [],
});
export type GuestCardSettings = {
  card: GuestCard;
  revision: number;
  propertyName: string;
  currency: string;
};
export const SaveGuestCardSchema = z.object({
  card: GuestCardSchema,
  expectedRevision: z.number().int().nonnegative(),
});
export const GuestCardPrintQuery = z.object({
  format: z.enum(['preview', 'pdf', 'png', 'jpeg']).default('preview'),
  paper: z.enum(['a5', 'a4', 'letter']).default('a5'),
  page: z.coerce.number().int().min(1).max(200).default(1),
  revision: z.coerce.number().int().nonnegative().optional(),
});
export type GuestCardPreview = { svg: string; pages: number; page: number };
