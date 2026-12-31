/**
 * @hotelqr/contracts — the single shared contract surface.
 *
 * zod schemas defined here are consumed by:
 *   - NestJS DTO validation at the API boundary
 *   - the guest PWA and staff SPA for typed responses
 *   - the BullMQ worker for job payloads
 *   - the zod-to-openapi generator for `openapi.json`
 *
 * Drift is impossible by construction — there is one definition site.
 * See `06-tech-stack.md` §2 ("One contract, no drift") and `08-api-contracts.md` §8.
 */

export * from './schemas/money.js';
export * from './schemas/language.js';
export * from './schemas/property.js';
export * from './schemas/brand.js';
export * from './schemas/brand-identity.js';
export * from './schemas/hotel-information.js';
export * from './schemas/guest-presentation.js';
export * from './schemas/auth.js';
export * from './schemas/scim.js';
export * from './schemas/qr-session.js';
export * from './schemas/qr-design.js';
export * from './schemas/menu.js';
export * from './catalogue-group.js';
export * from './schemas/cart.js';
export * from './schemas/order.js';
export * from './schemas/payment.js';
export * from './schemas/firs.js';
export * from './schemas/admin.js';
export * from './schemas/telemetry.js';
export * from './schemas/experience.js';
export * from './schemas/operations.js';
export * from './schemas/webhook.js';
export * from './schemas/loyalty.js';
export * from './schemas/warehouse.js';
export * from './schemas/reservation.js';
export * from './schemas/restaurant.js';
export * from './direction.js';
export * from './schemas/staff-appearance.js';
export * from './schemas/staff-auth-theme.js';

export { registry, openApiDocument } from './openapi.js';
export * from './schemas/staff-access.js';

export * from './schemas/guest-presentation.js';
export * from './schemas/system-overview.js';

export * from './schemas/operations-board.js';

export * from './schemas/system-finance.js';

export * from './staff-permissions.js';

export * from './schemas/reports.js';

export * from './schemas/notification-settings.js';
export * from './schemas/notification-centre.js';
export * from './schemas/receipt-printing.js';
export * from './schemas/assisted-order.js';
export * from './schemas/service-charges.js';
export * from './schemas/guest-information.js';

export * from './pricing.js';
export * from './schemas/print-management.js';
export * from './barcode.js';
export * from './staff-tasks.js';
export * from './greeting-access.js';

export * from './schemas/promotions.js';

export * from './pos-header.js';

export { transactionLabel } from './transaction-label.js';
export * from './close-review.js';
export * from './reception.js';
export * from './guest-register.js';
