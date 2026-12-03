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
    : context.locale === 'ar'
      ? 'مؤخراً'
      : context.locale === 'pcm'
        ? 'no long ago'
        : 'recently';
  if (context.locale === 'pcm')
    return `Na estimate for ${context.displayCurrency}. You go pay for ${context.baseCurrency}. Last rate update: ${updated}.`;
  if (context.locale === 'ar')
    return `قيمة تقديرية بعملة ${context.displayCurrency}. سيتم الدفع بعملة ${context.baseCurrency}. آخر تحديث للسعر: ${updated}.`;
  return `Estimated in ${context.displayCurrency}; you will be charged in ${context.baseCurrency}. Rate updated ${updated}.`;
}

// Payment instructions always use the currency the hotel actually collects.
export function chargeMoney(minor: string, context: GuestPropertyContext) {
  return displayMoney(minor, {
    ...context,
    displayCurrency: context.baseCurrency,
    displayRate: '1',
  });
}
