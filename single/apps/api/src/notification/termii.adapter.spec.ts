import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { TermiiAdapter } from './termii.adapter.js';

describe('TermiiAdapter', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('fails closed when hotel credentials are absent', async () => {
    const adapter = new TermiiAdapter(new ConfigService({ sms: {} }));
    await expect(adapter.sendSms('2348012345678', 'Order confirmed')).resolves.toBe(false);
  });

  it('uses the hotel base URL and transactional DND route', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const adapter = new TermiiAdapter(
      new ConfigService({
        sms: {
          apiKey: 'test-key',
          baseUrl: 'https://termii.hotel.example/',
          senderId: 'HotelQR',
          channel: 'dnd',
        },
      }),
    );
    await expect(adapter.sendSms('2348012345678', 'Order confirmed')).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://termii.hotel.example/api/sms/send',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          to: '2348012345678',
          from: 'HotelQR',
          sms: 'Order confirmed',
          type: 'plain',
          channel: 'dnd',
          api_key: 'test-key',
        }),
      }),
    );
  });
});
