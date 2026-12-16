import { afterEach, describe, expect, it, vi } from 'vitest';
import { systemPrint } from './systemPrint';

const { device, legacy } = vi.hoisted(() => ({
  device: { OS: 'android', systemPrint: vi.fn() },
  legacy: vi.fn(),
}));

vi.mock('react-native', () => ({ Platform: device, NativeModules: { HotelPrinter: device } }));
vi.mock('expo-print', () => ({ printAsync: legacy }));

const uri = 'file:///cache/HotelQR-receipt.pdf';
afterEach(() => {
  device.OS = 'android';
  vi.resetAllMocks();
});

describe('system PDF printing', () => {
  it('waits for Android to retain the PDF before permitting cache cleanup', async () => {
    let opened!: () => void;
    device.systemPrint.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        opened = resolve;
      }),
    );
    const cleanup = vi.fn();
    const print = systemPrint(uri).finally(cleanup);
    await Promise.resolve();
    expect(device.systemPrint).toHaveBeenCalledWith(uri);
    expect(legacy).not.toHaveBeenCalled();
    expect(cleanup).not.toHaveBeenCalled();
    opened();
    await print;
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it('surfaces a missing print service without attempting another print', async () => {
    device.systemPrint.mockRejectedValueOnce(new Error('Android printing unavailable'));
    await expect(systemPrint(uri)).rejects.toThrow('Android printing unavailable');
    expect(legacy).not.toHaveBeenCalled();
  });

  it('preserves the iOS print dialog', async () => {
    device.OS = 'ios';
    await systemPrint(uri);
    expect(legacy).toHaveBeenCalledWith({ uri });
    expect(device.systemPrint).not.toHaveBeenCalled();
  });
});
