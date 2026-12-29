import { afterEach, it, expect, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { transact, credentials } from './pay-gateways.js';
afterEach(() => {
  vi.unstubAllEnvs();
});
const number = '0123456789',
  bank = '044',
  holder = 'Sample User',
  reference = 'pay-012345678912345678';
for (const gateway of ['Paystack', 'Monnify', 'Flutterwave', 'CoralPay'])
  it(gateway + ' verifies the destination, initiates once and checks independently', async () => {
    const i = { number, bank, holder, reference, minor: 12345, gateway };
    const config = {
      source: '1234567890',
      secret: 'mock-only-test-password',
      apiKey: 'example',
      live: true,
      limitMinor: 50000,
      endpoint: 'https://mock.coralpay.com/FastChannel/api',
    };
    vi.stubEnv('LADYLYNX_PAYOUTS', JSON.stringify({ p: { [gateway]: config } }));
    expect(() => credentials('other', gateway)).toThrow();
    let posts = 0,
      amount = 123.45;
    const h = {
      responseCode: '00',
      merchantId: config.source,
      traceId: reference,
      transactionAmount: 123.45,
    };
    const request: typeof fetch = async (url, init) => {
      const path = new URL(String(url)).pathname,
        body = JSON.parse(String(init?.body || '{}'));
      expect(init?.redirect).toBe('error');
      if (path.endsWith('Authentication'))
        return Response.json({
          responseHeader: h,
          key: 'key',
          token: 'token',
          expiryDate: '2099-01-01',
        });
      if (gateway === 'CoralPay') {
        expect(body.signature).toBe(
          createHash('sha512')
            .update(config.source + body.traceId + (body.timestamp ?? body.timeStamp) + 'key')
            .digest('hex'),
        );
        if (path.endsWith('NameEnquiry'))
          return Response.json({
            responseHeader: h,
            traceId: body.traceId,
            accountName: holder,
            accountNumber: number,
            bankCode: bank,
          });
        if (path.endsWith('SinglePost')) posts++;
        return Response.json({
          responseHeader: h,
          transactionList: [
            {
              creditAccount: number,
              creditBankCode: bank,
              creditAccountName: holder,
              amount,
              responseCode: '00',
            },
          ],
        });
      }
      if (init?.method === 'POST' && body.reference) posts++;
      const data =
        path.endsWith('/transfers') && init?.method === 'GET'
          ? [{ id: 1, reference }]
          : {
              reference,
              account_number: number,
              bank_code: bank,
              account_name: holder,
              active: true,
              recipient_code: 'RCP_mock',
              details: { account_number: number, bank_code: bank },
              accessToken: 'token',
              accountNumber: number,
              accountName: holder,
              destinationAccountNumber: number,
              destinationBankCode: bank,
              currency: 'NGN',
              recipient: { details: { account_number: number, bank_code: bank } },
              status: gateway === 'Flutterwave' ? 'successful' : 'success',
              amount: gateway === 'Paystack' ? amount * 100 : amount,
            };
      return Response.json({
        requestSuccessful: true,
        status: gateway === 'Paystack' ? true : 'success',
        data,
        responseBody: data,
      });
    };
    expect(await transact('p', { ...i, holder: 'Wrong' }, true, request)).toBe('rejected');
    expect(await transact('p', i, true, request)).toBe('checking');
    expect(await transact('p', i, false, request)).toBe('cleared');
    amount = 123;
    expect(await transact('p', i, false, request)).toBe('attention');
    expect(posts).toBe(1);
  });
