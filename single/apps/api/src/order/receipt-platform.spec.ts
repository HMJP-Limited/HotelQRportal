import { expect, it } from 'vitest';
import sharp from 'sharp';
import { receiptFont, receiptLogo, thermalLogo } from './receipt-platform.js';

it('shares immutable print assets across jobs and refreshes artwork when the bytes change', async () => {
  const image = (background: string) =>
    sharp({ create: { width: 48, height: 48, channels: 3, background } }).png().toBuffer();
  const first = await image('black');
  const second = await image('white');
  const logo = receiptLogo(first);
  expect(receiptLogo(Buffer.from(first))).toBe(logo);
  expect(receiptFont('compact-400')).toBe(receiptFont('compact-400'));
  await expect(receiptFont('compact-400')).resolves.toBeInstanceOf(Buffer);
  const thermal = thermalLogo(await logo);
  expect(thermalLogo(await receiptLogo(first))).toBe(thermal);
  expect(await thermalLogo(await receiptLogo(second))).not.toEqual(await thermal);
});
