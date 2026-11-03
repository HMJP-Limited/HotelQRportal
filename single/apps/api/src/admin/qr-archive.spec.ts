import { describe, expect, it, vi } from 'vitest';
import { unzipSync } from 'fflate';
import { streamQrArchive } from './qr-archive.js';

async function collect(stream: AsyncIterable<Uint8Array>) {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

describe('streamed QR archives', () => {
  it('sends the ZIP header before rendering and does not render ahead of the reader', async () => {
    let finish!: (bytes: Uint8Array) => void;
    let began!: () => void;
    const rendering = new Promise<void>((resolve) => {
      began = resolve;
    });
    const renderer = vi.fn(
      () =>
        new Promise<Uint8Array>((resolve) => {
          began();
          finish = resolve;
        }),
    );
    const stream = streamQrArchive([{ label: 'Room 001' }], 'png', renderer);
    const first = await stream.next();
    expect(first.value!.subarray(0, 4).toString()).toBe('PK\u0003\u0004');
    expect(renderer).not.toHaveBeenCalled();
    const image = stream.next();
    await rendering;
    expect(renderer).toHaveBeenCalledOnce();
    finish(Buffer.from('image-pixels'));
    const second = await image;
    const remaining = await collect(stream);
    const files = unzipSync(Buffer.concat([first.value!, second.value!, remaining]));
    expect(Buffer.from(files['001-room-001.png']!).toString()).toBe('image-pixels');
  });
  it('preserves order, filenames and image bytes in a complete archive', async () => {
    const cards = [{ label: 'Table 2' }, { label: 'Table 1' }];
    const data = await collect(
      streamQrArchive(cards, 'jpeg', async (card) => Buffer.from(card.label)),
    );
    const files = unzipSync(data);
    expect(Object.keys(files)).toEqual(['001-table-2.jpeg', '002-table-1.jpeg']);
    expect(Buffer.from(files['001-table-2.jpeg']!).toString()).toBe('Table 2');
    expect(Buffer.from(files['002-table-1.jpeg']!).toString()).toBe('Table 1');
  });
  it('stops rendering if the reader cancels after the header', async () => {
    const renderer = vi.fn(async () => Buffer.from('pixels'));
    const stream = streamQrArchive([{ label: 'Room 001' }, { label: 'Room 002' }], 'png', renderer);
    await stream.next();
    await stream.return();
    expect(renderer).not.toHaveBeenCalled();
  });
  it('aborts oversized archives rather than completing a partial ZIP', async () => {
    await expect(
      collect(
        streamQrArchive([{ label: 'Room 001' }], 'png', async () => Buffer.from('too large'), 3),
      ),
    ).rejects.toMatchObject({ status: 413 });
  });
  it('propagates renderer failures', async () => {
    await expect(
      collect(
        streamQrArchive([{ label: 'Room 001' }], 'png', async () => {
          throw new Error('render failed');
        }),
      ),
    ).rejects.toThrow('render failed');
  });
  it('sanitizes labels so archive entries cannot escape their destination folder', async () => {
    const files = unzipSync(
      await collect(
        streamQrArchive([{ label: '../../Room <001>' }], 'svg', async () => Buffer.from('<svg/>')),
      ),
    );
    expect(Object.keys(files)).toEqual(['001--room-001-.svg']);
  });
});
