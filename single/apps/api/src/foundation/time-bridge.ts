import { verifyPunch, recordPunch } from './clock-punch.js';
import { Body, Controller, Post, HttpCode } from '@nestjs/common';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { permit, requireThat, type Data } from './model.js';
import { lock } from './finance.js';
const code = z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/);
const local = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
const schema = z
  .object({
    hotel: code,
    device: code,
    timestamp: z.number().int(),
    eventId: code,
    number: code,
    arrival: local,
    departure: local,
    breakMinutes: z.number().int().min(0).max(720),
    outlet: code,
    signature: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export function authenticateClock(data: unknown) {
  const parsed = schema.safeParse(data);
  permit(parsed.success);
  const {
    hotel,
    device,
    timestamp,
    eventId,
    number,
    arrival,
    departure,
    breakMinutes,
    outlet,
    signature,
  } = parsed.data;
  const key = JSON.parse(process.env.LADYLYNX_CLOCKS || '{}')?.[hotel]?.[device];
  permit(typeof key === 'string' && key.length >= 32 && Math.abs(Date.now() - timestamp) <= 300000);
  const hash = createHmac('sha256', key)
    .update(
      JSON.stringify([
        hotel,
        device,
        timestamp,
        eventId,
        number,
        arrival,
        departure,
        breakMinutes,
        outlet,
      ]),
    )
    .digest();
  permit(timingSafeEqual(hash, Buffer.from(signature, 'hex')));
  const digest = createHash('sha256')
    .update(JSON.stringify([hotel, device, eventId]))
    .digest('hex');
  const id =
    digest.slice(0, 8) +
    '-' +
    digest.slice(8, 12) +
    '-4' +
    digest.slice(13, 16) +
    '-a' +
    digest.slice(17, 20) +
    '-' +
    digest.slice(20, 32);
  return {
    hotel,
    device,
    outlet,
    id,
    fields: {
      providerLines: [number, arrival, departure, breakMinutes, outlet, id].join(','),
      reference: device + ' ' + eventId,
    },
  };
}
@Controller('api/v1/attendance')
export class ClockBridge {
  constructor(
    private db: PrismaClient,
    private vault: PhoneEncryptionService,
  ) {}
  @Post('punch')
  @HttpCode(200)
  async punch(@Body() body: unknown) {
    const event = verifyPunch(body);
    return this.db.$transaction((tx) => recordPunch(tx, this.vault, event));
  }
  @Post('interval')
  @HttpCode(200)
  async receive(@Body() body: unknown) {
    const { hotel: p, device, outlet, id, fields } = authenticateClock(body);
    return this.db.$transaction(async (tx) => {
      await lock(tx, p);
      const entries = await tx.$queryRaw<
        { kind: string; sealed: string; today: string }[]
      >`select kind,sealed,(now() at time zone "timeZone")::date::text today from workforce_records w join properties p on p.id=w.property_id where property_id=${p} and p.status='active' and kind in ('Policy','ClockDevice') and decision='Approved' order by decided desc`;
      const rules = entries.map((r) => ({
        ...r,
        v: JSON.parse(this.vault.decrypt(r.sealed)).fields as Data,
      }));
      const policy = rules
        .filter((r) => r.kind === 'Policy' && r.v.start <= r.today)
        .sort((a, b) => b.v.start.localeCompare(a.v.start))[0];
      const clock = rules.find((r) => r.kind === 'ClockDevice' && r.v.deviceCode === device);
      permit(
        clock?.v.activation === 'Live' &&
          clock.v.outlet === outlet &&
          policy?.v.timekeeping === 'Enabled',
      );
      const sealed = this.vault.encrypt(
        JSON.stringify({ fields, reason: 'Signed time clock interval' }),
      );
      const added =
        await tx.$executeRaw`insert into workforce_records(property_id,id,author,kind,sealed) values(${p},${id},${'clock/' + device},'PunchFile',${sealed}) on conflict do nothing`;
      if (!added) {
        const [old] = await tx.$queryRaw<
          { sealed: string }[]
        >`select sealed from workforce_records where property_id=${p} and id=${id}`;
        requireThat(
          JSON.parse(this.vault.decrypt(old.sealed)).fields.providerLines === fields.providerLines,
          'Clock event ID reused',
        );
      }
      return { id, duplicate: !added };
    });
  }
}
