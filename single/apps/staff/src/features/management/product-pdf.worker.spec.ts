import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import { PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { expect, it, vi } from 'vitest';

it('embeds the complete print font so Firefox can draw product names, SKUs and naira prices', async () => {
  const font = await readFile(
    new URL('../../../../api/assets/reports/inter-400.ttf', import.meta.url),
  );
  const worker = { onmessage: vi.fn(), postMessage: vi.fn() };
  vi.stubGlobal('self', worker);
  vi.stubGlobal('fetch', async () => new Response(new Uint8Array(font)));
  try {
    await import('./product-pdf.worker.js');
    await worker.onmessage({
      data: {
        property: 'Ternopil Dew Hotel & Suite',
        scope: 'Red Menu',
        date: '4 Dec 2026',
        count: 1,
        detailed: false,
        sections: [
          {
            title: 'Product list',
            columns: ['Product / SKU', 'Price'],
            widths: [0.7, 0.3],
            rows: [['Goldberg Lager\nTDH-RED-093', '₦1,500.00']],
          },
        ],
      },
    });
    const pdf = await PDFDocument.load(await worker.postMessage.mock.calls[0][0].pdf.arrayBuffer());
    const descriptor = pdf.context
      .enumerateIndirectObjects()
      .map(([, object]) => object)
      .find(
        (object): object is PDFDict =>
          object instanceof PDFDict && object.has(PDFName.of('FontFile2')),
      );
    const stream = descriptor?.lookup(PDFName.of('FontFile2'));
    if (!(stream instanceof PDFRawStream)) throw new Error('Missing embedded TrueType font');
    expect(inflateSync(stream.getContents()).equals(font)).toBe(true);
  } finally {
    vi.unstubAllGlobals();
  }
});
