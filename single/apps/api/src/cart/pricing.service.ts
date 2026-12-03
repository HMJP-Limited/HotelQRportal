import { ServiceChargePlanSchema } from '@hotelqr/contracts';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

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
    // itemsSubtotal = sum of all line prices (already tax-inclusive)
    const itemsSubtotal = lines.reduce((sum, line) => {
      assertMoney(line.linePriceMinor);
      const next = sum + line.linePriceMinor;
      assertMoney(next);
      return next;
    }, 0);

    const [vatNumerator, vatDenominator] = decimalFraction(policy.vatRate);
    const [serviceNumerator, serviceDenominator] = decimalFraction(policy.serviceChargeRate);

    // taxExclusiveBase = itemsSubtotal / (1 + vatRate)
    // ofWhichVat = itemsSubtotal - taxExclusiveBase (disclosure only!)
    const taxExclusiveBase = roundHalfUp(
      BigInt(itemsSubtotal) * vatDenominator,
      vatDenominator + vatNumerator,
    );
    const ofWhichVat = itemsSubtotal - taxExclusiveBase;

    // serviceCharge is additive, computed on the tax-exclusive base
    const serviceCharge =
      policy.fixedChargeMinor !== undefined
        ? lines.length
          ? policy.fixedChargeMinor
          : 0
        : roundHalfUp(BigInt(taxExclusiveBase) * serviceNumerator, serviceDenominator);

    // total = itemsSubtotal + serviceCharge + gratuity
    // (gratuity is 0 until the guest tips after delivery)
    const gratuity = 0;
    const total = itemsSubtotal + serviceCharge + gratuity;

    assertMoney(total);
    return {
      itemsSubtotal: String(itemsSubtotal),
      ofWhichVat: String(ofWhichVat),
      serviceCharge: String(serviceCharge),
      gratuity: null,
      total: String(total),
    };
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
    property: { taxConfig: unknown; serviceChargePolicy: unknown; outletServiceCharges?: unknown },
    outletId?: string,
  ): PricingPolicy {
    const plan =
      outletId && property.outletServiceCharges
        ? ServiceChargePlanSchema.parse(property.outletServiceCharges)
        : null;
    const outlet = outletId ? plan?.outlets[outletId] : undefined;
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

export interface PricingPolicy {
  fixedChargeMinor?: number;
  vatRate: number | string;
  serviceChargeRate: number | string;
}

export interface PriceBreakdown {
  itemsSubtotal: string;
  ofWhichVat: string;
  serviceCharge: string;
  gratuity: string | null;
  total: string;
}

function decimalFraction(value: number | string): readonly [bigint, bigint] {
  const text = String(value).trim();
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/.test(text)) {
    throw new RangeError(`Invalid pricing rate: ${text}`);
  }
  const [whole = '0', decimals = ''] = text.split('.');
  const denominator = 10n ** BigInt(decimals.length);
  const numerator = BigInt(whole) * denominator + BigInt(decimals || '0');
  if (numerator < 0n || numerator > denominator * 10n) {
    throw new RangeError(`Pricing rate is outside the supported range: ${text}`);
  }
  return [numerator, denominator];
}

function roundHalfUp(numerator: bigint, denominator: bigint): number {
  if (numerator < 0n || denominator <= 0n) throw new RangeError('Invalid rounding operands');
  const result = (numerator * 2n + denominator) / (denominator * 2n);
  const value = Number(result);
  assertMoney(value);
  return value;
}

function assertMoney(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError('Money must be a non-negative safe integer in minor units');
  }
}

function policyRate(value: unknown, keys: string[], fallback: number | string): number | string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fallback;
  const record = value as Record<string, unknown>;
  const candidate = keys.map((key) => record[key]).find((entry) => entry !== undefined);
  return typeof candidate === 'number' || typeof candidate === 'string' ? candidate : fallback;
}
