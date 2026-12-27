type PromotionCandidate = {
  id: string;
  nameI18n: unknown;
  priceMinor: number;
  startsAt: Date | null;
  endsAt: Date | null;
  daysOfWeek: number[];
  dailyStart: string | null;
  dailyEnd: string | null;
  priority: number;
  isActive: boolean;
  createdAt: Date;
};

export function resolvePromotion(
  promotions: PromotionCandidate[],
  timeZone: string,
  at = new Date(),
  maximumPriceMinor = Number.POSITIVE_INFINITY,
) {
  return (
    promotions
      .filter(
        (promotion) =>
          promotion.priceMinor <= maximumPriceMinor && isPromotionActive(promotion, timeZone, at),
      )
      .sort(
        (left, right) =>
          right.priority - left.priority ||
          left.priceMinor - right.priceMinor ||
          left.createdAt.getTime() - right.createdAt.getTime(),
      )[0] ?? null
  );
}

export function effectivePriceMinor(
  item: { priceMinor: number; promotions?: PromotionCandidate[] },
  timeZone: string,
  at = new Date(),
) {
  return (
    resolvePromotion(item.promotions ?? [], timeZone, at, item.priceMinor)?.priceMinor ??
    item.priceMinor
  );
}

export function localisedPromotionName(value: unknown, language: string) {
  const names = (value ?? {}) as Record<string, string>;
  return (
    names[language] ??
    names[language.split('-')[0] ?? ''] ??
    names.en ??
    names['en-NG'] ??
    Object.values(names)[0] ??
    'Special'
  );
}

export function isPromotionActive(
  promotion: Pick<
    PromotionCandidate,
    'isActive' | 'startsAt' | 'endsAt' | 'dailyStart' | 'dailyEnd' | 'daysOfWeek'
  >,
  timeZone: string,
  at: Date,
) {
  if (!promotion.isActive) return false;
  if (promotion.startsAt && at < promotion.startsAt) return false;
  if (promotion.endsAt && at >= promotion.endsAt) return false;
  if (!promotion.dailyStart || !promotion.dailyEnd) {
    return (
      promotion.daysOfWeek.length === 0 ||
      promotion.daysOfWeek.includes(localParts(at, timeZone).day)
    );
  }

  const local = localParts(at, timeZone);
  const start = clockMinutes(promotion.dailyStart);
  const end = clockMinutes(promotion.dailyEnd);
  const active =
    start === end
      ? true
      : start < end
        ? local.minute >= start && local.minute < end
        : local.minute >= start || local.minute < end;
  if (!active || promotion.daysOfWeek.length === 0) return active;
  const scheduleDay = start > end && local.minute < end ? (local.day + 6) % 7 : local.day;
  return promotion.daysOfWeek.includes(scheduleDay);
}

function localParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(value('weekday'));
  return { day, minute: Number(value('hour')) * 60 + Number(value('minute')) };
}

function clockMinutes(value: string) {
  const [hours, minutes] = value.split(':').map(Number);
  return hours! * 60 + minutes!;
}
