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
  private readonly vatRate: number;
  private readonly serviceChargeRate: number;

  constructor(private readonly config: ConfigService) {
    this.vatRate = this.config.get<number>('hotel.vatRate') ?? 0.075;
    this.serviceChargeRate = this.config.get<number>('hotel.serviceChargeRate') ?? 0.1;
  }

  /**
   * Compute the full price breakdown for a set of cart lines.
   */
  computeTotals(lines: { linePriceMinor: number }[]): PriceBreakdown {
    // itemsSubtotal = sum of all line prices (already tax-inclusive)
    const itemsSubtotal = lines.reduce((sum, line) => sum + line.linePriceMinor, 0);

    // taxExclusiveBase = itemsSubtotal / (1 + vatRate)
    // ofWhichVat = itemsSubtotal - taxExclusiveBase (disclosure only!)
    const taxExclusiveBase = Math.round(itemsSubtotal / (1 + this.vatRate));
    const ofWhichVat = itemsSubtotal - taxExclusiveBase;

    // serviceCharge is additive, computed on the tax-exclusive base
    const serviceCharge = Math.round(taxExclusiveBase * this.serviceChargeRate);

    // total = itemsSubtotal + serviceCharge + gratuity
    // (gratuity is 0 until the guest tips after delivery)
    const gratuity = 0;
    const total = itemsSubtotal + serviceCharge + gratuity;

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
    const modifierTotal = modifierDeltas.reduce((sum, d) => sum + d, 0);
    const unitPriceMinor = basePrice + modifierTotal;
    const linePriceMinor = unitPriceMinor * quantity;
    return { unitPriceMinor, linePriceMinor };
  }
}

export interface PriceBreakdown {
  itemsSubtotal: string;
  ofWhichVat: string;
  serviceCharge: string;
  gratuity: string | null;
  total: string;
}
