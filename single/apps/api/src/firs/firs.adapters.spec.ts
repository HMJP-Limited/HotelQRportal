import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { NibssNinvoiceAdapter, type FirsInvoicePayload } from './firs.adapters.js';
import { CORRELATION_HEADER, runWithCorrelation } from '../telemetry/correlation.js';

const baseUrl = 'https://api-ninvoicex-sandbox.nibss-plc.com.ng/e-invoice/v1';
const tokenUrl = 'https://api-ninvoicex-sandbox.nibss-plc.com.ng/oauth2/token';

describe('NIBSS NInvoiceX adapter', () => {
  it('fails closed when a required credential or supplier field is absent', () => {
    expect(() => new NibssNinvoiceAdapter(new ConfigService({ firs: {} }))).toThrow(
      'FIRS_BASE_URL is required',
    );
  });

  it('rejects non-TLS provider endpoints', () => {
    expect(
      () =>
        new NibssNinvoiceAdapter(
          config({ baseUrl: 'http://provider.invalid', tokenUrl: 'http://provider.invalid/token' }),
        ),
    ).toThrow('endpoints must use HTTPS');
  });

  it('executes the published OAuth, IRN, validation, and B2B transmit workflow', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: 'access-token' }))
      .mockResolvedValueOnce(
        jsonResponse({ data: { irn: 'IRN-123', qr_code: 'https://verify.invalid/IRN-123' } }),
      )
      .mockResolvedValueOnce(jsonResponse({ code: 200 }))
      .mockResolvedValueOnce(jsonResponse({ code: 201 }));
    const adapter = new NibssNinvoiceAdapter(config(), fetcher as unknown as typeof fetch);

    await runWithCorrelation('firs-flow', () =>
      expect(adapter.transmit(invoice())).resolves.toEqual({
        firsReference: 'IRN-123',
        firsQr: 'https://verify.invalid/IRN-123',
        providerResponse: { provider: 'nibss_ninvoicex', code: 201, irn: 'IRN-123' },
      }),
    );

    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(fetcher.mock.calls[0]![0]).toBe(tokenUrl);
    const tokenRequest = fetcher.mock.calls[0]![1] as RequestInit;
    expect(tokenRequest.method).toBe('POST');
    expect(String(tokenRequest.body)).toContain('grant_type=client_credentials');
    expect(String(tokenRequest.body)).toContain('client_secret=client-secret');

    expect(fetcher.mock.calls[1]![0]).toBe(`${baseUrl}/invoices/irn`);
    expect(JSON.parse(String((fetcher.mock.calls[1]![1] as RequestInit).body))).toEqual({
      invoice_reference: 'HQR20260001',
      invoice_issue_date: '2026-08-31',
    });
    expect(fetcher.mock.calls[2]![0]).toBe(`${baseUrl}/invoices/IRN-123/validate`);
    expect(fetcher.mock.calls[3]![0]).toBe(`${baseUrl}/invoices/IRN-123/transmit`);

    const providerRequest = fetcher.mock.calls[3]![1] as RequestInit;
    const providerHeaders = new Headers(providerRequest.headers);
    expect(providerHeaders.get('authorization')).toBe('Bearer access-token');
    expect(providerHeaders.get('businessId')).toBe('business-id');
    expect(providerHeaders.get(CORRELATION_HEADER)).toBe('firs-flow');
    const document = JSON.parse(String(providerRequest.body));
    expect(document).toMatchObject({
      business_id: 'business-id',
      irn: 'IRN-123',
      invoice_kind: 'B2B',
      payment_status: 'PENDING',
      document_currency_code: 'NGN',
      accounting_supplier_party: { tin: '12345678-0001', party_name: 'Integration Hotel' },
      accounting_customer_party: { tin: '99887766-0001', party_name: 'Buyer Limited' },
      tax_total: [{ tax_amount: 750, tax_subtotal: [{ taxable_amount: 10000 }] }],
      legal_monetary_total: { payable_amount: 10750 },
      invoice_line: [{ invoiced_quantity: 2, price: { price_amount: 5000 } }],
    });
  });

  it.each([true, false])(
    'submits B2C with settlement flag %s without calling the B2B transmit route',
    async (paid) => {
      const fetcher = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ access_token: 'access-token' }))
        .mockResolvedValueOnce(
          jsonResponse({ data: { irn: 'IRN-B2C', qr_code: 'https://verify.invalid/IRN-B2C' } }),
        )
        .mockResolvedValueOnce(jsonResponse({ code: 200 }))
        .mockResolvedValueOnce(jsonResponse({ code: 200 }));
      const adapter = new NibssNinvoiceAdapter(config(), fetcher as unknown as typeof fetch);

      await adapter.transmit({ ...invoice(), invoiceType: 'b2c', paid, buyerTin: undefined });

      expect(fetcher.mock.calls[3]![0]).toBe(`${baseUrl}/invoices/IRN-B2C`);
      const document = JSON.parse(String((fetcher.mock.calls[3]![1] as RequestInit).body));
      expect(document).toMatchObject({
        invoice_kind: 'B2C',
        payment_status: paid ? 'PAID' : 'PENDING',
        accounting_customer_party: { party_name: 'Walk-in Guest' },
      });
    },
  );

  it('re-authenticates and maps a transmitted provider status to reported', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: 'access-token' }))
      .mockResolvedValueOnce(jsonResponse({ data: { transmitted: true } }));
    const adapter = new NibssNinvoiceAdapter(config(), fetcher as unknown as typeof fetch);

    await expect(adapter.checkStatus('IRN/123')).resolves.toBe('reported');
    expect(fetcher.mock.calls[1]![0]).toBe(`${baseUrl}/invoices/IRN%2F123`);
    expect((fetcher.mock.calls[1]![1] as RequestInit).method).toBe('GET');
  });
});

function config(overrides: { baseUrl?: string; tokenUrl?: string } = {}) {
  return new ConfigService({
    firs: {
      baseUrl: overrides.baseUrl ?? baseUrl,
      tokenUrl: overrides.tokenUrl ?? tokenUrl,
      clientId: 'client-id',
      clientSecret: 'client-secret',
      businessId: 'business-id',
      supplierEmail: 'billing@integration.invalid',
      supplierPhone: '+2348012345678',
      supplierStreet: '1 Marina Road',
      supplierCity: 'Lagos',
      supplierPostalZone: '100001',
      supplierLga: 'Lagos Island',
      supplierState: 'Lagos',
    },
  });
}

function invoice(): FirsInvoicePayload {
  return {
    merchantTin: '12345678-0001',
    merchantName: 'Integration Hotel',
    invoiceNumber: 'HQR-2026-0001',
    invoiceType: 'b2b',
    buyerTin: '99887766-0001',
    buyerName: 'Buyer Limited',
    lineItems: [
      {
        description: 'Dinner',
        quantity: 2,
        unitPriceExclMinor: 500_000,
        lineTaxExclusiveMinor: 1_000_000,
        vatRate: 0.075,
        vatMinor: 75_000,
        lineTotalMinor: 1_075_000,
      },
    ],
    totalMinor: 1_075_000,
    vatMinor: 75_000,
    currency: 'NGN',
    issuedAt: '2026-08-31T20:15:00.000Z',
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
