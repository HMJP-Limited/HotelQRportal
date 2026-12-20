export type ChargeLine = { menuSection?: string; categoryId?: string | null };
export type UnitRate = {
  type: 'tray' | 'person';
  value: number;
  scope: 'all' | 'food' | 'categories';
  categoryIds: string[];
};
export function eligibleCharge(rate: UnitRate, lines: ChargeLine[]) {
  return lines.some(
    (l) =>
      rate.scope === 'all' ||
      (rate.scope === 'food'
        ? l.menuSection === 'food'
        : !!l.categoryId && rate.categoryIds.includes(l.categoryId)),
  );
}
// Resolve once per delivery. Adding more dishes to the same tray does not increase the count.
export function resolveCharge(
  policy: PricingPolicy,
  lines: ChargeLine[],
  units?: number,
  waived = false,
): PricingPolicy {
  const rate = policy.unitRate;
  if (waived || (rate && !eligibleCharge(rate, lines))) return { ...policy, fixedChargeMinor: 0 };
  if (!rate) return policy;
  if (!Number.isInteger(units) || !units || units < 1 || units > 99)
    throw new RangeError('Enter a service count from 1 to 99.');
  return { ...policy, fixedChargeMinor: rate.value * units };
}
export function orderTotals(
  lines: { linePriceMinor: number }[],
  policy: PricingPolicy,
): PriceBreakdown {
  if (policy.unitRate && policy.fixedChargeMinor === undefined)
    throw new RangeError('Resolve the service count before pricing.');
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

export interface PricingPolicy {
  unitRate?: UnitRate;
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

export function assertMoney(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError('Money must be a non-negative safe integer in minor units');
  }
}
