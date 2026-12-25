import type { PrismaClient } from '@prisma/client';
import type { CollectionGateway } from './collection-gateway.js';

// Each provider body is filtered before persistence. Never capture HTTP headers,
// card / bank authorizations, identity records or previous transactions.
const fields = new Set(
  'status message code type data meta nextStep id account_name account_number assigned active bank name slug currency customer customer_code first_name last_name phone email identified metadata reference company created_at updated_at createdAt updatedAt'.split(
    ' ',
  ),
);
function publicBody(value: unknown, depth = 0): unknown {
  if (depth > 5 || Array.isArray(value)) return '[omitted]';
  if (typeof value === 'string')
    return value
      .slice(0, 1000)
      .replace(/(?:[spr]k_(?:live|test)_|Bearer\s+|whsec_|whk_)\S+/gi, '[redacted]');
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => fields.has(key))
      .map(([key, item]) => [
        key,
        key === 'account_number' && item
          ? '******' + String(item).slice(-4)
          : publicBody(item, depth + 1),
      ]),
  );
}
export function recordPoolCalls(
  db: PrismaClient,
  property: string,
  ref: string,
  gw: CollectionGateway,
) {
  return async (path: string, body?: unknown) => {
    let http: number | null = null,
      response: unknown = null;
    const at = new Date().toISOString();
    try {
      return await gw.call(path, body, (status, json) => {
        http = status;
        response = publicBody(json);
      });
    } finally {
      const entry = {
        method: body ? 'POST' : 'GET',
        path,
        at,
        request: body ?? null,
        http,
        response,
        source: http === null ? 'No provider response captured' : 'Paystack · filtered JSON',
      };
      await db.$executeRaw`update ps_pool_issues set exchanges=exchanges || ${JSON.stringify([entry])}::jsonb where property_id=${property} and reference=${ref} and state='creating'`;
    }
  };
}
