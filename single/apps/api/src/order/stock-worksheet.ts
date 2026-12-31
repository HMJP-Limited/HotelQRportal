import { ForbiddenException } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { assistedOutletScope } from './assisted-scope.js';
import { storedBrand, receiptHeader } from '../common/hotel-identity.js';
import { summaryBranding } from '../printer/profiles.js';
import { Temporal } from '@js-temporal/polyfill';

export async function stockWorksheet(
  db: PrismaClient,
  actor: StaffUserData,
  propertyId: string,
  outletId?: string,
) {
  const sites = await db.outlet.findMany({
    where: { propertyId, status: 'active', ...assistedOutletScope(actor) },
    select: { id: true, nameI18n: true },
  });
  const enabled = await db.$queryRaw<
    { id: string }[]
  >`select outlet_id id from shift_stock_sites where property_id=${propertyId}`;
  const outlets = sites
    .filter((o) => enabled.some((e) => e.id === o.id))
    .map((o) => ({ id: o.id, name: String((o.nameI18n as { en?: string }).en || 'Outlet') }));
  if (!outletId) return { outlets };
  const outlet = outlets.find((o) => o.id === outletId);
  if (!outlet) throw new ForbiddenException();
  const hotel = await db.property.findUniqueOrThrow({
    where: { id: propertyId },
    select: {
      name: true,
      branding: true,
      receiptPrintMarginMm: true,
      receiptPrintDesign: true,
      timeZone: true,
      receiptPrintPaper: true,
    },
  });
  const { style, logo } = await summaryBranding(db, propertyId, 'count');
  const identity = storedBrand(hotel).identity;
  const header = receiptHeader(hotel.branding, identity);
  const items = await db.$queryRaw<{ sku: string; name: string; active: boolean }[]>`
 select m.sku,coalesce(nullif(m."baseNameI18n"->>'en',''),m.sku) name,m."isActive" active
 from outlet_menu_items x join menu_items m on m.id=x."menuItemId" and m."propertyId"=${propertyId}
 left join menu_categories c on c.id=m."categoryId"
 where x."outletId"=${outletId} and shift_drink(m,c.code)
 order by lower(m."baseNameI18n"->>'en'),m.sku`;
  return {
    outlet,
    hotel: identity.displayName,
    style,
    logo,
    margin: hotel.receiptPrintMarginMm,
    design: hotel.receiptPrintDesign,
    operator: style.staff ? actor.name : undefined,
    contact: style.contact
      ? [header.address, header.phone, header.email, header.website].filter(Boolean).join(' | ')
      : undefined,
    zone: hotel.timeZone,
    day: Temporal.Now.plainDateISO(hotel.timeZone).subtract({ days: 1 }).toString(),
    paper: style.paper ?? hotel.receiptPrintPaper,
    items,
  };
}
