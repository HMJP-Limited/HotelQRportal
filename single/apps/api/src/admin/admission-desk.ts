import { z } from 'zod';
import { admissionOptions } from '../foundation/admission.js';
import { bookings } from '../foundation/booking-lifecycle.js';
import { command } from '../foundation/controls.js';
import { current, permit, requireThat, type Ctx } from '../foundation/model.js';
import { rule, liveRegister } from '../foundation/registration-gate.js';
import type { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
const uuid = z.string().uuid(),
  code = z
    .string()
    .trim()
    .regex(/^[A-Za-z][\w./-]{2,63}$/);
const base = { booking: uuid },
  change = { ...base, id: uuid, token: z.string().regex(/^[0-9a-f]{64}$/) };
export const admissionInput = z.discriminatedUnion('op', [
  z.strictObject({ ...base, op: z.literal('preview') }),
  z.strictObject({ ...change, op: z.literal('confirm'), accepted: z.literal(true) }),
  z.strictObject({ ...change, op: z.literal('wait'), evidence: code }),
  z.strictObject({
    ...change,
    op: z.literal('approve'),
    room: uuid,
    evidence: code,
    consent: code,
  }),
  z.strictObject({
    ...change,
    op: z.literal('admit'),
    room: uuid,
    registration: code,
    guest: z.string().trim().min(1).max(120),
    accepted: z.literal(true),
  }),
]);
export async function admissionDesk(
  c: Ctx,
  rights: { admin: boolean; tasks: string[] },
  crypto: PhoneEncryptionService,
  x: z.infer<typeof admissionInput>,
) {
  const { tx, p, who } = c;
  const can = (task: string) =>
    rights.admin || rights.tasks.includes('reception.admission.' + task);
  const checkin = can('checkin');
  permit(c.access.front && (checkin || ['credit', 'move', 'early'].some(can)));
  const b = (await bookings(c)).find((v) => v.id === x.booking);
  permit(b);
  if (x.op === 'admit') {
    permit(checkin);
    const [previous] = await tx.$queryRaw<{ matched: boolean }[]>`
     select e.actor=${who} and e.operation='Arrival' and e.result->>'booking'=${b.id}
      and e.result#>>'{admission,token}'=${x.token} and e.result#>>'{admission,room}'=${x.room}
      and e.result->>'registration'=${x.registration}
      and exists(select from stay_headers h join room_stays s on s.id=h.id where h.property_id=${p} and h.booking=${b.id} and s."guestNameDigest"=${crypto.blindIndex('room-charge-guest-name', x.guest)}) as matched
     from hotel_evidence e where e.property_id=${p} and e.id=${x.id}`;
    if (previous) {
      current(previous.matched);
      return { message: 'Already recorded', stay: b.id };
    }
  }
  const policy = rule(c, 'arrival');
  requireThat(
    policy.enabled && liveRegister(c),
    'Approve and activate guest registration and arrival controls in QR Admin.',
  );
  const fresh = await admissionOptions(c, b);
  const audit = async (extra: Record<string, string | number | boolean>) =>
    tx.auditLog.create({
      data: {
        actorId: who,
        actorType: 'staff',
        propertyId: p,
        targetType: 'Admission',
        targetId: b.id,
        action: 'admission.' + x.op,
        after: { revision: b.revision, ...extra },
      },
    });
  if (x.op === 'preview') {
    await audit({ state: b.state });
    return {
      ...fresh,
      checkin,
      options: fresh.options.map(({ actor, ...o }) => ({
        ...o,
        canApprove: o.needs.length > 0 && o.needs.every(can),
        canAdmit: checkin && (!o.needs.length || (o.approved && actor !== who)),
      })),
    };
  }
  if (x.op === 'confirm') {
    permit(checkin);
    current(x.token === fresh.token && b.state === 'Held' && b.arrival === c.today && b.partySize);
    return command(c, {
      kind: 'Confirm',
      id: x.id,
      reason: 'Accepted reservation terms and price at reception',
      fields: { booking: b.id, bookingRevision: String(b.revision) },
    });
  }
  current(b.state === 'Confirmed' && b.arrival === c.today);
  const option = fresh.options.find((o) => o.token === x.token);
  if (x.op === 'admit') {
    permit(checkin);
    requireThat(
      option && option.room === x.room && b.partySize,
      'Refresh admission and verify the current room, price and approval.',
    );
    const saved = await command(
      { ...c, admission: { room: x.room, token: x.token } },
      {
        kind: 'Arrival',
        id: x.id,
        reason: 'Verified arrival at reception',
        fields: {
          booking: b.id,
          bookingRevision: String(b.revision),
          guest: crypto.blindIndex('room-charge-guest-name', x.guest),
          registration: x.registration,
          guests: String(b.partySize),
        },
      },
    );
    return { ...saved, stay: b.id };
  }
  if (x.op === 'wait') {
    permit(checkin);
    current(x.token === fresh.token);
  } else {
    requireThat(
      option && option.room === x.room && option.needs.length,
      'Refresh the approval request.',
    );
    permit(option.needs.every(can));
  }
  const decision = x.op === 'wait' ? 'Wait' : 'Approve';
  const room = x.op === 'wait' ? b.room : x.room;
  const credit = x.op === 'wait' ? 0 : fresh.credit;
  const consent = x.op === 'wait' ? null : x.consent;
  current(
    (await tx.$executeRaw`insert into booking_admission_reviews(property_id,booking,id,room,actor,fingerprint,decision,evidence,consent,credit,expires)
 values(${p},${b.id},${x.id},${room},${who},${x.token},${decision},${x.evidence},${consent},${credit},clock_timestamp()+make_interval(mins=>${policy.validMinutes}::int)) on conflict do nothing`) ===
      1,
  );
  await audit({ id: x.id, room, credit, decision });
  return {
    message:
      x.op === 'wait'
        ? 'Waiting recorded. Original room retained and previous exception withdrawn.'
        : 'Approved. A different staff member must check in the guest.',
  };
}
