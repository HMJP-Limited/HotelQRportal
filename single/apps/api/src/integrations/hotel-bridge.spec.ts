import { randomUUID } from 'node:crypto';
import { afterEach, it, expect, vi } from 'vitest';
import { terminalBridge, terminalSettlement } from './hotel-bridge.js';
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
for (const provider of ['paystack', 'interswitch', 'moniepoint', 'custom']) {
  it(
    'keeps ' + provider + ' lookups on the assigned terminal and rejects ambiguous configuration',
    async () => {
      const propertyId = randomUUID(),
        outletId = randomUUID(),
        target = 'till';
      const config = {
        propertyId,
        outletId,
        target,
        url: 'https://test.invalid/status',
        provider,
        terminalId: 'TEST-002',
        token: 'x'.repeat(32),
      };
      vi.stubEnv('HOTELQR_TERMINAL_BRIDGES', JSON.stringify([config, config]));
      expect(terminalBridge(propertyId, outletId, target)).toBeUndefined();
      vi.stubEnv('HOTELQR_TERMINAL_BRIDGES', JSON.stringify([config]));
      expect(terminalBridge(propertyId, randomUUID(), target)).toBeUndefined();
      expect(terminalBridge(randomUUID(), outletId, target)).toBeUndefined();
      const sale = {
        reference: 'terminal:test:1:1000',
        orderId: 'test',
        amountMinor: 1000,
        currency: 'NGN',
      };
      const fetch = vi.fn(async (_url: string, opt: RequestInit) =>
        Response.json({
          ...JSON.parse(String(opt.body)),
          transactionId: 'DEMO-1234',
          status: 'captured',
        }),
      );
      vi.stubGlobal('fetch', fetch);
      expect(await terminalSettlement(terminalBridge(propertyId, outletId, target)!, sale)).toBe(
        'DEMO-1234',
      );
      for (const status of ['declined', 'expired']) {
        fetch.mockImplementationOnce(async (_url: string, opt: RequestInit) =>
          Response.json({ ...JSON.parse(String(opt.body)), status, final: true }),
        );
        expect(
          await terminalSettlement(terminalBridge(propertyId, outletId, target)!, sale),
        ).toEqual({ final: status });
        fetch.mockImplementationOnce(async (_url: string, opt: RequestInit) =>
          Response.json({ ...JSON.parse(String(opt.body)), status, final: false }),
        );
        await expect(
          terminalSettlement(terminalBridge(propertyId, outletId, target)!, sale),
        ).rejects.toThrow();
      }
      const req = fetch.mock.calls[0]![1];
      expect(req.redirect).toBe('error');
      expect(JSON.parse(String(req.body))).toEqual({
        ...sale,
        provider,
        propertyId,
        outletId,
        target,
        terminalId: config.terminalId,
        operation: 'lookup',
      });
    },
  );
}
