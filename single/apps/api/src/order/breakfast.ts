import type { Rights } from './breakfast-access.js';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { z } from 'zod';

const method = z.enum(['manual_pos', 'manual_transfer']);
const status = z.enum(['pending', 'waiting', 'declined', 'requested', 'ready', 'served', 'missed']);
const mode = z.enum(['restaurant', 'delivery']);
const ref = z.string().trim().min(1).max(48);
const entry = z.object({
  guest: ref,
  pending: z.boolean().optional(),
  status,
  mode: mode.optional(),
  meal: z.string().max(120).optional(),
  orderId: z.string().optional(),
  by: z.string(),
  at: z.string(),
  stay: z.string().nullable(),
});
export const entries = z.array(entry).max(12);
export type Entry = z.infer<typeof entry>;
export const breakfastInput = z
  .object({
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    roomId: z.string().uuid(),
    revision: z.int().nonnegative(),
    requestId: z.string().uuid(),
    action: z.enum([
      'register',
      'add',
      'approve',
      'vacant',
      'request',
      'ready',
      'serve',
      'decline',
      'missed',
      'reset',
    ]),
    guests: z.array(ref).min(1).max(12).optional(),
    slots: z.array(z.int().min(0).max(11)).min(1).max(12).optional(),
    mode: mode.optional(),
    meal: z.string().trim().max(120).optional(),
    reason: z.string().trim().min(3).max(160).optional(),
    method: method.optional(),
    quantity: z.int().min(1).max(12).optional(),
  })
  .strict();
export type Change = z.infer<typeof breakfastInput>;
export const deliveryMinor = 100000;
export function changeBreakfast(
  previous: Entry[] | undefined,
  input: Change,
  rights: Rights,
  actor: string,
  stay: string | null,
  now: Date,
): { people: Entry[]; delivery: boolean } {
  const { action, guests, slots, reason } = input;
  if (input.quantity !== undefined && action !== 'serve')
    throw new BadRequestException('Quantity applies only to delivery.');
  const audit = { by: actor, at: now.toISOString(), stay };
  const people = previous?.map((p) => ({ ...p })) ?? [];
  const conflict = (why: string): never => {
    throw new ConflictException(why);
  };
  const invalid = (why: string): never => {
    throw new BadRequestException(why);
  };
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
    if (guests.length > 1 && (!rights.approve || !reason))
      throw new ForbiddenException(
        'A supervisor must approve extra complimentary servings with a reason.',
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
    people.push({ ...audit, guest: guests[0], pending: true, status: 'pending' });
    return { people, delivery: false };
  }
  if (!slots || slots.length !== new Set(slots).size || slots.some((i) => !people[i]))
    throw new BadRequestException('Select a registered guest.');
  const selected = slots.map((i) => people[i]);
  if (selected.some((p) => p.stay !== stay))
    conflict('Occupancy changed. Ask reception to review this room.');
  const required =
    action === 'ready'
      ? 'prepare'
      : action === 'approve'
        ? 'approve'
        : action === 'reset'
          ? 'correct'
          : action === 'serve' && selected[0].mode === 'delivery'
            ? 'delivery'
            : 'requests';
  if (!rights[required]) throw new ForbiddenException();
  if (
    input.quantity !== undefined &&
    (selected[0].mode !== 'delivery' || input.quantity > selected.length)
  )
    invalid('Choose one charge up to the number of guests on this delivery.');
  for (const person of selected) {
    if (person.status === 'served') conflict('Already served. Contact Finance for corrections.');
    if (action === 'approve') {
      if (!reason || person.status !== 'pending' || !person.pending)
        invalid('Select a pending guest and give an approval reason.');
      delete person.pending;
      person.status = 'waiting';
    } else if (action === 'reset') {
      if (!reason) invalid('Give a reason for reopening breakfast.');
      delete person.mode;
      delete person.meal;
      person.status = person.pending ? 'pending' : 'waiting';
    } else if (action === 'ready') {
      if (person.status !== 'requested') conflict('Only requested meals can be marked ready.');
      person.status = 'ready';
    } else if (action === 'serve') {
      if (person.status !== 'ready' || !person.mode) conflict('Only ready meals can be served.');
      if (person.mode !== selected[0].mode) invalid('Select one collection method at a time.');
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
      } else person.status = action === 'decline' ? 'declined' : 'missed';
    }
    Object.assign(person, audit);
  }
  const delivery = action === 'serve' && selected[0].mode === 'delivery';
  if (delivery !== !!input.method)
    invalid('Select the payment method only when confirming delivery.');
  return { people, delivery };
}
