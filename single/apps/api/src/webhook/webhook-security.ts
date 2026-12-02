import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { request } from 'node:https';
import { CORRELATION_HEADER, ensureCorrelationId } from '../telemetry/correlation.js';

function privateV4(address: string) {
  const bytes = address.split('.').map(Number);
  const [a, b] = bytes;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

export function isPrivateAddress(address: string): boolean {
  const normalized = address.toLowerCase().split('%')[0];
  if (isIP(normalized) === 4) return privateV4(normalized);
  if (isIP(normalized) !== 6) return true;
  if (normalized === '::' || normalized === '::1') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd') || /^fe[89ab]/.test(normalized))
    return true;
  const mapped = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1];
  return mapped ? privateV4(mapped) : false;
}

async function resolveSafeWebhookUrl(value: string) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password)
    throw new Error('Webhook URL must be HTTPS and contain no credentials');
  if (url.hostname === 'localhost' || url.hostname.endsWith('.localhost'))
    throw new Error('Webhook URL cannot target localhost');
  const addresses = await lookup(url.hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new Error('Webhook URL resolves to a private or reserved address');
  }
  return { url, address: addresses[0]! };
}

export async function assertSafeWebhookUrl(value: string) {
  return (await resolveSafeWebhookUrl(value)).url;
}

/** Resolve, validate, and pin the connection to the checked address to prevent DNS rebinding. */
export async function postSafeWebhook(
  value: string,
  body: string | Buffer,
  headers: Record<string, string>,
) {
  const { url, address } = await resolveSafeWebhookUrl(value);
  return new Promise<number>((resolve, reject) => {
    const req = request(
      url,
      {
        method: 'POST',
        headers: {
          ...headers,
          [CORRELATION_HEADER]: ensureCorrelationId(),
          'content-length': Buffer.byteLength(body).toString(),
        },
        timeout: 10_000,
        lookup: (_hostname, _options, callback) => callback(null, address.address, address.family),
      },
      (response) => {
        response.resume();
        response.once('end', () => resolve(response.statusCode ?? 0));
      },
    );
    req.once('timeout', () => req.destroy(new Error('Webhook request timed out')));
    req.once('error', reject);
    req.end(body);
  });
}
