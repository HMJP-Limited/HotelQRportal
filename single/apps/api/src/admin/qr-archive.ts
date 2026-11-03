import { PayloadTooLargeException } from '@nestjs/common';
import { Zip, ZipPassThrough } from 'fflate';

/** Emit each entry's header before rendering, then stream one image at a time. */
export async function* streamQrArchive<T extends { label: string }>(
  cards: readonly T[],
  format: 'png' | 'jpeg' | 'svg',
  render: (card: T) => Promise<Uint8Array>,
  maxBytes = 192 * 1024 * 1024,
): AsyncGenerator<Buffer> {
  let pending: Uint8Array[] = [];
  let failure: Error | undefined;
  const zip = new Zip((error, chunk) => {
    if (error) failure = error;
    else if (chunk.length) pending.push(chunk);
  });
  const drain = function* () {
    if (failure) throw failure;
    const chunks = pending;
    pending = [];
    for (const chunk of chunks) yield Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  };
  let bytes = 0;
  try {
    for (const [index, card] of cards.entries()) {
      const name = `${String(index + 1).padStart(3, '0')}-${card.label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 60)}.${format}`;
      const entry = new ZipPassThrough(name);
      zip.add(entry);
      entry.push(new Uint8Array(0), false);
      yield* drain();
      const image = await render(card);
      bytes += image.byteLength;
      if (bytes > maxBytes)
        throw new PayloadTooLargeException('Select fewer cards for this image archive');
      entry.push(image, true);
      yield* drain();
    }
    zip.end();
    yield* drain();
  } finally {
    zip.terminate();
  }
}
