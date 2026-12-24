import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma, PromoCampaign } from '@prisma/client';
import {
  PromotionCampaignSchema,
  type CampaignDiscount,
  type PromoChannel,
  type PromoCodeState,
  type PromotionCampaign,
} from '@hotelqr/contracts';
import { Temporal } from '@js-temporal/polyfill';
import { isPromotionActive } from '../menu/promotion.js';
import { divide } from '../manager/settlement.js';

export type CampaignLine = {
  menuItemId: string;
  section: string;
  listMinor: number;
  saleMinor: number;
};
export type CampaignContext = {
  propertyId: string;
  outletId: string;
  timeZone: string;
  channel: PromoChannel;
  code?: string | null;
  at: Date;
};
type Terms = Omit<PromoCampaign, 'settings'> & { settings: PromotionCampaign };
type Candidate = {
  campaign: Terms;
  detail: CampaignDiscount;
  allocations: number[];
};

export function localInstant(value: string | null, zone: string) {
  if (!value) return null;
  try {
    return new Date(
      Temporal.PlainDateTime.from(value).toZonedDateTime(zone, { disambiguation: 'reject' })
        .epochMilliseconds,
    );
  } catch {
    throw new BadRequestException('Enter an unambiguous date and time in the hotel time zone.');
  }
}

export function campaignSelection(
  rows: PromoCampaign[],
  context: CampaignContext,
  lines: CampaignLine[],
) {
  const listSubtotal = lines.reduce((sum, line) => sum + line.listMinor, 0);
  const legacy = lines.reduce((sum, line) => sum + line.listMinor - line.saleMinor, 0);
  let winner: Candidate | undefined;
  let codeEligible = false;
  for (const row of rows) {
    const settings = PromotionCampaignSchema.parse(row.settings);
    if (
      (row.code && row.code !== context.code) ||
      (settings.outletIds.length && !settings.outletIds.includes(context.outletId)) ||
      (settings.channels.length && !settings.channels.includes(context.channel)) ||
      !isPromotionActive(
        {
          isActive: row.enabled,
          startsAt: localInstant(settings.startsAt, context.timeZone),
          endsAt: localInstant(settings.endsAt, context.timeZone),
          daysOfWeek: settings.daysOfWeek,
          dailyStart: settings.dailyStart,
          dailyEnd: settings.dailyEnd,
        },
        context.timeZone,
        context.at,
      )
    )
      continue;

    const weights = lines.map((line) =>
      (!settings.menuSections.length ||
        settings.menuSections.some((name) => name === line.section)) &&
      (!settings.menuItemIds.length || settings.menuItemIds.includes(line.menuItemId))
        ? line.listMinor
        : 0,
    );
    const eligible = weights.reduce((total, amount) => total + amount, 0);
    if (!eligible || eligible < (settings.minimumMinor ?? 0)) continue;
    const requested =
      settings.kind === 'fixed'
        ? settings.value
        : Number((BigInt(eligible) * BigInt(settings.value) + 5000n) / 10000n);
    const amount = Math.min(
      requested,
      eligible,
      listSubtotal - 1,
      settings.maximumMinor ?? Infinity,
    );
    if (
      amount <= 0 ||
      (settings.maxUses !== null && row.uses >= settings.maxUses) ||
      (settings.budgetMinor !== null &&
        row.spentMinor + BigInt(amount) > BigInt(settings.budgetMinor))
    )
      continue;
    if (row.code) codeEligible = true;
    // Preserve basket prices already offered by the outlet when the saving is equal.
    if (amount <= legacy) continue;
    const previous = Number(winner?.detail.amountMinor ?? 0);
    if (winner && (amount < previous || (amount === previous && winner.campaign.code))) continue;
    winner = {
      campaign: { ...row, settings },
      detail: {
        id: row.id,
        name: settings.name,
        amountMinor: String(amount),
        listSubtotalMinor: String(listSubtotal),
      },
      allocations: divide(amount, weights),
    };
  }
  const code: PromoCodeState | undefined = context.code
    ? {
        code: context.code,
        status: winner?.campaign.code ? 'applied' : codeEligible ? 'better_offer' : 'unavailable',
      }
    : undefined;
  return {
    winner,
    code,
    prices: lines.map((line, index) =>
      winner ? line.listMinor - winner.allocations[index]! : line.saleMinor,
    ),
  };
}

export async function quotePromotion(
  db: Prisma.TransactionClient,
  context: CampaignContext,
  lines: CampaignLine[],
) {
  const rows = lines.length
    ? await db.promoCampaign.findMany({
        where: {
          propertyId: context.propertyId,
          enabled: true,
          OR: [{ code: null }, ...(context.code ? [{ code: context.code }] : [])],
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      })
    : [];
  return campaignSelection(rows, context, lines);
}

export async function bookPromotion(
  tx: Prisma.TransactionClient,
  winner: Candidate,
  order: { id: string; outletId: string; currency: string; subtotalMinor: number },
  channel: PromoChannel,
) {
  const { campaign, detail } = winner;
  const amount = Number(detail.amountMinor);
  const reserved = await tx.promoCampaign.updateMany({
    where: {
      id: campaign.id,
      revision: campaign.revision,
      enabled: true,
      ...(campaign.settings.maxUses !== null && { uses: { lt: campaign.settings.maxUses } }),
      ...(campaign.settings.budgetMinor !== null && {
        spentMinor: { lte: BigInt(campaign.settings.budgetMinor - amount) },
      }),
    },
    data: { uses: { increment: 1 }, spentMinor: { increment: BigInt(amount) } },
  });
  if (!reserved.count)
    throw new ConflictException({
      error: {
        code: 'TOTAL_CHANGED',
        message: 'The offer changed or its limit was reached. Review the order again.',
      },
    });
  await tx.promoRedemption.create({
    data: {
      orderId: order.id,
      campaignId: campaign.id,
      campaignRevision: campaign.revision,
      campaignName: detail.name,
      codeUsed: !!campaign.code,
      outletId: order.outletId,
      channel,
      listSubtotalMinor: Number(detail.listSubtotalMinor),
      discountMinor: amount,
      netSubtotalMinor: order.subtotalMinor,
      currency: order.currency,
    },
  });
}
