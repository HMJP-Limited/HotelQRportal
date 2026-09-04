import type { GuestPropertyContext } from '@hotelqr/contracts';

function localeFor(language: string) {
  return language === 'pcm' ? 'en-NG' : language;
}

function fractionDigits(currency: string, locale: string) {
  return (
    new Intl.NumberFormat(locale, { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2
  );
}

export function displayMoney(
  baseMinor: string | number,
  context: GuestPropertyContext,
  language = context.locale,
) {
  const locale = localeFor(language);
  const divisor = 10 ** fractionDigits(context.baseCurrency, locale);
  const displayMajor = (Number(baseMinor) / divisor) * Number(context.displayRate);
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: context.displayCurrency,
  }).format(displayMajor);
}

export function rateDisclosure(context: GuestPropertyContext) {
  if (context.displayCurrency === context.baseCurrency) return null;
  const updated = context.displayRateUpdatedAt
    ? new Intl.DateTimeFormat(context.locale, { dateStyle: 'medium' }).format(
        new Date(context.displayRateUpdatedAt),
      )
    : 'recently';
  return `Estimated in ${context.displayCurrency}; you will be charged in ${context.baseCurrency}. Rate updated ${updated}.`;
}
