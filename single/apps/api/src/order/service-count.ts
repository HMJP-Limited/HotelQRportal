import {
  eligibleCharge,
  resolveCharge,
  type PricingPolicy,
  type ChargeLine,
} from '@hotelqr/contracts';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

export function canWaive(actor: StaffUserData | undefined, property: string, outlet: string) {
  return (
    !!actor &&
    !actor.lockedStation &&
    actor.roles.some(
      (r) =>
        r.propertyId === property &&
        (!r.outletId || r.outletId === outlet) &&
        ['group_admin', 'property_admin', 'manager'].includes(r.role),
    )
  );
}
export function servicePolicy(
  base: PricingPolicy,
  lines: ChargeLine[],
  input: { serviceUnits?: number; waiverReason?: string },
  permitted: boolean,
) {
  const rate = base.unitRate;
  const applies = rate && eligibleCharge(rate, lines);
  const units = input.serviceUnits;
  if (input.waiverReason && !permitted)
    throw new ForbiddenException('A manager for this outlet must approve exemptions.');
  if (applies && (!units || !Number.isInteger(units) || units < 1 || units > 99))
    throw new BadRequestException(
      'Enter the number of ' +
        (rate.type === 'tray' ? 'trays' : 'people') +
        ' (1–99). Use Pilot 29 or later, Desktop RC37 or the staff web portal.',
    );
  if (!applies && units !== undefined)
    throw new BadRequestException('The service rate changed. Refresh and review the order.');
  const policy = resolveCharge(base, lines, units, !!input.waiverReason);
  const detail = applies
    ? { unit: rate.type, units: units!, rateMinor: rate.value, waived: !!input.waiverReason }
    : input.waiverReason
      ? { waived: true }
      : null;
  return { policy, detail };
}
export function serviceLine(s: Record<string, unknown>): ChargeLine {
  return {
    menuSection: typeof s.menuSection === 'string' ? s.menuSection : undefined,
    categoryId: typeof s.categoryId === 'string' ? s.categoryId : null,
  };
}
