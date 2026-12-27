import { expect, it } from 'vitest';
import type { PromotionCampaign } from '@hotelqr/contracts';
import { campaignSelection } from './campaigns.js';

const baseCampaign: PromotionCampaign = {
  name: 'Weekend offer',
  enabled: true,
  code: null,
  kind: 'percent',
  value: 2000,
  outletIds: [],
  menuSections: [],
  menuItemIds: [],
  channels: [],
  startsAt: null,
  endsAt: null,
  daysOfWeek: [],
  dailyStart: null,
  dailyEnd: null,
  minimumMinor: null,
  maximumMinor: null,
  maxUses: null,
  budgetMinor: null,
};
const time = new Date('2027-01-01T18:00:00Z');
const outlet = 'e4458ae5-ca2d-47bc-af29-296b1e95a76a';
const food = 'a49b510c-3a40-48be-9cc0-acdf6dcaa942';
const context = {
  outletId: outlet,
  propertyId: 'hotel',
  timeZone: 'Africa/Lagos',
  at: time,
  channel: 'guest_qr' as const,
};
const line = { menuItemId: food, section: 'food', listMinor: 10001, saleMinor: 9501 };

function row(id: string, patch: Partial<PromotionCampaign> = {}) {
  const settings = { ...baseCampaign, ...patch };
  return {
    id,
    propertyId: 'hotel',
    code: settings.code,
    revision: 1,
    enabled: settings.enabled,
    uses: 0,
    spentMinor: 0n,
    createdAt: time,
    updatedAt: time,
    settings,
  };
}

it('uses the best code or automatic offer and compares against the existing item specials', () => {
  const automatic = row('auto');
  const code = row('code', { code: 'SAVE20', kind: 'fixed', value: 3500, maximumMinor: 2500 });
  const applied = campaignSelection([automatic, code], { ...context, code: 'SAVE20' }, [line]);
  expect(applied.winner?.campaign.id).toBe('code');
  expect(applied.prices).toEqual([7501]);
  expect(applied.code?.status).toBe('applied');
  const noStack = campaignSelection(
    [row('small', { code: 'SMALL', value: 499 })],
    { ...context, code: 'SMALL' },
    [line],
  );
  expect(noStack.winner).toBeUndefined();
  expect(noStack.code?.status).toBe('better_offer');
  expect(noStack.prices).toEqual([9501]);
});

it('matches all targeting rules and keeps a Friday overnight window on Friday', () => {
  const offer = row('auto', {
    outletIds: [outlet],
    channels: ['guest_qr'],
    menuSections: ['food'],
    menuItemIds: [food],
    daysOfWeek: [5],
    dailyStart: '19:00',
    dailyEnd: '01:00',
  });
  const drinks = { menuItemId: 'drink', section: 'drinks', listMinor: 8501, saleMinor: 8501 };
  const monday = new Date('2027-01-04T18:00:00Z');
  expect(campaignSelection([offer], context, [line, drinks]).prices).toEqual([8001, 8501]);
  expect(
    campaignSelection([offer], { ...context, at: new Date('2027-01-01T23:45:00Z') }, [line]).prices,
  ).toEqual([8001]);
  expect(campaignSelection([offer], { ...context, at: monday }, [line]).prices).toEqual([9501]);
  expect(campaignSelection([offer], { ...context, outletId: 'bar' }, [line]).prices).toEqual([
    9501,
  ]);
  expect(campaignSelection([offer], { ...context, channel: 'guest_app' }, [line]).prices).toEqual([
    9501,
  ]);
  expect(
    campaignSelection([offer], { ...context, at: new Date('2027-01-02T00:00:00Z') }, [line]).prices,
  ).toEqual([9501]);
});

it('respects schedule boundaries, minimum, redemption count, budget and rounding', () => {
  const single = row('single', {
    kind: 'fixed',
    value: 1001,
    daysOfWeek: [],
    minimumMinor: 10000,
    maxUses: 1,
    budgetMinor: 1001,
    startsAt: '2027-01-01T19:00',
    endsAt: '2027-01-02T19:00',
  });
  const lines = [line, { ...line, listMinor: 10002, saleMinor: 10002 }];
  expect(campaignSelection([single], context, lines).winner?.allocations).toEqual([500, 501]);
  expect(campaignSelection([{ ...single, uses: 1 }], context, lines).winner).toBeUndefined();
  expect(campaignSelection([{ ...single, spentMinor: 1n }], context, lines).winner).toBeUndefined();
  expect(
    campaignSelection([single], { ...context, at: new Date('2027-01-02T18:00:00Z') }, lines).winner,
  ).toBeUndefined();
  expect(
    campaignSelection([single], context, [{ ...line, listMinor: 9, saleMinor: 9 }]).winner,
  ).toBeUndefined();
});
