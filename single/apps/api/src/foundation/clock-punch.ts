import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { permit, requireThat, type Data, type Tx } from './model.js';
import type { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { lock } from './finance.js';
export const devices = [
  'UA760',
  'SpeedFace-V5L',
  'DS-K1T673',
  'BioStation-2',
  'BioStation-2a',
  'BioStation-3',
  'Hamster-Pro-20',
] as const;
const code = z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/);
const event = z
  .object({
    hotel: code,
    device: code,
    timestamp: z.number().int(),
    eventId: code,
    model: z.enum(devices),
    number: code,
    at: z.iso.datetime({ local: true, precision: -1 }).length(16),
    direction: z.enum(['IN', 'OUT']),
    breakMinutes: z.number().int().min(0).max(720),
    outlet: code,
    signature: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export function verifyPunch(input: unknown) {
  return authenticate(input, Date.now());
}
export function simulateClock(
  model: (typeof devices)[number],
  at: string,
  direction: string,
  drift: number,
) {
  const now = Date.UTC(2026, 4, 3),
    timestamp = now - drift,
    device = 'SIM',
    hotel = 'QA',
    eventId = direction,
    number = 'S1',
    outlet = 'Test',
    breakMinutes = 0,
    key = 'synthetic-only-not-a-device-credential';
  const signature = createHmac('sha256', key)
    .update(
      JSON.stringify([
        'punch-v1',
        hotel,
        device,
        timestamp,
        eventId,
        model,
        number,
        at,
        direction,
        breakMinutes,
        outlet,
      ]),
    )
    .digest('hex');
  return authenticate(
    {
      hotel,
      device,
      timestamp,
      eventId,
      model,
      number,
      at,
      direction,
      breakMinutes,
      outlet,
      signature,
    },
    now,
    key,
  );
}
function authenticate(input: unknown, now: number, testKey?: string) {
  const parsed = event.safeParse(input);
  permit(parsed.success);
  const {
    hotel,
    device,
    timestamp,
    eventId,
    model,
    number,
    at,
    direction,
    breakMinutes,
    outlet,
    signature,
  } = parsed.data;
  const key = testKey ?? JSON.parse(process.env.LADYLYNX_CLOCKS || '{}')?.[hotel]?.[device];
  permit(typeof key === 'string' && key.length >= 32 && Math.abs(now - timestamp) <= 300000);
  const payload = [eventId, model, number, at, direction, breakMinutes, outlet];
  const signed = createHmac('sha256', key)
    .update(JSON.stringify(['punch-v1', hotel, device, timestamp, ...payload]))
    .digest();
  permit(timingSafeEqual(signed, Buffer.from(signature, 'hex')));
  const hash = (values: (string | number)[]) =>
    createHash('sha256').update(JSON.stringify(values)).digest('hex');
  return { ...parsed.data, id: hash([hotel, device, eventId]), digest: hash(payload) };
}
export async function recordPunch(
  tx: Tx,
  vault: PhoneEncryptionService,
  punch: ReturnType<typeof verifyPunch>,
) {
  const {
    hotel: p,
    device,
    id,
    digest,
    model,
    number,
    at,
    direction,
    breakMinutes,
    outlet,
  } = punch;
  await lock(tx, p);
  const [hotel] = await tx.$queryRaw<
    { now: string }[]
  >`select to_char(now() at time zone "timeZone",'YYYY-MM-DD"T"HH24:MI') as now from properties where id=${p} and status='active'`;
  permit(hotel && at <= hotel.now);
  const entries = await tx.$queryRaw<
    { id: string; kind: string; sealed: string }[]
  >`select id,kind,sealed from workforce_records where property_id=${p} and decision='Approved' and kind in ('Policy','Tools','ClockDevice','ClockModel','Employee','Contract','Assignment','Exit','Leave','Run') order by decided desc,id`;
  const rows = entries.map((x) => ({
    ...x,
    f: JSON.parse(vault.decrypt(x.sealed)).fields as Data,
  }));
  const clock = rows.find((x) => x.kind === 'ClockDevice' && x.f.deviceCode === device)?.f;
  const binding = rows.find((x) => x.kind === 'ClockModel' && x.f.deviceCode === device)?.f;
  const policy = rows
    .filter((x) => x.kind === 'Policy' && x.f.start <= hotel.now.slice(0, 10))
    .sort((a, b) => b.f.start.localeCompare(a.f.start))[0]?.f;
  permit(
    clock?.activation === 'Live' &&
      clock.outlet === outlet &&
      binding?.terminalModel === model &&
      binding.activation === 'Live' &&
      policy?.timekeeping === 'Enabled' &&
      rows.find((x) => x.kind === 'Tools')?.f.clock === 'Enabled',
  );
  const inserted =
    await tx.$executeRaw`insert into workforce_clock_events(property_id,id,digest) values(${p},${id},${digest}) on conflict do nothing`;
  if (!inserted) {
    const [old] = await tx.$queryRaw<
      { digest: string }[]
    >`select digest from workforce_clock_events where property_id=${p} and id=${id}`;
    requireThat(old.digest === digest, 'Device reused event identifier');
    return { id, duplicate: true };
  }
  const day = at.slice(0, 10);
  const people = rows.filter((x) => x.kind === 'Employee' && x.f.number === number);
  requireThat(people.length === 1, 'Check staff number');
  const employee = people[0].id,
    own = rows.filter((x) => x.f.employee === employee);
  const [current] = await tx.$queryRaw<
    { sealed: string }[]
  >`select sealed from workforce_clock where property_id=${p} and employee=${employee}`;
  const active = current ? JSON.parse(vault.decrypt(current.sealed)) : null;
  const start = direction === 'IN' ? day : String(active?.arrival).slice(0, 10);
  const employment = own
    .filter(
      (x) => ['Contract', 'Assignment'].includes(x.kind) && x.f.start <= start && x.f.end >= start,
    )
    .sort(
      (a, b) =>
        b.f.start.localeCompare(a.f.start) ||
        Number(b.kind === 'Assignment') - Number(a.kind === 'Assignment'),
    );
  requireThat(
    employment.some((x) => x.kind === 'Contract') &&
      employment[0].f.outlet === outlet &&
      !own.some(
        (x) =>
          (x.kind === 'Exit' && x.f.day < start) ||
          (x.kind === 'Leave' && x.f.start <= day && x.f.end >= start),
      ) &&
      !rows.some((x) => x.kind === 'Run' && x.f.period === start.slice(0, 7)),
    'Check employment, leave, outlet and payroll period',
  );
  if (direction === 'IN') {
    requireThat(!active && !breakMinutes, 'Already clocked in or invalid break');
    const sealed = vault.encrypt(
      JSON.stringify({ arrival: at, outlet, reference: 'Terminal ' + id, device }),
    );
    await tx.$executeRaw`insert into workforce_clock(property_id,employee,sealed) values(${p},${employee},${sealed})`;
  } else {
    requireThat(
      active?.device === device && active.outlet === outlet,
      'No matching terminal clock-in',
    );
    const minutes = (Date.parse(at + 'Z') - Date.parse(active.arrival + 'Z')) / 60000;
    requireThat(minutes > breakMinutes && minutes <= 1440, 'Check duration and break');
    const fields = {
      providerLines: [number, active.arrival, at, breakMinutes, outlet, id.slice(0, 36)].join(','),
      reference: 'Terminal ' + device,
    };
    const sealed = vault.encrypt(JSON.stringify({ fields, reason: 'Paired terminal punches' }));
    await tx.$executeRaw`insert into workforce_records(property_id,id,author,kind,sealed) values(${p},${id.slice(0, 36)},${'clock/' + device},'PunchFile',${sealed})`;
    await tx.$executeRaw`delete from workforce_clock where property_id=${p} and employee=${employee}`;
  }
  return { id, duplicate: false };
}
