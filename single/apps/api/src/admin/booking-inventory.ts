import { executive } from '../auth/business-policy.js';
import { createHash, randomUUID } from 'node:crypto';
import {
  Controller,
  UseGuards,
  Get,
  Post,
  Param,
  Headers,
  Header,
  Body,
  ParseUUIDPipe,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { AuthService } from '../auth/auth.service.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { assertGrantOwner, myTasks } from '../staff/tasks.js';
import { lock } from '../foundation/finance.js';
import { lockRooms } from '../foundation/availability.js';
import { current, permit, requireThat, type Tx } from '../foundation/model.js';

const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9_-]{0,19}$/);
const limit = z.number().int().min(1).max(100);
const text = z.string().trim().max(80);
const roomInput = z.strictObject({
  legacy: text.min(1),
  number: text.min(1).max(32),
  floor: text.min(1).max(64),
  wing: text,
  section: text,
  category: code,
  capacity: limit,
});
const rows = z.array(roomInput).min(1).max(200);
const selection = z
  .array(z.strictObject({ id: z.string().uuid(), version: z.number().int().positive() }))
  .min(1)
  .max(200);
const reason = z.string().trim().min(5).max(300);
export const inventoryInput = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('preview'), rows }),
  z.strictObject({ action: z.literal('import'), rows, token: z.string().length(64), reason }),
  z.strictObject({
    action: z.literal('category'),
    code,
    label: text.min(1),
    capacity: limit,
    adults: limit,
    children: z.number().int().min(0).max(100),
    beds: z.number().int().min(0).max(100),
    amenities: z.string().trim().max(300),
    reason,
  }),
  z.strictObject({ action: z.enum(['verify', 'activate', 'retire']), selection, reason }),
  z.strictObject({
    action: z.literal('window'),
    checkin: z.iso.time({ precision: -1 }).optional(),
    checkout: z.iso.time({ precision: -1 }).optional(),
    turnover: z.number().int().min(0).max(1440).optional(),
    selection,
    from: z.iso.date().nullable(),
    until: z.iso.date().nullable(),
    horizon: z.number().int().min(1).max(36500),
    buffer: z.number().int().min(0).max(30),
    reason,
  }),
  z.strictObject({
    action: z.literal('block'),
    selection,
    starts: z.iso.date(),
    ends: z.iso.date().nullable(),
    reason,
  }),
  z.strictObject({ action: z.literal('clear'), selection, restriction: z.string().uuid(), reason }),
]);
type Input = z.infer<typeof inventoryInput>;
type Room = {
  from: string | null;
  until: string | null;
  checkin: string;
  checkout: string;
  turnover: number;
  expected: string | null;
  overdue: boolean;
  horizon: number;
  buffer: number;
  id: string;
  number: string;
  floor: string | null;
  wing: string | null;
  section: string | null;
  legacy: string | null;
  category: string | null;
  capacity: number | null;
  version: number;
  verified: boolean;
  active: boolean;
  retired: boolean;
  occupied: boolean;
  departure: string | null;
  cleaning: string;
  workVersion: number;
  inspected: string | null;
  maintenance: boolean;
  today: string;
  promised: boolean;
  restricted: boolean;
  rate: boolean;
  oldType: string | null;
  oldCapacity: string | null;
};
type Category = {
  code: string;
  label: string;
  capacity: number;
  adults: number;
  children: number;
  beds: number;
  amenities: string;
};
type Restriction = {
  id: string;
  room: string;
  starts: string;
  ends: string | null;
  reason: string;
  workVersion: number;
};

async function rights(tx: Tx, p: string, user: StaffUserData) {
  permit(!user.lockedStation);
  if (executive(user, p))
    return { view: true, edit: true, verify: true, activate: true, block: true };
  if (user.roles.some((r) => r.propertyId === p && r.role === 'group_admin' && !r.outletId)) {
    await assertGrantOwner(tx, user, p);
    return { view: true, edit: true, verify: true, activate: true, block: true };
  }
  permit(
    !!(await tx.user.findFirst({ where: { id: user.id, status: 'active' }, select: { id: true } })),
  );
  const grants = (await myTasks(tx, user))
    .filter((g) => g.propertyId === p && !g.outletId)
    .flatMap((g) => g.tasks);
  permit(grants.includes('booking.view'));
  return {
    view: true,
    edit: grants.includes('booking.edit'),
    verify: grants.includes('booking.verify'),
    activate: grants.includes('booking.activate'),
    block: grants.includes('booking.block'),
  };
}

async function rooms(tx: Tx, p: string) {
  return tx.$queryRaw<Room[]>`
 select to_char(v.arrival_time,'HH24:MI') as checkin,to_char(v.departure_time,'HH24:MI') as checkout,v.turnover_minutes as turnover,
 to_char(v.expected_at at time zone p."timeZone",'YYYY-MM-DD HH24:MI') as expected,coalesce(v.expected_at<=statement_timestamp(),false) as overdue,
 v.sale_from::text as "from",v.sale_until::text as "until",v.horizon,v.buffer_days as buffer,v.room as id,v.number,v.floor,v.wing,v.section,v.legacy_id as legacy,v.category,v.capacity,v.version,
 v.verified_by is not null as verified,coalesce(v.approved,false) as active,coalesce(v.retired,false) as retired,
 v.occupied,v.departure::text,v.cleaning,v.work_version as "workVersion",v.inspected::text,
 coalesce(v.maintenance,false) as maintenance,v.today::text,
 t.data->>'type' as "oldType",t.data->>'capacity' as "oldCapacity",
 exists(select 1 from hotel_controls a where a.property_id=v.property_id and a.kind='Rate'
   and a.data->>'type'=v.category and a.data->>'end'>=greatest(v.sale_from,v.today)::text
   and a.data->>'start'<=least(v.today+v.horizon,v.sale_until-1)::text
   and coalesce(v.sale_from,v.today)<=v.today+v.horizon and (v.sale_until is null or v.sale_until>v.today)) as rate,
 exists(select 1 from booking_restrictions m where m.room=v.room and m.cleared is null and m.starts<=v.today) as restricted,
 exists(select 1 from hotel_bookings b where b.property_id=v.property_id and b.room=v.room and b.departure>v.today
   and (b.state='Confirmed' or (b.state='Held' and b.expires>statement_timestamp()))
   and not exists(select 1 from desk_current_segments s where s.id=b.id and s."roomId"=b.room and s."checkedOutAt" is not null)) as promised
 from booking_room_status v join properties p on p.id=v.property_id left join hotel_controls t on t.property_id=v.property_id and t.kind='RoomType' and t.code=v.room
 where v.property_id=${p} order by v.number`;
}
async function categories(tx: Tx, p: string) {
  return tx.$queryRaw<
    Category[]
  >`select code,label,capacity,adults,children,beds,amenities from booking_categories where property_id=${p} order by code`;
}
async function restrictions(tx: Tx, p: string) {
  return tx.$queryRaw<
    Restriction[]
  >`select id,room,starts::text,ends::text,reason,work_version as "workVersion" from booking_restrictions where property_id=${p} and cleared is null order by starts,id`;
}
export async function inventorySnapshot(tx: Tx, p: string, user: StaffUserData) {
  const access = await rights(tx, p, user);
  return {
    access,
    rooms: await rooms(tx, p),
    categories: await categories(tx, p),
    restrictions: await restrictions(tx, p),
    history: await tx.auditLog.findMany({
      where: { propertyId: p, targetType: 'BookingInventory' },
      orderBy: { createdAt: 'desc' },
      take: 40,
      select: { createdAt: true, action: true, reason: true, actorId: true, targetId: true },
    }),
  };
}

function planImport(p: string, inputs: z.infer<typeof rows>, list: Room[], types: Category[]) {
  const seen = new Set<string>();
  const planned = inputs.map((row, index) => {
    const key = row.number.toUpperCase();
    const existing = list.filter((r) => r.number.trim().toUpperCase() === key);
    const mapped = list.find((r) => r.legacy === row.legacy);
    const old = mapped ?? existing[0];
    const type = types.find((t) => t.code === row.category);
    const same =
      old &&
      old.number === row.number &&
      old.floor === row.floor &&
      (old.wing ?? '') === row.wing &&
      (old.section ?? '') === row.section &&
      old.category === row.category &&
      old.capacity === row.capacity &&
      old.legacy === row.legacy;
    const error =
      seen.has('n' + key) || seen.has('l' + row.legacy)
        ? 'Duplicate number or legacy ID'
        : existing.length > 1 ||
            (existing.length && existing[0] !== old) ||
            (old?.legacy && old.legacy !== row.legacy)
          ? 'Conflicting room mapping'
          : !type || row.capacity > type.capacity
            ? 'Unknown category or capacity above limit'
            : !same &&
                old &&
                (old.occupied || old.promised) &&
                (old.legacy ||
                  old.number !== row.number ||
                  old.oldType !== row.category ||
                  Number(old.oldCapacity) !== row.capacity)
              ? 'Resolve live stay or reservations first'
              : null;
    seen.add('n' + key);
    seen.add('l' + row.legacy);
    return {
      line: index + 1,
      row,
      old,
      action: same ? 'Unchanged' : old ? 'Update' : 'Create',
      error,
    };
  });
  const token = createHash('sha256')
    .update(JSON.stringify([p, planned, types]))
    .digest('hex');
  return { token, planned };
}

async function audit(
  tx: Tx,
  p: string,
  user: StaffUserData,
  input: Exclude<Input, { action: 'preview' }>,
  id: string,
  before: object,
  after: object,
) {
  await tx.auditLog.create({
    data: {
      propertyId: p,
      actorType: 'staff',
      actorId: user.id,
      targetType: 'BookingInventory',
      targetId: id,
      action: 'booking.inventory.' + input.action,
      reason: input.reason,
      before: JSON.parse(JSON.stringify(before)),
      after: JSON.parse(JSON.stringify(after)),
    },
  });
}

export async function inventoryAction(tx: Tx, p: string, user: StaffUserData, input: Input) {
  await lock(tx, p);
  const access = await rights(tx, p, user);
  const permission =
    input.action === 'verify'
      ? 'verify'
      : input.action === 'activate' || input.action === 'retire'
        ? 'activate'
        : input.action === 'block' || input.action === 'clear'
          ? 'block'
          : 'edit';
  permit(access[permission]);
  if (input.action === 'category') {
    const { code, label, capacity, adults, children, beds, amenities } = input;
    requireThat(
      adults <= capacity &&
        children <= capacity &&
        adults + children >= capacity &&
        beds <= capacity,
      'Check adult, child and extra bed limits.',
    );
    const old = (await categories(tx, p)).find((t) => t.code === code);
    if (old) {
      const [used] =
        (await tx.$queryRaw`select 1 from booking_inventory where property_id=${p} and category=${code} limit 1`) as unknown[];
      requireThat(
        !used,
        'Create a new category code to revise a category already assigned to rooms.',
      );
    }
    await tx.$executeRaw`insert into booking_categories(property_id,code,label,capacity,adults,children,beds,amenities)
   values(${p},${code},${label},${capacity},${adults},${children},${beds},${amenities})
   on conflict(property_id,code) do update set label=excluded.label,capacity=excluded.capacity,adults=excluded.adults,children=excluded.children,beds=excluded.beds,amenities=excluded.amenities`;
    await audit(tx, p, user, input, code, old ?? {}, input);
    return { count: 1 };
  }
  if (input.action === 'preview' || input.action === 'import') {
    if (input.action === 'import')
      await tx.$queryRaw`select id from rooms where "propertyId"=${p} order by id for update`;
    const { token, planned } = planImport(
      p,
      input.rows,
      await rooms(tx, p),
      await categories(tx, p),
    );
    if (input.action === 'preview')
      return {
        token,
        preview: planned.map(({ line, row, action, error, old }) => ({
          line,
          number: row.number,
          previous: old?.number,
          action,
          error,
        })),
      };
    current(token === input.token);
    requireThat(!planned.some((r) => r.error), 'Correct rejected rows and preview again.');
    let count = 0;
    for (const { old, row, action } of planned) {
      if (action === 'Unchanged') continue;
      const fields = {
        number: row.number,
        floor: row.floor,
        wing: row.wing || null,
        section: row.section || null,
      };
      const r = old
        ? await tx.room.update({ where: { id: old.id }, data: fields })
        : await tx.room.create({ data: { propertyId: p, ...fields } });
      await tx.$executeRaw`insert into booking_inventory(property_id,room,legacy_id,category,capacity)
     values(${p},${r.id},${row.legacy},${row.category},${row.capacity})
     on conflict(room) do update set category=excluded.category,capacity=excluded.capacity,version=booking_inventory.version+1,verified_by=null,approved_by=null`;
      const data = JSON.stringify({
        room: r.id,
        type: row.category,
        capacity: String(row.capacity),
      });
      await tx.$executeRaw`insert into hotel_controls(property_id,id,kind,code,data,author)
     values(${p},${randomUUID()},'RoomType',${r.id},${data}::jsonb,${user.id})
     on conflict(property_id,kind,code) do update set data=excluded.data,author=excluded.author,revision=hotel_controls.revision+1,updated=now()`;
      await audit(tx, p, user, input, r.id, old ?? {}, row);
      count++;
    }
    return { count };
  }
  const ids = input.selection.map((r) => r.id);
  requireThat(new Set(ids).size === ids.length, 'Duplicate room selection');
  await lockRooms({ tx, p }, ids);
  const list = await rooms(tx, p);
  for (const selected of input.selection) {
    const r = list.find((x) => x.id === selected.id);
    current(r && r.version === selected.version);
    requireThat(r?.legacy, 'Import and classify the room first.');
    if (input.action === 'verify') {
      requireThat(
        !r.active &&
          !r.verified &&
          r.floor &&
          r.oldType === r.category &&
          Number(r.oldCapacity) === r.capacity,
        'Check the classification and location first.',
      );
      await tx.$executeRaw`update booking_inventory set verified_by=${user.id},retired=false where room=${r.id}`;
    } else if (input.action === 'activate') {
      requireThat(
        r.verified &&
          !r.retired &&
          !r.active &&
          r.rate &&
          !r.maintenance &&
          !r.restricted &&
          !r.occupied &&
          r.cleaning === 'Released',
        'Activation requires verification, a rate, vacancy, inspection and no current block.',
      );
      await tx.$executeRaw`update booking_inventory set approved_by=${user.id} where room=${r.id}`;
    } else if (input.action === 'retire') {
      requireThat(
        !r.occupied && !r.promised && !r.retired,
        'Resolve occupancy and outstanding bookings before retirement.',
      );
      await tx.$executeRaw`update booking_inventory set approved_by=null,verified_by=null,retired=true where room=${r.id}`;
    } else if (input.action === 'window') {
      const checkin = input.checkin ?? r.checkin,
        checkout = input.checkout ?? r.checkout;
      requireThat(checkout <= checkin, 'Departure time must be no later than arrival time.');
      requireThat(
        !r.promised &&
          !r.occupied &&
          (!input.until ||
            (input.until >= (input.from ?? r.today) &&
              input.until > r.today &&
              input.until !== input.from)),
        'Check sale dates and resolve stays or bookings first.',
      );
      await tx.$executeRaw`update booking_inventory set sale_from=${input.from}::date,sale_until=${input.until}::date,horizon=${input.horizon},buffer_days=${input.buffer},arrival_time=${checkin}::time,departure_time=${checkout}::time,turnover_minutes=${input.turnover ?? r.turnover},approved_by=null where room=${r.id}`;
    } else if (input.action === 'block') {
      requireThat(
        input.starts >= r.today && (!input.ends || input.ends > input.starts),
        'Choose valid dates. End date is exclusive.',
      );
      requireThat(
        !r.occupied ||
          (r.departure &&
            r.departure >= r.today &&
            !r.overdue &&
            (r.expected
              ? r.expected <= input.starts + ' 00:00'
              : r.departure + ' ' + r.checkout <= input.starts + ' 00:00') &&
            input.starts > r.today),
        'Resolve active occupancy before blocking.',
      );
      const [conflict] = await tx.$queryRaw<
        unknown[]
      >`select 1 from hotel_bookings b where b.room=${r.id} and b.property_id=${p}
       and (b.state='Confirmed' or (b.state='Held' and b.expires>statement_timestamp()))
       and b.departure+${r.checkout}::time>${input.starts}::date and (${input.ends}::date is null or b.arrival<${input.ends}::date)
       and not exists(select 1 from desk_current_segments s where s.id=b.id and s."checkedOutAt" is not null) limit 1`;
      requireThat(!conflict, 'This repair would displace a reservation.');
      await tx.$executeRaw`insert into booking_restrictions(id,property_id,room,starts,ends,reason,work_version)
       values(${randomUUID()},${p},${r.id},${input.starts}::date,${input.ends}::date,${input.reason},${r.workVersion})`;
    } else if (input.action === 'clear') {
      const restriction = (await restrictions(tx, p)).find(
        (x) => x.room === r.id && x.id === input.restriction,
      );
      requireThat(restriction, 'Select an open restriction.');
      const [managed] = await tx.$queryRaw<
        unknown[]
      >`select 1 from hotel_controls where property_id=${p} and kind='RepairOrder' and code=${restriction.id}`;
      requireThat(
        !managed,
        'Use Clear verified repair in Hotel controls after verification and inspection.',
      );
      requireThat(
        restriction.starts > r.today ||
          (r.cleaning === 'Released' &&
            r.workVersion > restriction.workVersion &&
            r.inspected &&
            r.inspected >= restriction.starts),
        'An independent inspection after the block began is required.',
      );
      await tx.$executeRaw`update booking_restrictions set cleared=now() where id=${restriction.id}`;
    }
    await tx.$executeRaw`update booking_inventory set version=version+1 where room=${r.id}`;
    await audit(tx, p, user, input, r.id, r, input);
  }
  return { count: ids.length };
}

@Controller('api/v1/admin/booking-inventory/:propertyId')
@UseGuards(JwtAuthGuard)
export class BookingInventoryController {
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
  ) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  show(@CurrentUser() user: StaffUserData, @Param('propertyId', ParseUUIDPipe) p: string) {
    return this.db.$transaction((tx) => inventorySnapshot(tx, p, user), {
      isolationLevel: 'RepeatableRead',
    });
  }
  @Post()
  change(
    @CurrentUser() user: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(inventoryInput)) input: Input,
    @Headers('x-step-up-token') step?: string,
  ) {
    if (input.action !== 'preview' && !this.auth.verifyStepUp(step, user.id))
      throw new ForbiddenException({
        error: {
          code: 'STEP_UP_REQUIRED',
          message: 'Verify your identity to change the room register.',
        },
      });
    return this.db.$transaction((tx) => inventoryAction(tx, p, user, input), { timeout: 30000 });
  }
}
