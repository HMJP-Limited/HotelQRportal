import { z } from 'zod';
import type { Context, Outlet } from '../features/assisted-orders/page.js';
import { productImageUrl } from '../features/management/product-image-url.js';
import { api, ApiError } from '../lib/api.js';
import type { StaffIdentity } from '../lib/auth.js';
import { deskSetting, vault } from './bridge.js';

const id = z.string().min(1);
const section = z.enum(['food', 'drinks', 'services']);
const tags = z.array(z.string());
const rate = z
  .union([z.string(), z.number()])
  .refine((v) => /^(0|[1-9]\d*)(\.\d{1,6})?$/.test(String(v)) && Number(v) <= 10);
const policy = z.object({
  vatRate: rate,
  serviceChargeRate: rate,
  fixedChargeMinor: z.int().nonnegative().optional(),
  unitRate: z
    .object({
      type: z.enum(['tray', 'person']),
      value: z.int().nonnegative(),
      scope: z.enum(['all', 'food', 'categories']),
      categoryIds: tags,
    })
    .optional(),
});
const option = z.object({
  id,
  name: id,
  priceDeltaMinor: z
    .string()
    .regex(/^-?\d+$/)
    .refine((v) => Number.isSafeInteger(Number(v))),
  allergenTags: tags,
});
const item = z.object({
  id,
  name: id,
  barcodes: z
    .array(
      z.object({
        id: id.optional(),
        key: id,
        units: z.number().int().min(1).max(99),
        label: id,
        alternative: id.optional(),
      }),
    )
    .optional(),
  sku: z
    .string()
    .nullish()
    .transform((v) => v ?? undefined),
  menuSection: section.optional(),
  stockLimit: z.number().int().optional(),
  priceMinor: z
    .string()
    .regex(/^\d+$/)
    .refine((v) => Number.isSafeInteger(Number(v))),
  category: z.object({ id, name: id }).nullish(),
  allergenTags: tags,
  imageUrl: z.string().nullish(),
  photoFit: z.enum(['cover', 'contain']).nullish(),
  modifierGroups: z.array(
    z.object({
      id,
      name: id,
      type: id,
      min: z.int().nonnegative(),
      max: z.int().nonnegative().nullable(),
      options: z.array(option),
    }),
  ),
});
export const catalogueSchema = z.object({
  pricing: policy,
  roomPricing: policy,
  pricingRevision: z.int().nonnegative(),
  paused: z.boolean(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  checkoutMethods: z.array(
    z.enum(['manual_transfer', 'manual_pos', 'room_charge', 'cash_on_delivery', 'card']),
  ),
  preparationRule: z
    .object({ source: id, food: id, drinks: id, autoPrint: z.boolean() })
    .optional(),
  posMenus: z
    .object({ order: z.array(section), initial: section, hideEmpty: z.boolean() })
    .optional(),
  tables: z.array(z.object({ id, label: id })),
  rooms: z.array(z.object({ id, number: id })),
  items: z.array(item).refine((rows) => new Set(rows.map((i) => i.id)).size === rows.length),
});
type Catalogue = z.infer<typeof catalogueSchema>;
export type SavedMenu = { at: number; version: string; stored: boolean };
export type PosContext = Context & { pricingRevision?: number; snapshot?: SavedMenu };
const record = z.object({
  scope: id,
  at: z.int().positive(),
  version: z.string().regex(/^[a-f0-9]{64}$/),
  data: catalogueSchema,
});
const key = (user: StaffIdentity, outlet: string) =>
  'hotelqr.catalogue.' + user.id + '.v1.' + outlet;
function scope(user: StaffIdentity, outlet: string) {
  return JSON.stringify([
    user.id,
    outlet,
    deskSetting('outlet'),
    user.roles.map((r) => [r.role, r.propertyId, r.outletId]).sort(),
  ]);
}
export const maxAge = 24 * 3600_000;
export function fresh(at: number, now = Date.now()) {
  return at <= now && now - at < maxAge;
}
export const menuKey = (user: string, outlet: string) => [
  'assisted-menu',
  user,
  outlet,
  'order',
  true,
];
export const endpoint = '/api/v1/staff/assisted-orders/outlets';
export function blocked(error: unknown) {
  return error instanceof ApiError && [401, 403, 404].includes(error.status);
}
export function savedMenu(user: StaffIdentity, outlet: string): PosContext | undefined {
  try {
    const raw = vault.getItem(key(user, outlet));
    if (!raw) return;
    const { scope: owner, data, at, version } = record.parse(JSON.parse(raw));
    if (owner !== scope(user, outlet) || !fresh(at)) return;
    return {
      ...data,
      rooms: data.rooms.map((r) => ({ ...r, roomChargeAvailable: false })),
      cardAvailable: false,
      bankTransferAvailable: false,
      canWaive: false,
      snapshot: { at, version, stored: true },
    };
  } catch {
    return;
  }
}
export function restrictMenus(user: StaffIdentity, outlets: Outlet[]) {
  const prefix = key(user, '');
  const allowed = new Set(outlets.map((o) => key(user, o.id)));
  for (const k of window.hotelPOS!.keys(prefix)) if (!allowed.has(k)) vault.removeItem(k);
}
export async function saveMenu(
  user: StaffIdentity,
  outlet: string,
  data: Catalogue,
  signal: AbortSignal,
) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(data)),
  );
  const version = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join(
    '',
  );
  const at = Date.now();
  if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
  try {
    const k = key(user, outlet);
    vault.setItem(k, JSON.stringify({ scope: scope(user, outlet), at, version, data }));
    return { at, version, stored: true };
  } catch {
    return { at, version, stored: false };
  }
}
export async function fetchMenu(
  user: StaffIdentity,
  outlet: string,
  signal: AbortSignal,
): Promise<PosContext> {
  try {
    const result = await api<Context>(endpoint + '/' + outlet + '?posMenus=1&showStock=1', {
      signal,
    });
    const parsed = catalogueSchema.safeParse(result);
    if (!parsed.success) throw new Error('Incomplete menu. Retry synchronisation.');
    const snapshot = await saveMenu(user, outlet, parsed.data, signal);
    return { ...result, snapshot };
  } catch (error) {
    if (!signal.aborted && blocked(error)) {
      try {
        vault.removeItem(key(user, outlet));
      } catch {
        /* The server denial still takes precedence. */
      }
    }
    throw error;
  }
}
export function catalogueImages(menus: Context[]) {
  const urls = new Set<string>();
  for (const menu of menus)
    for (const item of menu.items) {
      const path = productImageUrl(item.imageUrl);
      if (path && /^\/api\/v1\/catalog\/images\/[a-f0-9-]{36}\/[a-f0-9]{64}\.webp$/.test(path))
        urls.add(path);
    }
  return [...urls].sort();
}
export async function downloadImages(
  urls: string[],
  signal: AbortSignal,
  progress: (done: number, saved: number) => void,
) {
  let i = 0,
    done = 0,
    saved = 0;
  async function worker() {
    while (!signal.aborted && i < urls.length) {
      const path = urls[i++];
      const task = new AbortController();
      const cancel = () => task.abort();
      const timer = setTimeout(cancel, 15000);
      signal.addEventListener('abort', cancel, { once: true });
      try {
        const response = await fetch(path, {
          credentials: 'omit',
          redirect: 'error',
          signal: task.signal,
          cache: 'no-store',
        });
        if (response.ok && response.headers.get('X-HotelQR-Photo') === 'saved') saved++;
        await response.body?.cancel();
      } catch {
        /* Optional artwork is retried separately from prices. */
      } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
      }
      if (!signal.aborted) progress(++done, saved);
    }
  }
  await Promise.all([worker(), worker(), worker()]);
}
