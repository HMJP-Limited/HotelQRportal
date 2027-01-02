import { verify } from 'node:crypto';
import { z } from 'zod';
export const signingKey = `-----BEGIN PUBLIC KEY-----
MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAwt3JWoI1pf7Jpnel/ymX
Cf8fiWvrd3hfoMMeIj+HemENtweqpOX/UiWZOpHeK4XrhzGQ8BcGnnisNszc1aSp
SZzZMlKQDu7SAEhQgPjNrTkLJPSG06EiHebf712N8nHvjWDnvY5Kp5JUzEpWsP/e
EBxsjvGWUFLPtvqKVU2KEyDDpHbkIuk8C+40mT3JIwzhdB6SuM+TIf+XyZfn7Bag
ihNeKf6qnWhqMbQBXe9ox/yG/udEJOdzJQJWcMERIbg+fa83Ays3MZji/rajduWJ
Me6Y8j6RUTFrslNENh9TrtcUvL1p95Qam7+KQbMin1w00HI4V1zPNZJojDAaLgrz
dkGFOaRytvmDCc3LDIEbopXXXn+PYjV5fOn0WSG8M84+L9PCcFTJleGRgdZgt0yp
5mJoXyqZTWASu7v2dzxOwgUfMbnNjtjtd7/HrvgTGki64o5A9ayg9wIFtqxWpgRh
eSNLLI71BeemNSqe6s3y2o+1Q1euqMED5b5nzpNDCy+fAgMBAAE=
-----END PUBLIC KEY-----`;
export const publisher = 'd06f9866ec0d924aaa81c0204306fe243b214363913ce9e7dd6bd466bc71aa84';
export const certExpires = '2028-12-17T00:03:22.000Z';
export const version = z
  .string()
  .regex(
    /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})(?:-rc\.(?:[1-9]\d{0,3}|48\.(?:[1-9]|[1-9][0-9]|10[0-9]|11[0-9]|12[0-9]|13[0-9]|14[0-9]|15[0-9]|16[0-9]|17[0-9]|18[0-9]|19[0-9]|20[0-9]|21[0-9]|22[0-9]|23[0-9]|24[0-9]|25[0-9]|26[0-9]|27[0-9]|28[0-9]|29[0-9]|30[0-9]|31[0-9]|32[0-9]|33[0-9]|34[0-9]|35[0-9]|36[0-9]|37[0-9]|38[0-9]|39[01])))?(?:-legacy)?$/,
  );
export const sameEdition = (a: string, b: string) =>
  a.endsWith('-legacy') === b.endsWith('-legacy');
export const rank = (v: string) => {
  const [base, rc] = version
    .parse(v)
    .replace(/-legacy$/, '')
    .split('-rc.');
  // 48.10 follows 48.9. Reserve consecutive integer slots for the RC48 patches.
  const [series, patch] = (rc ?? '10000').split('.').map(Number);
  const patches = 391;
  const ordinal = series + (series > 48 ? patches : (patch ?? 0));
  return base.split('.').reduce((n, x) => n * 10000 + Number(x), 0) * (10000 + patches) + ordinal;
};
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const metadata = z
  .object({
    product: z.literal('HotelQR POS'),
    platform: z.enum(['win-x64', 'win7-x64']),
    version,
    sha256: hash,
    archive: hash,
    helper: hash,
    app: hash,
    publisher: z.literal(publisher),
    size: z.number().int().positive().max(450000000),
    notes: z.string().min(1).max(500),
    issued: z.number().int(),
    expires: z.number().int(),
    channel: z.enum(['pilot', 'stable', 'emergency']),
  })
  .strict();
export type Envelope = { data: string; signature: string };
// Cache only the signature and parse result of an identical signed envelope.
// Eligibility, property scope, archive state and time are evaluated on each request.
const verified = new Map<string, Envelope & { meta: Readonly<z.infer<typeof metadata>> }>();
export function unpack(row: { version: string; envelope: Envelope }) {
  try {
    const { data, signature } = row.envelope;
    const hit = verified.get(row.version);
    let p = hit && hit.data === data && hit.signature === signature ? hit.meta : undefined;
    if (!p) {
      const bytes = Buffer.from(data, 'base64');
      if (!verify('sha256', bytes, signingKey, Buffer.from(signature, 'base64'))) return null;
      p = Object.freeze(metadata.parse(JSON.parse(bytes.toString())));
    }
    const now = Date.now() / 1000;
    if (
      p.version !== row.version ||
      (p.platform === 'win7-x64') !== p.version.endsWith('-legacy') ||
      p.expires <= now ||
      p.issued > now ||
      (p.version.includes('-rc.') && p.channel !== 'pilot')
    )
      return null;
    if (p !== hit?.meta && data.length < 16384 && signature.length < 2048) {
      if (verified.size >= 256) verified.delete(verified.keys().next().value!);
      verified.set(row.version, { data, signature, meta: p });
    }
    return p;
  } catch {
    return null;
  }
}
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const settings = z
  .object({
    enabled: z.boolean(),
    rapid: z.boolean().optional(),
    start: clock,
    end: clock,
    minutes: z.number().int().min(1).max(120),
  })
  .strict()
  .refine((p) => p.start !== p.end);
export const defaults = { enabled: true, start: '02:00', end: '05:00', minutes: 30 };
export function inWindow(policy: typeof defaults, zone: string, at = new Date()) {
  const t = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
  }).format(at);
  return policy.start < policy.end
    ? t >= policy.start && t < policy.end
    : t >= policy.start || t < policy.end;
}
