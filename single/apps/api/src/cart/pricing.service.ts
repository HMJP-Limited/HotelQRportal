import {
  orderTotals,
  assertMoney,
  type PricingPolicy,
  type PriceBreakdown,
} from '@hotelqr/contracts';
export type { PricingPolicy, PriceBreakdown } from '@hotelqr/contracts';
import { ServiceChargePlanSchema } from '@hotelqr/contracts';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

// Always load through the ordering outlet's property. Only IDs are needed for pricing.
export const roomPricingOutlets = {
  where: { type: 'in_room_dining', status: 'active' },
  select: { id: true },
} as const;

/**
 * Pricing engine implementing FR-CO-003 and 08-api-contracts.md §7.
 *
 * Key rules:
 * - itemsSubtotal is TAX-INCLUSIVE (the menu price already contains VAT)
 * - ofWhichVat is DISCLOSURE ONLY — never added to total
 * - serviceCharge is ADDITIVE, computed on the tax-exclusive base
 * - total = itemsSubtotal + serviceCharge + gratuity
 * - All money is integer minor units (kobo for NGN), never float
 * - Rounding: half-up per line, then per charge component — never on a running total
 */
@Injectable()
export class PricingService {
  private readonly defaultPolicy: PricingPolicy;

  constructor(private readonly config: ConfigService) {
    this.defaultPolicy = {
      vatRate: this.config.get<number>('hotel.vatRate') ?? 0.075,
      serviceChargeRate: this.config.get<number>('hotel.serviceChargeRate') ?? 0.1,
    };
  }

  /**
   * Compute the full price breakdown for a set of cart lines.
   */
  computeTotals(
    lines: { linePriceMinor: number }[],
    policy: PricingPolicy = this.defaultPolicy,
  ): PriceBreakdown {
    return orderTotals(lines, policy);
  }
  /**
   * Compute a single line's price including modifier deltas.
   * priceMinor = base menu item price (tax-inclusive) in minor units.
   */
  computeLinePrice(
    basePrice: number,
    quantity: number,
    modifierDeltas: number[],
  ): { unitPriceMinor: number; linePriceMinor: number } {
    assertMoney(basePrice);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99) {
      throw new RangeError('Quantity must be an integer between 1 and 99');
    }
    modifierDeltas.forEach(assertMoney);
    const modifierTotal = modifierDeltas.reduce((sum, d) => sum + d, 0);
    const unitPriceMinor = basePrice + modifierTotal;
    const linePriceMinor = unitPriceMinor * quantity;
    assertMoney(unitPriceMinor);
    assertMoney(linePriceMinor);
    return { unitPriceMinor, linePriceMinor };
  }

  policyFrom(
    property: {
      taxConfig: unknown;
      serviceChargePolicy: unknown;
      outletServiceCharges?: unknown;
      outlets?: { id: string }[];
    },
    outletId?: string,
    roomDelivery = false,
  ): PricingPolicy {
    const plan =
      outletId && property.outletServiceCharges
        ? ServiceChargePlanSchema.parse(property.outletServiceCharges)
        : null;
    // A room delivery uses one room-service policy in place of the selling outlet's
    // fee. Keep the original policy if the hotel has no unique configured room outlet.
    const roomOutlets = roomDelivery
      ? property.outlets?.filter(({ id }) => plan?.outlets[id])
      : undefined;
    const chargeOutletId = roomOutlets?.length === 1 ? roomOutlets[0]!.id : outletId;
    const outlet = chargeOutletId ? plan?.outlets[chargeOutletId] : undefined;
    const special = outlet?.enabled
      ? plan?.specialRates.find((r) => r.id === outlet.specialRateId && r.enabled)?.rate
      : undefined;
    const override =
      outlet?.enabled === false
        ? 0
        : special?.type === 'percent'
          ? special.value
          : outlet?.percentBps;

    return {
      vatRate: policyRate(property.taxConfig, ['vatRate', 'rate'], this.defaultPolicy.vatRate),
      ...(special && 'scope' in special ? { unitRate: special } : {}),
      ...(special?.type === 'fixed' ? { fixedChargeMinor: special.value } : {}),
      serviceChargeRate:
        override != null
          ? override / 10000
          : policyRate(
              property.serviceChargePolicy,
              ['serviceChargeRate', 'rate'],
              this.defaultPolicy.serviceChargeRate,
            ),
    };
  }
}

function policyRate(value: unknown, keys: string[], fallback: number | string): number | string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fallback;
  const record = value as Record<string, unknown>;
  const candidate = keys.map((key) => record[key]).find((entry) => entry !== undefined);
  return typeof candidate === 'number' || typeof candidate === 'string' ? candidate : fallback;
}
