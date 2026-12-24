import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { correlationHeaders } from '../telemetry/correlation.js';

export interface FirsInvoicePayload {
  paid?: boolean;
  merchantTin: string;
  merchantName: string;
  registration?: string;
  contact?: import('@hotelqr/contracts').BrandIdentity;
  invoiceNumber: string;
  invoiceType: 'b2c' | 'b2b' | 'b2g';
  buyerTin?: string;
  buyerName?: string;
  lineItems: {
    description: string;
    quantity: number;
    unitPriceExclMinor: number;
    lineTaxExclusiveMinor: number;
    vatRate: number;
    vatMinor: number;
    lineTotalMinor: number;
  }[];
  totalMinor: number;
  vatMinor: number;
  currency: string;
  issuedAt: string;
}

export interface FirsTransmitResult {
  firsReference: string;
  firsQr: string;
  providerResponse: Record<string, unknown>;
}

export interface FirsProviderAdapter {
  transmit(invoice: FirsInvoicePayload): Promise<FirsTransmitResult>;
  checkStatus(reference: string): Promise<string>;
}

export class FirsSandboxAdapter implements FirsProviderAdapter {
  async transmit(invoice: FirsInvoicePayload): Promise<FirsTransmitResult> {
    const suffix = createHash('sha256').update(invoice.invoiceNumber).digest('hex').slice(0, 16);
    return {
      firsReference: `FIRS-SB-${suffix}`,
      firsQr: `https://einvoice.nrs.gov.ng/verify/sandbox/${suffix}`,
      providerResponse: { sandbox: true, invoiceNumber: invoice.invoiceNumber },
    };
  }

  async checkStatus() {
    return 'reported';
  }
}

/** NIBSS NInvoiceX access-point adapter using its published OAuth/UBL workflow. */
export class NibssNinvoiceAdapter implements FirsProviderAdapter {
  private readonly baseUrl: string;
  private readonly tokenUrl: string;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly businessId: string;
  private readonly supplier: {
    email: string;
    phone: string;
    street: string;
    city: string;
    postalZone: string;
    lga: string;
    state: string;
  };

  constructor(
    config: ConfigService,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    this.baseUrl = config.get<string>('firs.baseUrl') ?? '';
    this.tokenUrl = config.get<string>('firs.tokenUrl') ?? '';
    this.clientId = config.get<string>('firs.clientId') ?? '';
    this.clientSecret = config.get<string>('firs.clientSecret') ?? '';
    this.businessId = config.get<string>('firs.businessId') ?? '';
    this.supplier = {
      email: config.get<string>('firs.supplierEmail') ?? '',
      phone: config.get<string>('firs.supplierPhone') ?? '',
      street: config.get<string>('firs.supplierStreet') ?? '',
      city: config.get<string>('firs.supplierCity') ?? '',
      postalZone: config.get<string>('firs.supplierPostalZone') ?? '',
      lga: config.get<string>('firs.supplierLga') ?? '',
      state: config.get<string>('firs.supplierState') ?? '',
    };
    for (const [name, value] of Object.entries({
      FIRS_BASE_URL: this.baseUrl,
      FIRS_TOKEN_URL: this.tokenUrl,
      FIRS_CLIENT_ID: this.clientId,
      FIRS_CLIENT_SECRET: this.clientSecret,
      FIRS_BUSINESS_ID: this.businessId,
      FIRS_SUPPLIER_EMAIL: this.supplier.email,
      FIRS_SUPPLIER_PHONE: this.supplier.phone,
      FIRS_SUPPLIER_STREET: this.supplier.street,
      FIRS_SUPPLIER_CITY: this.supplier.city,
      FIRS_SUPPLIER_POSTAL_ZONE: this.supplier.postalZone,
      FIRS_SUPPLIER_LGA: this.supplier.lga,
      FIRS_SUPPLIER_STATE: this.supplier.state,
    })) {
      if (!value) throw new Error(`${name} is required for NIBSS NInvoiceX`);
    }
    if (!this.baseUrl.startsWith('https://') || !this.tokenUrl.startsWith('https://')) {
      throw new Error('NIBSS NInvoiceX endpoints must use HTTPS');
    }
  }

  async transmit(invoice: FirsInvoicePayload): Promise<FirsTransmitResult> {
    if (
      invoice.lineItems.some((l) => l.vatRate !== 0.075) ||
      invoice.lineItems.reduce((t, l) => t + l.vatMinor, 0) !== invoice.vatMinor ||
      Math.abs(Math.round((invoice.totalMinor * 75) / 1075) - invoice.vatMinor) > 1
    )
      throw new Error('Invoice requires tax classification review before transmission');
    const token = await this.accessToken();
    const reference = invoice.invoiceNumber.replace(/[^A-Za-z0-9]/g, '');
    const issueDate = invoice.issuedAt.slice(0, 10);
    const irnResult = await this.request('/invoices/irn', token, {
      invoice_reference: reference,
      invoice_issue_date: issueDate,
    });
    const irnData = object(irnResult.data);
    const irn = requiredString(irnData.irn, 'NIBSS IRN');
    const qrCode = requiredString(irnData.qr_code, 'NIBSS QR code');
    const document = this.invoiceDocument(invoice, irn);
    const checked = await this.request(
      `/invoices/${encodeURIComponent(irn)}/validate`,
      token,
      document,
    );
    if (![200, 201].includes(Number(checked.code)) || checked.success === false)
      throw new Error('NIBSS validation not confirmed');
    const submitted = await this.request(
      `/invoices/${encodeURIComponent(irn)}${invoice.invoiceType === 'b2c' ? '' : '/transmit'}`,
      token,
      document,
    );
    if (![200, 201].includes(Number(submitted.code)) || submitted.success === false)
      throw new Error('NIBSS submission not confirmed');
    return {
      firsReference: irn,
      firsQr: qrCode,
      providerResponse: {
        provider: 'nibss_ninvoicex',
        code: submitted.code ?? 200,
        irn,
      },
    };
  }

  async checkStatus(reference: string) {
    const result = await this.request(
      `/invoices/${encodeURIComponent(reference)}`,
      await this.accessToken(),
    );
    const data = object(result.data);
    return data.transmitted === true ? 'reported' : 'transmitted';
  }

  private async accessToken() {
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: this.clientId,
      client_secret: this.clientSecret,
    });
    const response = await this.fetcher(this.tokenUrl, {
      method: 'POST',
      headers: correlationHeaders({ 'Content-Type': 'application/x-www-form-urlencoded' }),
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
    const payload = object(await response.json().catch(() => null));
    if (!response.ok) throw new Error(`NIBSS token request failed (${response.status})`);
    return requiredString(payload.access_token, 'NIBSS access token');
  }

  private async request(path: string, token: string, body?: Record<string, unknown>) {
    const response = await this.fetcher(`${this.baseUrl.replace(/\/$/, '')}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: correlationHeaders({
        Authorization: `Bearer ${token}`,
        businessId: this.businessId,
        'Content-Type': 'application/json',
      }),
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    const payload = object(await response.json().catch(() => null));
    if (!response.ok) throw new Error(`NIBSS invoice request failed (${response.status})`);
    return payload;
  }

  private invoiceDocument(invoice: FirsInvoicePayload, irn: string) {
    const supplierAddress = {
      street_name: invoice.contact?.address || this.supplier.street,
      city_name: this.supplier.city,
      postal_zone: this.supplier.postalZone,
      lga: this.supplier.lga,
      state: this.supplier.state,
      country: 'NG',
    };
    const taxExclusiveMinor = invoice.lineItems.reduce(
      (sum, line) => sum + line.lineTaxExclusiveMinor,
      0,
    );
    return {
      business_id: this.businessId,
      irn,
      issue_date: invoice.issuedAt.slice(0, 10),
      issue_time: invoice.issuedAt.slice(11, 19),
      invoice_type_code: '380',
      invoice_kind: invoice.invoiceType.toUpperCase(),
      payment_status: invoice.paid === true ? 'PAID' : 'PENDING',
      document_currency_code: invoice.currency,
      tax_currency_code: invoice.currency,
      accounting_supplier_party: {
        tin: invoice.merchantTin,
        party_name: invoice.merchantName,
        email: invoice.contact?.email || this.supplier.email,
        telephone: invoice.contact?.phone || this.supplier.phone,
        postal_address: supplierAddress,
      },
      accounting_customer_party:
        invoice.invoiceType === 'b2c'
          ? { party_name: 'Walk-in Guest', postal_address: supplierAddress }
          : {
              tin: invoice.buyerTin,
              party_name: invoice.buyerName,
              postal_address: supplierAddress,
            },
      tax_total: [
        {
          tax_amount: major(invoice.vatMinor),
          tax_subtotal: [
            {
              taxable_amount: major(taxExclusiveMinor),
              tax_amount: major(invoice.vatMinor),
              tax_category: { id: 'STANDARD_VAT', percent: 7.5 },
            },
          ],
        },
      ],
      legal_monetary_total: {
        line_extension_amount: major(taxExclusiveMinor),
        tax_exclusive_amount: major(taxExclusiveMinor),
        tax_inclusive_amount: major(invoice.totalMinor),
        payable_amount: major(invoice.totalMinor),
      },
      invoice_line: invoice.lineItems.map((line, index) => ({
        service_category: 'Food and beverage services',
        invoiced_quantity: line.quantity,
        line_extension_amount: major(line.lineTaxExclusiveMinor),
        item: {
          name: line.description,
          description: line.description,
          sellers_item_identification: `HQR${index + 1}`,
        },
        price: {
          price_amount: major(line.unitPriceExclMinor),
          base_quantity: 1,
          price_unit: 'EA',
        },
      })),
    };
  }
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function requiredString(value: unknown, name: string) {
  if (typeof value !== 'string' || !value) throw new Error(`${name} is missing`);
  return value;
}

function major(minor: number) {
  return Number((minor / 100).toFixed(2));
}
