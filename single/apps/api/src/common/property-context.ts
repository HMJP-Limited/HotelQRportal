import { storedBrand } from './hotel-identity.js';
import {
  PaymentMethodSchema,
  defaultCheckoutMethods,
  BrandingConfigSchema,
  CurrencyCodeSchema,
  CurrencyDisplayConfigSchema,
  resolveGuestPresentation,
} from '@hotelqr/contracts';
import type { CurrencyCode, GuestPropertyContext } from '@hotelqr/contracts';

interface PropertyPresentation {
  id: string;
  name: string;
  locale: string;
  baseCurrency: string;
  branding: unknown;
  currencyDisplay: unknown;
  reservationUrl: string | null;
  checkoutMethods?: string[];
  allergensEnabled?: boolean;
}

const regionCurrency: Record<string, CurrencyCode> = {
  US: 'USD',
  GB: 'GBP',
  GH: 'GHS',
  KE: 'KES',
  ZA: 'ZAR',
  AT: 'EUR',
  BE: 'EUR',
  DE: 'EUR',
  ES: 'EUR',
  FI: 'EUR',
  FR: 'EUR',
  IE: 'EUR',
  IT: 'EUR',
  NL: 'EUR',
  PT: 'EUR',
};

export function resolvePropertyContext(
  property: PropertyPresentation,
  preferredCurrency?: string | null,
  acceptLanguage?: string,
  outletId?: string,
): GuestPropertyContext {
  const parsedBase = CurrencyCodeSchema.safeParse(property.baseCurrency);
  const baseCurrency = parsedBase.success ? parsedBase.data : 'NGN';
  const parsedBranding = BrandingConfigSchema.safeParse(property.branding ?? {});
  const branding = parsedBranding.success ? parsedBranding.data : BrandingConfigSchema.parse({});
  const parsedDisplay = CurrencyDisplayConfigSchema.safeParse(property.currencyDisplay);
  const rates: Partial<Record<CurrencyCode, string>> = parsedDisplay.success
    ? parsedDisplay.data.rates
    : {};
  const displayCurrencies = [
    baseCurrency,
    ...CurrencyCodeSchema.options.filter(
      (currency) => currency !== baseCurrency && Object.hasOwn(rates, currency),
    ),
  ];
  const inferred = inferCurrency(acceptLanguage);
  const displayCurrency = displayCurrencies.includes(preferredCurrency as CurrencyCode)
    ? (preferredCurrency as CurrencyCode)
    : inferred && displayCurrencies.includes(inferred)
      ? inferred
      : baseCurrency;
  return {
    propertyId: property.id,
    propertyName: property.name,
    checkoutMethods: PaymentMethodSchema.options.filter((m) =>
      (property.checkoutMethods ?? defaultCheckoutMethods).includes(m),
    ),
    allergensEnabled: property.allergensEnabled !== false,
    locale: property.locale,
    baseCurrency,
    displayCurrency,
    displayRate: displayCurrency === baseCurrency ? '1' : (rates[displayCurrency] ?? '1'),
    displayRateUpdatedAt: parsedDisplay.success ? parsedDisplay.data.updatedAt : null,
    displayCurrencies,
    reservationHandoffAvailable: isHttpsUrl(property.reservationUrl),
    // Guest sessions receive only their resolved presentation, never other outlets' overrides.
    branding: { ...branding, brandKit: storedBrand(property).identity, guestExperience: undefined },
    presentation: resolveGuestPresentation(branding.guestExperience, outletId),
  };
}

function isHttpsUrl(value: string | null) {
  if (!value) return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function inferCurrency(acceptLanguage?: string) {
  const primary = acceptLanguage?.split(',')[0]?.split(';')[0]?.trim();
  if (!primary) return null;
  const parts = primary.split('-');
  const region = parts.find((part) => /^[A-Za-z]{2}$/.test(part) && part !== parts[0]);
  return region ? (regionCurrency[region.toUpperCase()] ?? null) : null;
}
