import { describe, it, expect, vi, afterEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { SmsSettingsService } from './sms-settings.service.js';
import { SaveSmsChannelSchema } from '@hotelqr/contracts';
const propertyId = '10000000-0000-4000-8000-000000000001';
const actor = { id: 'owner', email: 'owner@example.test', name: 'Owner', propertyId, roles: [] };
function fixture() {
  let row: any = null;
  const db = {
    smsChannelConfig: {
      findUnique: vi.fn(async () => row),
      create: vi.fn(async ({ data }: any) => {
        row = { testedRevision: null, testedAt: null, ...data };
        return row;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        if (
          !row ||
          (where.revision !== undefined && row.revision !== where.revision) ||
          (where.verificationHash && row.verificationHash !== where.verificationHash) ||
          (where.verificationAttempts && row.verificationAttempts >= 5) ||
          (where.OR && row.testSentAt && row.testSentAt > new Date(Date.now() - 60000))
        )
          return { count: 0 };
        for (const [key, value] of Object.entries(data))
          row[key] =
            typeof value === 'object' && value && 'increment' in value
              ? (row[key] ?? 0) + (value as any).increment
              : value;
        return { count: 1 };
      }),
    },
    outlet: { findUnique: vi.fn(async () => ({ propertyId })) },
  };
  const config = new ConfigService({ sms: { provider: 'none' } }),
    vault = new PhoneEncryptionService(config),
    legacy = { sendSms: vi.fn(async () => true) },
    audit = { log: vi.fn(async () => {}) };
  const service = new SmsSettingsService(
    db as never,
    config,
    vault,
    legacy as never,
    audit as never,
  );
  const input = SaveSmsChannelSchema.parse({
    provider: 'termii',
    enabled: false,
    revision: 0,
    config: { senderId: 'HotelQR' },
    credential: 'super-secret-provider-key',
  });
  return {
    service,
    db,
    vault,
    audit,
    legacy,
    input,
    get row() {
      return row;
    },
  };
}
afterEach(() => vi.unstubAllGlobals());
describe('hotel SMS connection lifecycle', () => {
  it('keeps credentials encrypted, bound to provider and property, and absent from views and audits', async () => {
    const f = fixture();
    const view = await f.service.save(propertyId, f.input, actor);
    expect(JSON.stringify(view)).not.toContain('super-secret');
    expect(JSON.stringify(f.audit.log.mock.calls)).not.toContain('super-secret');
    expect(f.row.credentialsEnc.termii).toMatch(/^enc:v1:/);
    expect(f.vault.decrypt(f.row.credentialsEnc.termii)).toContain(propertyId);
    expect(view.configuredProviders).toEqual(['termii']);
  });
  it('rejects activation until receipt is verified, then retains credentials when disabling without material changes', async () => {
    const f = fixture();
    await expect(f.service.save(propertyId, { ...f.input, enabled: true }, actor)).rejects.toThrow(
      'confirm receipt',
    );
    await f.service.save(propertyId, f.input, actor);
    let body: any;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url, init) => {
        body = JSON.parse(init.body);
        return { ok: true, json: async () => ({ message_id: 'accepted' }) };
      }),
    );
    await f.service.test(propertyId, actor, {
      phone: '+2348012345678',
      message: 'Connection test',
    });
    expect(body.to).toBe('2348012345678');
    expect(body.channel).toBe('dnd');
    const code = body.sms.match(/verification: (\d{8})/)[1];
    await f.service.verify(propertyId, actor, code);
    expect((await f.service.view(propertyId)).verified).toBe(true);
    await f.service.save(
      propertyId,
      { ...f.input, credential: undefined, revision: 1, enabled: true },
      actor,
    );
    expect(await f.service.sendForOutlet('outlet', '+2348012345678', 'Order ready')).toBe(true);
    const encrypted = f.row.credentialsEnc.termii;
    await f.service.save(
      propertyId,
      { ...f.input, credential: undefined, revision: 2, enabled: false },
      actor,
    );
    expect(f.row.credentialsEnc.termii).toBe(encrypted);
    expect(await f.service.sendForOutlet('outlet', '+2348012345678', 'Order ready')).toBe(false);
  });
  it('bounds verification attempts, binds the requesting actor and rate limits tests', async () => {
    const f = fixture();
    await f.service.save(propertyId, f.input, actor);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => ({ message_id: 'accepted' }) })),
    );
    await f.service.test(propertyId, actor, { phone: '+2348012345678', message: '' });
    await expect(
      f.service.test(propertyId, actor, { phone: '+2348012345678', message: '' }),
    ).rejects.toThrow('one minute');
    await expect(
      f.service.verify(propertyId, { ...actor, id: 'another-owner' }, '00000000'),
    ).rejects.toThrow('new SMS test');
    for (let i = 0; i < 5; i++)
      await expect(f.service.verify(propertyId, actor, 'not-the-code')).rejects.toThrow();
    await expect(f.service.verify(propertyId, actor, '00000000')).rejects.toThrow('new SMS test');
    expect(f.row.testedAt).toBeNull();
  });
  it('rejects stale revisions and does not silently retry ambiguous provider delivery', async () => {
    const f = fixture();
    await f.service.save(propertyId, f.input, actor);
    await expect(f.service.save(propertyId, f.input, actor)).rejects.toThrow('changed');
    const fetch = vi.fn().mockRejectedValue(new Error('timeout'));
    vi.stubGlobal('fetch', fetch);
    await expect(
      f.service.test(propertyId, actor, { phone: '+2348012345678', message: '' }),
    ).rejects.toThrow('did not confirm');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(f.row.verificationHash).toBeNull();
  });
  it.each(['twilio', 'africastalking'] as const)(
    'uses the fixed %s endpoint and treats provider acceptance separately from receipt',
    async (provider) => {
      const f = fixture();
      await f.service.save(
        propertyId,
        SaveSmsChannelSchema.parse({
          ...f.input,
          provider,
          config: { senderId: 'HotelQR', accountSid: 'AC' + 'a'.repeat(32), username: 'hotelqr' },
        }),
        actor,
      );
      const fetch = vi.fn(async () => ({
        ok: true,
        json: async () =>
          provider === 'twilio'
            ? { sid: 'SM123' }
            : { SMSMessageData: { Recipients: [{ statusCode: 101 }] } },
      }));
      vi.stubGlobal('fetch', fetch);
      await f.service.test(propertyId, actor, { phone: '+2348012345678', message: '' });
      const endpoint = new URL(String(fetch.mock.calls[0][0]));
      expect(endpoint.origin).toBe(
        provider === 'twilio' ? 'https://api.twilio.com' : 'https://api.africastalking.com',
      );
      expect(endpoint.username).toBe('');
      expect(endpoint.password).toBe('');
      if (provider === 'africastalking')
        expect(endpoint.href).toBe('https://api.africastalking.com/version1/messaging');
      expect((await f.service.view(propertyId)).verified).toBe(false);
    },
  );
  it('does not adopt deployment settings on read or send when the deployment disables SMS', async () => {
    const f = fixture();
    expect((await f.service.view(propertyId)).source).toBe('environment');
    expect(f.db.smsChannelConfig.create).not.toHaveBeenCalled();
    expect(await f.service.sendForOutlet('outlet', '+2348012345678', 'Hi')).toBe(false);
    expect(f.legacy.sendSms).not.toHaveBeenCalled();
  });
  it('rejects arbitrary or authenticated provider URLs before credentials can be sent', () => {
    for (const baseUrl of [
      'http://api.termii.com',
      'https://api.termii.com@evil.example',
      'https://localhost',
      'https://api.termii.com/path',
      'https://api.termii.com:8443',
    ])
      expect(
        SaveSmsChannelSchema.safeParse({
          provider: 'termii',
          enabled: false,
          revision: 0,
          config: { senderId: 'HotelQR', baseUrl },
          credential: 'secret-key',
        }).success,
      ).toBe(false);
  });
});
