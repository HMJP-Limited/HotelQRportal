import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFile, realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import {
  STAFF_ID_DESIGNS,
  StaffIdDesignSchema,
  QR_CARD_DESIGNS,
  QrCardDesignSchema,
  RECEIPT_DESIGNS,
  ReceiptDesignSchema,
  ReceiptPrintValuesSchema,
} from '@hotelqr/contracts';
import type { PlaceOrderResponse, ReportSnapshot } from '@hotelqr/contracts';
const baseline = JSON.parse(
  await readFile(
    new URL('../auth/fixtures/staff-id-approved-layouts.json', import.meta.url),
    'utf8',
  ),
);
const card = { ...baseline.card, expiresAt: new Date(baseline.card.expiresAt) };
const report: ReportSnapshot = {
  schemaVersion: 'report-v1',
  title: 'Independent report',
  pack: 'operations',
  property: { id: 'fixture', name: 'Reference hotel', timeZone: 'UTC' },
  period: {
    from: '2026-11-01',
    to: '2026-11-01',
    start: '2026-11-01T00:00:00Z',
    endExclusive: '2026-11-02T00:00:00Z',
    timeZone: 'UTC',
  },
  generatedAt: '2026-11-02T07:00:00Z',
  revision: 1,
  quality: 'final',
  scope: { outletIds: [], outletNames: [] },
  warnings: [],
  definitions: [],
  summary: [],
  tables: [],
};
const qrCard = {
  label: 'Table 1',
  outletName: 'Restaurant',
  type: 'table' as const,
  placement: 'table_tent' as const,
  url: 'https://example.invalid/qr',
};
const receipt: PlaceOrderResponse = {
  order: {
    id: '11111111-1111-4111-8111-111111111111',
    number: 'SAMPLE-INDEPENDENCE-001',
    status: 'delivered',
    revision: 1,
    currency: 'NGN',
    scheduledFor: null,
    items: [{ id: 'item-1', name: 'Sample meal', quantity: 1, lineMinor: '100000' }],
    totalsMinor: {
      itemsSubtotal: '100000',
      ofWhichVat: '6977',
      serviceCharge: '0',
      total: '100000',
    },
  },
  firs: null,
  etaSeconds: 0,
  status: 'delivered',
};
afterEach(() => {
  vi.doUnmock('node:fs');
  vi.doUnmock('node:fs/promises');
  vi.doUnmock('../admin/qr-artwork.js');
  vi.doUnmock('../auth/staff-id-artwork.js');
  vi.doUnmock('../reports/report-renderer.js');
  vi.doUnmock('../order/receipt-pdf.js');
  vi.resetModules();
});
async function unavailableAssets(directory: string | string[]) {
  const directories = Array.isArray(directory) ? directory : [directory];
  const failingDirectory = (path: unknown) =>
    directories.find((value) => String(path).includes('/assets/' + value + '/'));
  vi.doMock('node:fs', async () => {
    const actual = await vi.importActual<typeof import('node:fs')>('node:fs');
    return {
      ...actual,
      readFileSync: (path: unknown, ...args: unknown[]) => {
        const failed = failingDirectory(path);
        if (failed) throw Error(failed + ' assets unavailable');
        return (actual.readFileSync as any)(path, ...args);
      },
    };
  });
  vi.doMock('node:fs/promises', async () => {
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    return {
      ...actual,
      readFile: (path: unknown, ...args: unknown[]) => {
        const failed = failingDirectory(path);
        if (failed) throw Error(failed + ' assets unavailable');
        return (actual.readFile as any)(path, ...args);
      },
    };
  });
}
describe('independent QR, staff ID, report and receipt printing', () => {
  it('owns separate design catalogues and schemas; QR catalogue edits cannot alter staff ID options', () => {
    expect(QR_CARD_DESIGNS).toHaveLength(25);
    expect(STAFF_ID_DESIGNS).toHaveLength(15);
    for (const design of QR_CARD_DESIGNS.slice(15)) {
      expect(QrCardDesignSchema.safeParse(design.id).success).toBe(true);
      expect(StaffIdDesignSchema.safeParse(design.id).success).toBe(false);
    }
    expect(STAFF_ID_DESIGNS).not.toBe(QR_CARD_DESIGNS);
    expect(StaffIdDesignSchema).not.toBe(QrCardDesignSchema);
    expect(STAFF_ID_DESIGNS[0]).not.toBe(QR_CARD_DESIGNS[0]);
    const qr = QR_CARD_DESIGNS[0] as unknown as { name: string },
      saved = qr.name,
      idName = STAFF_ID_DESIGNS[0].name;
    try {
      qr.name = 'QR-only future revision';
      expect(STAFF_ID_DESIGNS[0].name).toBe(idName);
    } finally {
      qr.name = saved;
    }
  });
  it('keeps receipt design validation and catalogue changes separate from QR and ID designs', () => {
    expect(RECEIPT_DESIGNS).toHaveLength(6);
    expect(RECEIPT_DESIGNS).not.toBe(QR_CARD_DESIGNS);
    expect(RECEIPT_DESIGNS).not.toBe(STAFF_ID_DESIGNS);
    expect(ReceiptDesignSchema).not.toBe(QrCardDesignSchema);
    expect(ReceiptDesignSchema).not.toBe(StaffIdDesignSchema);
    for (const design of RECEIPT_DESIGNS) {
      expect(
        ReceiptPrintValuesSchema.safeParse({ design: design.id, paper: '58mm', thermalMarginMm: 3 })
          .success,
      ).toBe(true);
      expect(QrCardDesignSchema.safeParse(design.id).success).toBe(false);
      expect(StaffIdDesignSchema.safeParse(design.id).success).toBe(false);
    }
    for (const design of [...QR_CARD_DESIGNS, ...STAFF_ID_DESIGNS])
      expect(ReceiptDesignSchema.safeParse(design.id).success).toBe(false);
    const receiptDesign = RECEIPT_DESIGNS[0] as unknown as { name: string };
    const saved = receiptDesign.name;
    const qrName = QR_CARD_DESIGNS[0].name,
      idName = STAFF_ID_DESIGNS[0].name;
    try {
      receiptDesign.name = 'Receipt-only future revision';
      expect(QR_CARD_DESIGNS[0].name).toBe(qrName);
      expect(STAFF_ID_DESIGNS[0].name).toBe(idName);
    } finally {
      receiptDesign.name = saved;
    }
  });
  it('renders receipts when QR, ID and report font assets are all unavailable', async () => {
    vi.resetModules();
    await unavailableAssets(['qr', 'staff-id', 'reports']);
    const { buildReceiptPdf } = await import('../order/receipt-pdf.js');
    for (const paper of ['58mm', 'a4'] as const) {
      const bytes = await buildReceiptPdf(receipt, 'Reference hotel', {
        paper,
        design: 'compact',
        synthetic: true,
      });
      expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(0);
    }
  });
  it('keeps QR, ID and report output working when receipt font assets are unavailable', async () => {
    vi.resetModules();
    await unavailableAssets('receipt');
    const { buildReceiptPdf } = await import('../order/receipt-pdf.js');
    await expect(buildReceiptPdf(receipt, 'Reference hotel')).rejects.toThrow(
      'receipt assets unavailable',
    );
    const qr = await import('../admin/qr-artwork.js'),
      id = await import('../auth/staff-id-artwork.js');
    const { ReportRenderer } = await import('../reports/report-renderer.js');
    expect(await qr.buildQrSvg(qrCard, { name: 'Reference hotel' }, 'imperial_crest')).toMatch(
      /^<svg/,
    );
    expect(await id.staffIdSvg(card, 'front')).toMatch(/^<svg/);
    expect(
      (await PDFDocument.load(await new ReportRenderer().pdf(report))).getPageCount(),
    ).toBeGreaterThan(0);
  });
  it('keeps ID and report output working when QR renderer and QR font files are unavailable', async () => {
    vi.resetModules();

    await unavailableAssets('qr');
    const unavailable = await import('../admin/qr-artwork.js');
    await expect(unavailable.buildQrSvg(qrCard, { name: 'Reference hotel' })).rejects.toThrow(
      'qr assets unavailable',
    );
    const id = await import('../auth/staff-id-artwork.js');
    const { ReportRenderer } = await import('../reports/report-renderer.js');
    expect(await id.staffIdSvg(card, 'front')).toMatch(/^<svg/);
    expect(
      (await PDFDocument.load(await new ReportRenderer().pdf(report))).getPageCount(),
    ).toBeGreaterThan(0);
  });
  it('keeps QR and report output working when ID renderer and ID font files are unavailable', async () => {
    vi.resetModules();

    await unavailableAssets('staff-id');
    const unavailable = await import('../auth/staff-id-artwork.js');
    await expect(unavailable.staffIdSvg(card, 'front')).rejects.toThrow(
      'staff-id assets unavailable',
    );
    const qr = await import('../admin/qr-artwork.js');
    const { ReportRenderer } = await import('../reports/report-renderer.js');
    expect(await qr.buildQrSvg(qrCard, { name: 'Reference hotel' }, 'imperial_crest')).toMatch(
      /^<svg/,
    );
    expect(
      (await PDFDocument.load(await new ReportRenderer().pdf(report))).getPageCount(),
    ).toBeGreaterThan(0);
  });
  it('keeps QR and ID output working when report renderer and report font files are unavailable', async () => {
    vi.resetModules();

    await unavailableAssets('reports');
    const unavailable = await import('../reports/report-renderer.js');
    await expect(new unavailable.ReportRenderer().pdf(report)).rejects.toThrow(
      'reports assets unavailable',
    );
    const qr = await import('../admin/qr-artwork.js'),
      id = await import('../auth/staff-id-artwork.js');
    expect(await qr.buildQrSvg(qrCard, { name: 'Reference hotel' }, 'imperial_crest')).toMatch(
      /^<svg/,
    );
    expect(await id.staffIdSvg(card, 'front')).toMatch(/^<svg/);
  });
  it.each(baseline.cases)(
    'preserves staff ID $design $orientation $side exactly after isolation',
    async (ref: any) => {
      const { staffIdSvg } = await import('../auth/staff-id-artwork.js');
      expect(
        createHash('sha256')
          .update(
            await staffIdSvg(
              { ...card, design: ref.design, orientation: ref.orientation },
              ref.side,
            ),
          )
          .digest('hex'),
      ).toBe(ref.sha256);
    },
  );
  it('prevents reintroducing cross-pipeline renderer, font or catalogue imports', async () => {
    const qrFont = await realpath(new URL('../../assets/qr/inter-400.ttf', import.meta.url));
    for (const owner of ['staff-id', 'reports', 'receipt']) {
      const independent = await realpath(
        new URL('../../assets/' + owner + '/inter-400.ttf', import.meta.url),
      );
      expect(independent).not.toBe(qrFont);
      expect(independent).toContain('/assets/' + owner + '/');
    }
    for (const path of [
      '../auth/staff-id-artwork.ts',
      '../auth/staff-id-text.ts',
      '../reports/report-renderer.ts',
    ]) {
      const source = await readFile(new URL(path, import.meta.url), 'utf8');
      expect(source).not.toMatch(/(?:from\s*['"][^'"]*(?:qr-artwork|qr-text|qr-pdf)|assets\/qr\/)/);
    }
    const staffSchema = await readFile(
      new URL('../../../../packages/contracts/src/schemas/staff-access.ts', import.meta.url),
      'utf8',
    );
    expect(staffSchema).not.toContain("from './qr-design.js'");
    const receiptSource = await readFile(
      new URL('../order/receipt-pdf.ts', import.meta.url),
      'utf8',
    );
    expect(receiptSource).not.toMatch(
      /(?:from\s*['"][^'"]*(?:qr-artwork|qr-text|qr-pdf|staff-id-artwork|staff-id-text|report-renderer)|assets\/(?:qr|staff-id|reports)\/)/,
    );
    const receiptSchema = await readFile(
      new URL('../../../../packages/contracts/src/schemas/receipt-printing.ts', import.meta.url),
      'utf8',
    );
    expect(receiptSchema).not.toMatch(/from\s*['"][^'"]*(?:qr-design|staff-access|reports)/);
  });
});
