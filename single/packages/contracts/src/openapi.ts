import {
  extendZodWithOpenApi,
  OpenAPIRegistry,
  OpenApiGeneratorV3,
} from '@asteasolutions/zod-to-openapi';
import { QrTokenSchema, SessionResponseSchema, LanguageTagSchema } from './schemas/qr-session.js';
import { GetMenuQuerySchema, MenuResponseSchema } from './schemas/menu.js';
import { CartItemInputSchema, CartResponseSchema } from './schemas/cart.js';
import { PlaceOrderInputSchema, PlaceOrderResponseSchema } from './schemas/order.js';
import { FirsBlockSchema } from './schemas/firs.js';
import { z } from 'zod';

extendZodWithOpenApi(z);

export const registry = new OpenAPIRegistry();

/** Shared components */
registry.register('LanguageTag', LanguageTagSchema);

/** POST /session — FR-GS-001 */
registry.registerPath({
  method: 'post',
  path: '/api/v1/session',
  tags: ['guest'],
  summary: 'Exchange QR token for a guest session',
  request: { body: { content: { 'application/json': { schema: QrTokenSchema } } } },
  responses: {
    200: {
      description: 'Guest session issued',
      content: { 'application/json': { schema: SessionResponseSchema } },
    },
    400: { description: 'Invalid or revoked QR token' },
    429: { description: 'Rate-limited per QR token and per IP' },
  },
});

/** GET /menu — FR-CM-001 */
registry.registerPath({
  method: 'get',
  path: '/api/v1/menu',
  tags: ['guest'],
  summary: 'Outlet menu resolved to guest language and active daypart',
  request: { query: GetMenuQuerySchema },
  responses: {
    200: { description: 'Menu', content: { 'application/json': { schema: MenuResponseSchema } } },
  },
});

/** POST /cart/items — FR-CO-001/CO-002 */
registry.registerPath({
  method: 'post',
  path: '/api/v1/cart/items',
  tags: ['guest'],
  summary: 'Add item + modifiers + notes (allergen-conflict warnings returned)',
  request: { body: { content: { 'application/json': { schema: CartItemInputSchema } } } },
  responses: {
    200: {
      description: 'Updated cart with allergen warnings',
      content: { 'application/json': { schema: CartResponseSchema } },
    },
    422: { description: 'Allergen conflict requires explicit acknowledgement' },
  },
});

/** POST /orders — FR-CO-005/PA-001/FE-002/PA-006+GS-008 */
registry.registerPath({
  method: 'post',
  path: '/api/v1/orders',
  tags: ['guest'],
  summary: 'Place order (B2C fire-and-report; B2B/B2G pre-clearance gated)',
  request: { body: { content: { 'application/json': { schema: PlaceOrderInputSchema } } } },
  responses: {
    200: {
      description: 'Order placed',
      content: { 'application/json': { schema: PlaceOrderResponseSchema } },
    },
    409: { description: 'B2B/B2G awaiting FIRS clearance — folio cannot be issued yet' },
  },
});

/** GET /orders/{id} — FR-OL-001 revision re-sync anchor */
registry.registerPath({
  method: 'get',
  path: '/api/v1/orders/{id}',
  tags: ['guest'],
  summary: 'Order status, ETA, items, totals (re-sync anchor for reconnecting WS clients)',
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      description: 'Order',
      content: { 'application/json': { schema: PlaceOrderResponseSchema } },
    },
  },
});

/** A thin wrapper for callers: an Order response may include a `firs` block — FR-FE-006. */
registry.register('FirsBlock', FirsBlockSchema);

export const openApiDocument = new OpenApiGeneratorV3(registry.definitions).generateDocument({
  openapi: '3.0.3',
  info: {
    title: 'Hotel QR Code Ordering Platform',
    version: '0.0.1',
    description:
      'Single-tenant per-hotel API. Tweaks at the image boundary, not the contract. See docs-single/12-srs.md.',
  },
});
