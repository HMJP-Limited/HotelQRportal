import { Temporal } from '@js-temporal/polyfill';
import { expect, it, vi } from 'vitest';
import { closedPeriod } from '../reports/director-digest.js';
import { StaffAiService } from '../support/staff-ai.service.js';
import { targetForRange } from './director-metrics.js';

it('uses hotel time for closed reports and proportions targets across leap months', () => {
  const scheduled = (instant: string, frequency: 'daily' | 'weekly' | 'monthly') =>
    closedPeriod(new Date(instant), 'Africa/Lagos', frequency, 8);
  expect(scheduled('2027-02-01T06:59Z', 'daily')).toBeUndefined();
  expect(scheduled('2027-02-01T07:00Z', 'weekly')?.begin.toString()).toBe('2027-01-25');
  expect(scheduled('2027-02-01T07:00Z', 'monthly')?.end.toISOString()).toBe(
    '2027-01-31T23:00:00.000Z',
  );
  expect(scheduled('2027-02-02T07:00Z', 'weekly')).toBeUndefined();
  const date = Temporal.PlainDate.from;
  expect(targetForRange(date('2024-02-01'), date('2024-03-01'), 3100)).toBe(3200);
});

it('retries a failed analysis through the configured fallback and ignores unsafe answers', async () => {
  const audit = vi.fn().mockResolvedValue(1);
  const ai = new StaffAiService(
    { $executeRaw: audit } as never,
    { decrypt: () => 'test' } as never,
  );
  const providers = ['openai', 'opencode-go'].map((kind) => ({
    id: kind,
    name: kind,
    kind,
    key: 'test',
    enabled: true,
  }));
  const routes = { payments: providers.map(({ id }) => ({ providerId: id, model: 'test' })) };
  Object.assign(ai, {
    read: async () => ({ config: { enabled: true, providers, routes, dailyLimit: 10 } }),
    reserve: async () => true,
  });
  const response = (content: string) =>
    new Response(JSON.stringify({ choices: [{ message: { content } }] }));
  const send = vi
    .fn()
    .mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockResolvedValueOnce(response('Check outstanding balances.'))
    .mockResolvedValueOnce(new Response('', { status: 429 }))
    .mockResolvedValueOnce(response('See https://example.invalid'));
  vi.stubGlobal('fetch', send);
  try {
    expect(await ai.directorBrief('property-secret', { outstandingShare: 7 })).toBe(
      'Check outstanding balances.',
    );
    expect(await ai.directorBrief('property-secret', { outstandingShare: 7 })).toBeUndefined();
    expect(audit).toHaveBeenCalledTimes(4);
    for (const [, request] of send.mock.calls)
      expect(request.body).not.toContain('property-secret');
  } finally {
    vi.unstubAllGlobals();
  }
});
