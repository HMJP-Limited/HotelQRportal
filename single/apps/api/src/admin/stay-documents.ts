import { z } from 'zod';
import { current, lookup, permit, requireThat, type Ctx } from '../foundation/model.js';
import { liveRegister, rule } from '../foundation/registration-gate.js';

const uuid = z.string().uuid();
export const documentInput = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('list'), booking: uuid }),
  z.strictObject({
    op: z.literal('issue'),
    booking: uuid,
    segment: uuid,
    id: uuid,
    kind: z.enum(['card', 'key']),
    revision: z.number().int().positive(),
    copy: z.number().int().min(0).max(20),
    reason: z
      .string()
      .trim()
      .regex(/^[A-Za-z][\w./-]{2,63}$/)
      .optional(),
  }),
]);
type Stay = {
  stay: string;
  segment: string;
  number: string;
  hotel: string;
  reference: string;
  businessDay: string;
  departure: string;
  count: number;
  ready: boolean;
};
export async function stayDocuments(
  c: Ctx,
  rights: { admin: boolean; tasks: string[] },
  x: z.infer<typeof documentInput>,
) {
  const { p, tx, who } = c;
  const can = (task: string) => rights.admin || rights.tasks.includes('reception.stay.' + task);
  permit(c.access.front && (can('card') || can('key')));
  requireThat(liveRegister(c), 'Activate guest registration before issuing documents.');
  const [s] = await tx.$queryRaw<Stay[]>`
 select h.stay,h.segment,r.number,p.name as hotel,b.reference,h.business_day::text "businessDay",b.departure::text departure,
 (select count(*)::int from stay_occupants o where o.property_id=h.property_id and o.stay=h.stay and o.departed is null) as count,
 (b.departure>${c.today}::date and v.approved and v.maintenance is not true and not exists(select from booking_restrictions m where m.room=r.id and m.cleared is null and m.starts<=${c.today}::date)) as ready
 from stay_segments h join hotel_bookings b on b.id=h.booking and b.property_id=h.property_id
 join properties p on p.id=h.property_id join rooms r on r.id=h.room and r."propertyId"=h.property_id
 join booking_room_status v on v.room=r.id and v.property_id=h.property_id
 join room_stays seg on seg.id=h.segment where h.property_id=${p} and h.booking=${x.booking} and h.departed is null and b.state='Confirmed'
 and exists(select from stay_occupants o where o.stay=h.stay and o.role='Lead' and o.departed is null)
 and not exists(select from guest_register g where g.property_id=h.property_id and g.booking=h.booking and cardinality(g.candidates)>0)
 for update of seg`;
  requireThat(s, 'Select a checked-in, registered stay with no unresolved guest matches.');
  const issued = await tx.$queryRaw<
    { kind: string; n: number }[]
  >`select kind,count(*)::int n from stay_documents where property_id=${p} and stay=${s.stay} group by kind`;
  const copies = (kind: string) => issued.find((v) => v.kind === kind)?.n ?? 0;
  const options = (['card', 'key'] as const).flatMap((kind) => {
    const page = kind === 'card' ? 'stay-cards' : 'room-keys';
    const config = rule(c, page),
      copy = copies(kind);
    if (!config.enabled || !can(kind) || copy > config.reprints || (copy && !can('reprint')))
      return [];
    if (kind === 'key' && (!s.ready || (rule(c, 'room-keys').requiresCard && !copies('card'))))
      return [];
    return [{ kind, copy, segment: s.segment, revision: lookup(c, 'GuestPolicy', page)!.revision }];
  });
  if (x.op === 'list') return { options };
  const option = options.find((o) => o.kind === x.kind);
  current(
    option && x.segment === s.segment && x.revision === option.revision && option.copy === x.copy,
  );
  requireThat(!x.copy || x.reason, 'Supply the reprint approval reference.');
  current(
    (await tx.$executeRaw`insert into stay_documents(property_id,stay,segment,kind,copy,id,actor,reason,policy_revision)
 values(${p},${s.stay},${s.segment},${x.kind},${x.copy},${x.id},${who},${x.reason ?? null},${x.revision}) on conflict do nothing`) ===
      1,
  );
  await tx.auditLog.create({
    data: {
      actorType: 'staff',
      propertyId: p,
      actorId: who,
      targetType: 'StayDocument',
      targetId: x.id,
      action: x.copy ? 'stay.reprint' : 'stay.issue',
      reason: x.reason,
      after: { stay: s.stay, segment: s.segment, kind: x.kind, copy: x.copy },
    },
  });
  const lines = [
    s.hotel,
    x.kind === 'card' ? 'Registration card' : 'Key issuance instruction',
    x.copy ? 'DUPLICATE · ' + x.copy : 'ORIGINAL',
    'Room ' + s.number,
    'Reservation ' + s.reference,
    'Departure date ' + s.departure,
    ...(x.kind === 'card'
      ? [
          'Arrival business date ' + s.businessDay,
          'Registered occupants ' + s.count,
          'Guest acknowledgement __________________',
          'Reception __________________',
        ]
      : [
          'Staff only · Verify the guest against the active register.',
          'Confirm room assignment and departure before handover.',
          'Record the key identifier and custody in the hotel log.',
          'This instruction does not grant access or issue a key.',
        ]),
    'Document ' + x.id,
  ];
  return { lines };
}
