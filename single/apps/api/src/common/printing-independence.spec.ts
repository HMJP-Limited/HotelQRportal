import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFile, realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import {
  STAFF_ID_DESIGNS,
  StaffIdDesignSchema,
  QR_CARD_DESIGNS,
  QrCardDesignSchema,
} from '@hotelqr/contracts';
import type { ReportSnapshot } from '@hotelqr/contracts';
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
afterEach(() => {
  vi.doUnmock('node:fs');
  vi.doUnmock('node:fs/promises');
  vi.doUnmock('../admin/qr-artwork.js');
  vi.doUnmock('../auth/staff-id-artwork.js');
  vi.doUnmock('../reports/report-renderer.js');
  vi.resetModules();
});
async function unavailableAssets(directory: string) {
  vi.doMock('node:fs', async () => {
    const actual = await vi.importActual<typeof import('node:fs')>('node:fs');
    return {
      ...actual,
      readFileSync: (path: unknown, ...args: unknown[]) => {
        if (String(path).includes('/assets/' + directory + '/'))
          throw Error(directory + ' assets unavailable');
        return (actual.readFileSync as any)(path, ...args);
      },
    };
  });
  vi.doMock('node:fs/promises', async () => {
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    return {
      ...actual,
      readFile: (path: unknown, ...args: unknown[]) => {
        if (String(path).includes('/assets/' + directory + '/'))
          throw Error(directory + ' assets unavailable');
        return (actual.readFile as any)(path, ...args);
      },
    };
  });
}
describe('independent QR, staff ID and report printing', () => {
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
    for (const owner of ['staff-id', 'reports']) {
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
  });
});
