import { bankRef } from '../manager/pos-operations.js';
import type { Policy } from './breakfast-policy.js';
import type { Rights } from './breakfast-access.js';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { z } from 'zod';

const method = z.enum(['manual_pos', 'manual_transfer']);
const status = z.enum(['pending', 'waiting', 'declined', 'requested', 'ready', 'served', 'missed']);
const mode = z.enum(['restaurant', 'delivery']);
const ref = z.string().trim().min(1).max(48);
const entry = z.object({
  guest: ref,
  scheduled: z.boolean().optional(),
  requestedBy: z.string().optional(),
  decision: z.enum(['automatic', 'approved', 'rejected']).optional(),
  stage: z.enum(['accepted', 'preparing', 'claimed', 'failed']).optional(),
  runner: z.string().optional(),
  instructions: z.string().max(160).optional(),
  correction: z.object({ by: z.string(), reason: z.string(), at: z.string() }).optional(),
  pending: z.boolean().optional(),
  status,
  mode: mode.optional(),
  meal: z.string().max(120).optional(),
  orderId: z.string().optional(),
  extraOrderIds: z.array(z.string().uuid()).optional(),
  by: z.string(),
  at: z.string(),
  stay: z.string().nullable(),
});
export const entries = z.array(entry).max(12);
export type Entry = z.infer<typeof entry>;
export const breakfastInput = z
  .object({
    day: z.iso.date(),
    amendHistory: z.literal(true).optional(),
    attendance: z.enum(['register', 'missed', 'declined']).optional(),
    roomId: z.string().uuid(),
    revision: z.int().nonnegative(),
    policyRevision: z.int().nonnegative().optional(),
    requestId: z.string().uuid(),
    action: z.enum([
      'accept',
      'prepare',
      'claim',
      'fail',
      'reject',
      'confirmReset',
      'denyReset',
      'register',
      'add',
      'approve',
      'vacant',
      'request',
      'ready',
      'serve',
      'recordPastService',
      'amendGuest',
      'decline',
      'missed',
      'reset',
    ]),
    guests: z.array(ref).min(1).max(12).optional(),
    slots: z.array(z.int().min(0).max(11)).min(1).max(12).optional(),
    mode: mode.optional(),
    instructions: z.string().trim().max(160).optional(),
    meal: z.string().trim().max(120).optional(),
    reason: z.string().trim().min(3).max(160).optional(),
    method: method.optional(),
    settlement: z
      .discriminatedUnion('kind', [
        z.strictObject({
          kind: z.literal('paid'),
          verified: z.literal(true),
          amount: z.int().positive(),
          reference: bankRef.optional(),
        }),
        z.strictObject({
          kind: z.literal('executive'),
          beneficiary: z.string().uuid(),
          amount: z.int().positive(),
        }),
      ])
      .optional(),
    servedOnly: z.literal(true).optional(),
    extraBreakfast: z.int().min(0).max(99).optional(),
    extraProtein: z.int().min(0).max(99).optional(),
    quantity: z.int().min(1).max(12).optional(),
  })
  .strict();
export type Change = z.infer<typeof breakfastInput>;
export const pastRoomsInput = breakfastInput
  .pick({
    day: true,
    reason: true,
    meal: true,
    policyRevision: true,
    mode: true,
    method: true,
    extraBreakfast: true,
    extraProtein: true,
    quantity: true,
  })
  .required({ reason: true, policyRevision: true })
  .extend({
    rooms: z
      .array(
        breakfastInput.pick({
          roomId: true,
          attendance: true,
          meal: true,
          requestId: true,
          revision: true,
          guests: true,
          slots: true,
          mode: true,
          method: true,
          servedOnly: true,
          settlement: true,
          extraBreakfast: true,
          extraProtein: true,
          quantity: true,
        }),
      )
      .min(1)
      .max(100),
  })
  .refine(
    ({ rooms }) =>
      new Set(rooms.map((r) => r.roomId)).size === rooms.length &&
      new Set(rooms.map((r) => r.requestId)).size === rooms.length,
    'Select each room only once.',
  );
export type PastRooms = z.infer<typeof pastRoomsInput>;
export const extras = (input: Pick<Change, 'extraBreakfast' | 'extraProtein'>) =>
  !!(input.extraBreakfast || input.extraProtein);
export function changeBreakfast(
  previous: Entry[] | undefined,
  input: Change,
  rights: Rights,
  actor: string,
  stay: string | null,
  now: Date,
  policy: Policy,
  approveLimit: number,
  future = false,
): { people: Entry[]; delivery: boolean } {
  const { action, guests, slots, reason } = input;
  if (input.servedOnly) {
    const guest = slots?.length === 1 ? previous?.[slots[0]] : undefined;
    if (
      !extras(input) ||
      future ||
      action !== 'recordPastService' ||
      input.mode === 'delivery' ||
      guest?.status !== 'served' ||
      guest.correction ||
      guest.pending ||
      guest.scheduled ||
      guest.stay !== stay
    )
      throw new ConflictException('Record breakfast service for this room before adding extras.');
  }
  if (extras(input)) {
    if (
      input.attendance ||
      !['recordPastService', 'serve'].includes(action) ||
      input.policyRevision === undefined
    )
      throw new BadRequestException('Choose a service and review current breakfast prices.');
    if (!rights.payment && !rights.delivery)
      throw new ForbiddenException('Breakfast billing access required.');
  }
  if (input.quantity !== undefined && action !== 'serve' && action !== 'recordPastService')
    throw new BadRequestException('Quantity applies only to delivery.');
  const audit = { by: actor, at: now.toISOString(), stay };
  const people = previous?.map((p) => ({ ...p })) ?? [];
  const conflict = (why: string): never => {
    throw new ConflictException(why);
  };
  const invalid = (why: string): never => {
    throw new BadRequestException(why);
  };
  if (input.attendance && action !== 'recordPastService') invalid('Use dated breakfast entry.');
  if (action === 'amendGuest') {
    if (!input.amendHistory || !rights.correct || !rights.identity) throw new ForbiddenException();
    if (
      !reason ||
      input.method ||
      input.mode ||
      !slots ||
      slots.length !== 1 ||
      !guests ||
      guests.length !== 1
    )
      throw new BadRequestException('Choose one guest and give a correction reason.');
    const person = people[slots[0]!];
    if (
      !person ||
      people.some(
        (other) => other !== person && other.guest.toLowerCase() === guests[0]!.toLowerCase(),
      )
    )
      throw new ConflictException('Choose a valid guest and a distinct reference.');
    person.guest = guests[0]!;
    if (input.meal !== undefined) person.meal = input.meal;
    // Preserve service time, stay, approval, original bill and payment evidence.
    return { people, delivery: false };
  }
  if (action === 'recordPastService') {
    if (!input.amendHistory || !reason) invalid('Confirm the service date and give a reason.');
    if (!rights.requests || !rights.correct) throw new ForbiddenException();
    if (input.attendance) {
      if (input.method || input.quantity || input.mode || input.instructions || input.meal)
        invalid('Attendance cannot include a meal or a delivery charge.');
      const result = input.attendance;
      if (future && result !== 'register') invalid('Attendance cannot be confirmed in advance.');
      if (!people.length) {
        if (!rights.occupancy) throw new ForbiddenException();
        if (guests?.length !== 1 || slots)
          throw new BadRequestException('Enter one guest reference.');
        people.push({ ...audit, guest: guests[0], status: 'waiting' });
      } else if (
        result === 'register' ||
        guests ||
        !slots?.length ||
        new Set(slots).size !== slots.length
      ) {
        throw new ConflictException('Select waiting guests or register an empty room.');
      }
      for (const i of slots ?? [0]) {
        const guest = people[i];
        if (
          !guest ||
          guest.status !== 'waiting' ||
          guest.stay !== stay ||
          guest.pending ||
          guest.correction ||
          guest.orderId ||
          guest.scheduled
        )
          throw new ConflictException('Select waiting guests without a bill or a pending review.');
        if (result !== 'register') Object.assign(guest, audit, { status: result });
      }
      return { people, delivery: false };
    }
    const mode = input.mode ?? 'restaurant';
    const charged = mode === 'delivery';
    if (charged && (!rights.delivery || !policy.delivery))
      throw new ForbiddenException('Room delivery is disabled.');
    if (!charged && ((input.method && !extras(input)) || input.quantity))
      invalid('Choose delivery to add a charge.');
    if (input.instructions) invalid('Use the meal field for this entry.');
    if (!people.length) {
      if (!rights.occupancy) throw new ForbiddenException();
      if (guests?.length !== 1 || slots)
        throw new BadRequestException('Enter one guest or booking reference.');
      people.push({ ...audit, guest: guests[0], status: 'waiting' });
    } else if (guests || !slots?.length || new Set(slots).size !== slots.length) {
      throw new BadRequestException('Select the guests for breakfast.');
    }
    const chosen = slots ?? [0];
    const first = people[chosen[0]];
    if (!future && extras(input) && !charged && first?.status === 'served') {
      if (
        !input.method ||
        chosen.length !== 1 ||
        first.stay !== stay ||
        first.pending ||
        first.correction ||
        first.scheduled
      )
        conflict('Select one served guest and a payment method for additional items.');
      return { people, delivery: true };
    }
    const booked = first?.orderId;
    if ((charged || extras(input)) && !booked && !input.method)
      invalid('Choose a payment method for breakfast services.');
    if (
      booked &&
      (future ||
        people[chosen[0]]?.mode !== mode ||
        extras(input) ||
        input.method ||
        input.quantity ||
        people.filter((p) => p.orderId === booked).length !== chosen.length)
    )
      conflict('Select the whole scheduled delivery to use the existing bill.');
    if ((input.quantity ?? 1) > chosen.length || (!policy.multiUnit && (input.quantity ?? 1) > 1))
      invalid('Check the number of delivery units.');
    for (const index of chosen) {
      const person = people[index];
      if (
        !person ||
        person.stay !== stay ||
        person.pending ||
        person.correction ||
        person.orderId !== booked ||
        (booked && !person.scheduled) ||
        (person.mode === 'delivery' && !charged) ||
        (!['waiting', 'requested', 'ready'].includes(person.status) &&
          !(charged && person.status === 'served' && person.mode === 'restaurant' && !booked))
      )
        conflict('Select approved guests without a conflicting bill or correction.');
      delete person.stage;
      delete person.runner;
      if (future) person.scheduled = true;
      else delete person.scheduled;
      Object.assign(person, audit, {
        status: future ? 'requested' : 'served',
        mode,
        meal: input.meal || person.meal,
      });
    }
    return { people, delivery: (charged || extras(input)) && !booked };
  }
  if (action === 'register' || action === 'vacant') {
    if (!rights.occupancy) throw new ForbiddenException();
    if (people.some((p) => p.status !== 'waiting'))
      conflict('Resolve existing breakfast activity before changing occupants.');
    if (previous && !reason) invalid('Give a reason for changing the register.');
    if (action === 'vacant') {
      if (stay) conflict('Check out this active stay before marking the room vacant.');
      return { people: [], delivery: false };
    }
    if (!guests || new Set(guests.map((x) => x.toLowerCase())).size !== guests.length)
      throw new BadRequestException('Provide distinct guest references.');
    if (guests.length > 1)
      throw new ForbiddenException(
        'Register one guest first, then add extras for supervisor review.',
      );
    return {
      people: guests.map((guest) => ({ ...audit, guest, status: 'waiting' as const })),
      delivery: false,
    };
  }
  if (action === 'add') {
    if (!rights.guests) throw new ForbiddenException();
    if (!people.length || people.some((e) => e.stay !== stay))
      conflict('Check the occupied room before adding a guest.');
    if (
      !guests ||
      guests.length !== 1 ||
      people.length >= 12 ||
      people.some((p) => p.guest.toLowerCase() === guests[0].toLowerCase())
    )
      throw new BadRequestException('Enter a unique guest reference. Up to 12 guests per room.');
    const automatic =
      policy.extras === 'automatic' &&
      people.filter((e) => e.decision === 'automatic').length < policy.freeExtras;
    people.push({
      ...audit,
      guest: guests[0],
      requestedBy: actor,
      ...(automatic
        ? { status: 'waiting' as const, decision: 'automatic' as const }
        : { pending: true, status: 'pending' as const }),
    });
    return { people, delivery: false };
  }
  if (!slots || slots.length !== new Set(slots).size || slots.some((i) => !people[i]))
    throw new BadRequestException('Select a registered guest.');
  const selected = slots.map((i) => people[i]);
  if (selected.some((p) => p.stay !== stay))
    conflict('Occupancy changed. Ask reception to review this room.');
  const required = ['ready', 'accept', 'prepare'].includes(action)
    ? 'prepare'
    : action === 'approve' || action === 'reject'
      ? 'approve'
      : ['reset', 'confirmReset', 'denyReset'].includes(action)
        ? 'correct'
        : ['claim', 'fail'].includes(action) ||
            (action === 'serve' && selected[0].mode === 'delivery')
          ? 'delivery'
          : 'requests';
  if (!rights[required]) throw new ForbiddenException();
  if (
    input.quantity !== undefined &&
    (selected[0].mode !== 'delivery' || input.quantity > selected.length)
  )
    invalid('Choose one charge up to the number of guests on this delivery.');
  if (
    action === 'approve' &&
    people.slice(1).filter((e) => e.decision === 'approved' || (!e.pending && !e.decision)).length +
      selected.length >
      approveLimit
  )
    throw new ForbiddenException('Approval exceeds your delegated limit for this room.');
  if (!policy.multiUnit && (input.quantity ?? 1) > 1)
    invalid('Only one delivery charge is allowed per trip.');
  if (input.mode === 'delivery' && !policy.delivery) invalid('Room delivery is disabled.');
  for (const person of selected) {
    if (
      person.status !== 'served' &&
      person.orderId &&
      ['reset', 'confirmReset', 'request', 'decline', 'missed'].includes(action)
    )
      conflict('Review the existing delivery bill first.');
    const correctingDineInHistory =
      input.amendHistory &&
      person.mode === 'restaurant' &&
      !person.orderId &&
      ['reset', 'confirmReset', 'denyReset'].includes(action);
    if (person.status === 'served' && !correctingDineInHistory)
      conflict('Already served. Review delivery bills with Finance.');
    if (person.correction && !['confirmReset', 'denyReset'].includes(action))
      conflict('A second reviewer must resolve this correction first.');
    if (action === 'approve' || action === 'reject') {
      if ((person.requestedBy ?? person.by) === actor)
        throw new ForbiddenException('Another employee must review your request.');
      if (!reason || person.status !== 'pending' || !person.pending)
        invalid('Select a pending guest and give an approval reason.');
      person.decision = action === 'approve' ? 'approved' : 'rejected';
      person.pending = action === 'reject';
      person.status = action === 'approve' ? 'waiting' : 'declined';
    } else if (action === 'reset' && policy.corrections === 'approval') {
      if (!reason) throw new BadRequestException('Give a correction reason.');
      person.correction = { by: actor, at: audit.at, reason };
    } else if (action === 'denyReset') {
      if (!reason || !person.correction || person.correction.by === actor)
        throw new ForbiddenException('A different reviewer and reason are required.');
      delete person.correction;
    } else if (action === 'reset' || action === 'confirmReset') {
      if (action === 'confirmReset' && (!person.correction || person.correction.by === actor))
        throw new ForbiddenException('Another employee must approve this correction.');
      delete person.correction;
      delete person.runner;
      delete person.stage;
      delete person.instructions;
      if (person.pending) delete person.decision;
      if (!reason) invalid('Give a reason for reopening breakfast.');
      delete person.mode;
      delete person.meal;
      person.status = person.pending ? 'pending' : 'waiting';
    } else if (action === 'accept' || action === 'prepare') {
      if (
        person.status !== 'requested' ||
        (action === 'accept' ? !!person.stage : person.stage !== 'accepted')
      )
        conflict('Check the kitchen stage.');
      person.stage = action === 'accept' ? 'accepted' : 'preparing';
    } else if (action === 'claim' || action === 'fail') {
      if (person.status !== 'ready' || person.mode !== 'delivery')
        conflict('Select a ready room delivery.');
      if (action === 'claim') {
        if (person.runner) conflict('This trip has already been claimed.');
        person.stage = 'claimed';
        person.runner = actor;
      } else {
        if (!reason || person.runner !== actor)
          conflict('Only the assigned runner can record a failed trip with a reason.');
        person.stage = 'failed';
        delete person.runner;
      }
    } else if (action === 'ready') {
      if (policy.requirePreparation && person.stage !== 'preparing')
        conflict('Accept and start preparing first.');
      delete person.stage;
      if (person.status !== 'requested') conflict('Only requested meals can be marked ready.');
      person.status = 'ready';
    } else if (action === 'serve') {
      if (person.status !== 'ready' || !person.mode) conflict('Only ready meals can be served.');
      if (person.mode !== selected[0].mode) invalid('Select one collection method at a time.');
      if (
        person.mode === 'delivery' &&
        (policy.requireClaim || person.runner || person.stage === 'failed') &&
        person.runner !== actor
      )
        conflict('Claim this delivery first.');
      delete person.stage;
      delete person.runner;
      delete person.scheduled;
      person.status = 'served';
    } else {
      if (person.status !== 'waiting' && !(person.status === 'pending' && action !== 'request'))
        conflict('Refresh the register before making another request.');
      if (action === 'request') {
        if (!input.mode || !input.meal)
          invalid('Enter the breakfast selection and service method.');
        person.status = 'requested';
        person.mode = input.mode;
        person.meal = input.meal;
        person.instructions = input.instructions;
      } else person.status = action === 'decline' ? 'declined' : 'missed';
    }
    Object.assign(person, audit);
  }
  const booked = selected[0].orderId;
  if (
    action === 'serve' &&
    (selected.some((e) => e.orderId !== booked) ||
      (booked &&
        (extras(input) ||
          input.quantity ||
          people.filter((e) => e.orderId === booked).length !== slots.length)))
  )
    conflict('Select the whole delivery and use its existing bill.');
  const delivery =
    action === 'serve' && (selected[0].mode === 'delivery' || extras(input)) && !booked;
  if (delivery !== !!input.method)
    invalid('Select a payment method for chargeable breakfast services only.');
  return { people, delivery };
}
