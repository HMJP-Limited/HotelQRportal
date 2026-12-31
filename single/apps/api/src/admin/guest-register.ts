import { dashboard, validateChannel } from '../foundation/channel.js';
import { continuity, switchWriter } from '../foundation/pilot-continuity.js';
import { configureCalendar } from '../foundation/lodging-date.js';
import { supplyRows } from '../foundation/registration-gate.js';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import sharp from 'sharp';
import { PDFDocument, PDFName } from 'pdf-lib';
import { guestLabels, guestRights, type GuestRight, type GuestPage } from '@hotelqr/contracts';
import { lookup, permit, requireThat, current, save, type Ctx } from '../foundation/model.js';
import { liveRegister, policies, rule } from '../foundation/registration-gate.js';
import { bookings } from '../foundation/booking-lifecycle.js';
import type { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';

const uuid = z.string().uuid(),
  rev = z.number().int().nonnegative();
const ref = z
  .string()
  .trim()
  .regex(/^[a-zA-Z][\w./-]{1,63}$/);
const text = z
  .string()
  .trim()
  .max(160)
  .refine((x) => !/[\p{Cc}]/u.test(x));
const values = z.record(
  z.string().refine((k) => Object.hasOwn(guestLabels, k)),
  text,
);
const identity = {
  fields: values,
  immigrant: z.boolean(),
  assisted: z.boolean(),
  verified: z.literal(true),
  link: uuid.optional(),
};
const approval = { evidence: ref },
  scope = { booking: uuid },
  target = { ...scope, entry: uuid, version: rev, ...approval };
const request = {
  recipient: text,
  officer: ref,
  basis: ref,
  from: z.iso.date(),
  to: z.iso.date(),
  verified: z.literal(true),
};
const copy = { ...request, mode: z.enum(['Written list', 'Other disclosure']), approval: ref };
export const registerAction = z.discriminatedUnion('op', [
  z.strictObject({ ...scope, op: z.literal('list') }),
  z.strictObject({ ...scope, op: z.literal('search'), fields: values }),
  z.strictObject({
    ...scope,
    ...identity,
    ...approval,
    op: z.literal('add'),
    role: z.enum(['Lead', 'Companion']),
  }),
  z.strictObject({
    ...scope,
    ...approval,
    op: z.literal('visit'),
    name: text,
    idType: text,
    consent: ref,
    verified: z.literal(true),
  }),
  z.strictObject({ ...target, op: z.literal('exit') }),
  z.strictObject({ ...target, ...identity, op: z.literal('overnight'), chargeApproval: ref }),
  z.strictObject({ ...target, ...identity, op: z.literal('correct') }),
  z.strictObject({
    ...target,
    op: z.literal('resolve'),
    distinct: z.boolean(),
    link: uuid.optional(),
    fields: values,
  }),
  z.strictObject({ ...target, op: z.literal('hold'), held: z.boolean() }),
  z.strictObject({ ...target, op: z.literal('erase'), paper: rev.optional() }),
  z.strictObject({ ...target, op: z.literal('inspect'), ...request }),
  z.strictObject({
    ...target,
    op: z.literal('export'),
    ...copy,
    columns: z.array(z.enum(Object.keys(guestLabels) as [string, ...string[]])).min(1),
  }),
  z.strictObject({
    ...target,
    op: z.literal('upload'),
    location: text,
    form: ref,
    pages: z.array(z.string().min(8).max(5600000)).min(1).max(8),
    previous: rev,
  }),
  z.strictObject({ ...target, op: z.literal('read'), paper: rev }),
  z.strictObject({
    ...target,
    op: z.literal('review'),
    paper: rev,
    accepted: z.boolean(),
    legible: z.boolean(),
    signed: z.boolean(),
    matched: z.boolean(),
  }),
  z.strictObject({ ...target, op: z.literal('release'), paper: rev, ...copy }),
]);
export const configAction = z.strictObject({ revision: rev, reason: ref, value: z.unknown() });
export async function registerConfig(c: Ctx, page: GuestPage, x?: z.infer<typeof configAction>) {
  const { tx, p, who } = c;
  permit(Object.hasOwn(policies, page));
  const old = lookup(c, 'GuestPolicy', page),
    revision = old?.revision ?? 0;
  if (!x)
    return {
      revision,
      value: rule(c, page),
      ...(page === 'external-bookings' ? { channel: await dashboard(c) } : {}),
      ...(page === 'direct-booking'
        ? {
            web: await tx.$queryRaw`
       select b.reference,w.gateway_ref as gateway,w.payment,w.due,w.received,b.state,
       (select string_agg(m.kind||' '||m.state,', ' order by m.updated desc) from direct_messages m where m.property_id=w.property_id and m.booking=w.booking) as delivery
       from direct_web w join hotel_bookings b on b.property_id=w.property_id and b.id=w.booking
       where w.property_id=${p} order by (w.payment='Review') desc,w.created desc limit 100`,
          }
        : {}),
      ...(page === 'continuity' ? await continuity(c) : {}),
      ...(page === 'debtors'
        ? { staff: c.staff.filter((s) => !s.outlet).map((s) => ({ id: s.id, name: s.name })) }
        : {}),
      history: await tx.auditLog.findMany({
        where: { propertyId: p, targetType: 'GuestPolicy', targetId: page },
        select: { actorId: true, reason: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    };
  current(x.revision === revision);
  const result = policies[page].safeParse(x.value);
  requireThat(result.success, 'Check the approved rules, required values and effective date.');
  if (page === 'external-bookings') {
    const q = policies[page].parse(result.data),
      prev = rule(c, page);
    if (q.partnerCode !== prev.partnerCode || q.partnerHotel !== prev.partnerHotel) {
      requireThat(
        !q.enabled && !prev.enabled,
        'Disable sales before changing the partner. Save the new identifiers before rotating the key.',
      );
      await tx.$executeRaw`delete from channel_keys where property_id=${p}`;
    }
    await validateChannel(c, q);
  }
  if (page === 'direct-booking') {
    const q = policies[page].parse(result.data);
    if (q.enabled) {
      const list = (s: string) => s.split(',').map((x) => x.trim());
      requireThat(
        list(q.publicPlans).every((code) => lookup(c, 'Rate', code)),
        'Check the public rate codes.',
      );
      const rooms = await tx.room.findMany({
        where: { propertyId: p },
        select: { id: true, number: true },
      });
      requireThat(
        list(q.publicRooms).every((n) =>
          rooms.some((r) => r.number === n && lookup(c, 'RoomType', r.id)),
        ),
        'Check each approved room number and category.',
      );
      requireThat(
        c.currency === 'NGN' &&
          c.zone === 'Africa/Lagos' &&
          rule(c, 'continuity').writer === 'reception',
        'Activate approved reception inventory in Nigeria before enabling sales.',
      );
    }
  }
  if (page === 'continuity') await switchWriter(c, result.data, revision);
  if (page === 'night-audit-exceptions') {
    const [open] = await c.tx.$queryRaw<
      unknown[]
    >`select 1 from hotel_requests where property_id=${c.p} and kind in ('Night','NightCarry') and state in ('Pending','Endorsed') limit 1`;
    requireThat(!open, 'Resolve pending night reviews before changing exceptions.');
  }
  if (page === 'business-date' || page === 'night-audit')
    await configureCalendar(c, page, result.data);
  if (page === 'shifts') {
    const next = policies.shifts.parse(result.data);
    requireThat(!next.enabled || c.currency === 'NGN', 'Reception drawer control requires NGN.');
    requireThat(
      !c.controls.some(
        (x) => x.kind === 'ReceptionDrawer' && !['Accepted', 'Resolved'].includes(x.data.state),
      ),
      'Finish outstanding drawer handovers before changing shift rules.',
    );
  }
  if (page === 'supplies') {
    const rows = supplyRows(policies.supplies.parse(result.data).mappings);
    const [matches] = await tx.$queryRaw<
      { n: number }[]
    >`select count(*)::int n from jsonb_array_elements(${JSON.stringify(rows)}::jsonb) x where exists(select from stock_balances b join menu_items i on i.id=b."menuItemId" where b."propertyId"=${p} and i."propertyId"=${p} and i."stockTracked" and i.sku=x->>0 and b."locationKey"=x->>1)`;
    requireThat(matches.n === rows.length, 'Check tracked hotel SKUs and stock location keys.');
  }
  if (page === 'debtors') {
    const next = policies.debtors.parse(result.data);
    for (const company of next.profiles) {
      requireThat(
        company.approvers.every((id) => c.staff.some((s) => s.id === id && !s.outlet)),
        'Choose current property approvers.',
      );
      const [valid] = await tx.$queryRaw<
        { n: number }[]
      >`select count(distinct guest_id)::int n from guest_register where property_id=${p} and guest_id=any(${company.travellers}::text[])`;
      requireThat(
        valid.n === company.travellers.length,
        'Use unique registered guest IDs for this hotel.',
      );
    }
    const active = await tx.$queryRaw<
      { company: string; terms: unknown }[]
    >`select distinct company,terms from reception_credit where property_id=${p} and state in ('reserved','approved')`;
    for (const row of active)
      requireThat(
        next.enabled &&
          JSON.stringify(next.profiles.find((t) => t.code === row.company)) ===
            JSON.stringify(
              policies.debtors.parse({ enabled: true, profiles: [row.terms] }).profiles[0],
            ),
        'Release or invoice outstanding reservations before changing these terms.',
      );
  }
  if (page === 'arrival' && policies.arrival.parse(result.data).enabled)
    requireThat(liveRegister(c), 'Activate approved guest registration first.');
  if (page === 'registration') {
    requireThat(rule(c, 'privacy').days, 'Approve retention and lawful purpose first.');
    const next = policies.registration.parse(result.data);
    if (liveRegister(c) && (!next.active || next.effective > c.today)) {
      requireThat(
        !rule(c, 'arrival').enabled,
        'Suspend admission controls before disabling registration.',
      );
      const [pending] = await tx.$queryRaw<
        { id: string }[]
      >`select id from guest_register where property_id=${p} and departed is null limit 1`;
      requireThat(!pending, 'Reconcile active registrations before suspending the register.');
    }
  }
  await save(c, 'GuestPolicy', page, { json: JSON.stringify(result.data) }, randomUUID());
  await tx.auditLog.create({
    data: {
      propertyId: p,
      actorType: 'staff',
      actorId: who,
      action: 'guest.policy',
      targetType: 'GuestPolicy',
      targetId: page,
      reason: x.reason,
      before: rule(c, page),
      after: result.data,
    },
  });
  return { ok: true };
}
type Row = {
  id: string;
  guest_id: string;
  version: number;
  role: string;
  sealed: string;
  held: boolean;
  creator: string;
  candidates: string[];
  arrived: Date | null;
  departed: Date | null;
  retain_until: Date;
  charge_digest: string;
};
type Paper = {
  entry: string;
  version: number;
  author: string;
  recorded: Date;
  accepted: boolean | null;
  entry_version: number;
  retain_until: Date;
};
type Details = {
  fields: Record<string, string>;
  immigrant?: boolean;
  assisted?: boolean;
  verified: boolean;
  consent?: string;
  form?: string;
  jurisdiction?: string;
  chargeApproval?: string;
};
async function validatePage(page: string) {
  const bytes = Buffer.from(page, 'base64');
  requireThat(
    bytes.length <= 4194304 && bytes.toString('base64') === page,
    'Use a valid scan up to 4 MiB.',
  );
  try {
    if (bytes.subarray(0, 5).toString() === '%PDF-') {
      const pdf = await PDFDocument.load(bytes, { throwOnInvalidObject: true });
      if (pdf.getPageCount() < 1 || pdf.getPageCount() > 20) throw Error();
      for (const [, o] of pdf.context.enumerateIndirectObjects()) {
        const obj = 'dict' in o ? o.dict : o;
        if (obj && typeof obj === 'object' && 'has' in obj && typeof obj.has === 'function') {
          for (const key of [
            'A',
            'AA',
            'JS',
            'OpenAction',
            'EmbeddedFiles',
            'AcroForm',
            'Annots',
            'EF',
            'JavaScript',
            'RichMedia',
            'Launch',
          ])
            if (obj.has(PDFName.of(key))) throw Error();
        }
      }
      return 'application/pdf';
    }
    const image = sharp(bytes, { limitInputPixels: 16000000, failOn: 'warning' });
    const m = await image.metadata();
    if (!['jpeg', 'png'].includes(m.format) || m.width < 32 || m.height < 32 || (m.pages ?? 1) > 1)
      throw Error();
    await image.resize(100).toBuffer();
    return 'image/' + m.format;
  } catch {
    requireThat(false, 'Use a readable JPEG, PNG or static PDF without interactive content.');
  }
}
export async function register(
  c: Ctx,
  rights: { admin: boolean; tasks: string[] },
  crypto: PhoneEncryptionService,
  x: z.infer<typeof registerAction>,
) {
  const { p, tx, who } = c;
  const can = (k: GuestRight) => rights.admin || rights.tasks.includes('reception.register.' + k);
  permit(can('view'));
  const b = (await bookings(c)).find((y) => y.id === x.booking);
  permit(b);
  const r = rule(c, 'registration'),
    visitors = rule(c, 'visitors'),
    papers = rule(c, 'guest-forms'),
    privacy = rule(c, 'privacy');
  const revision = lookup(c, 'GuestPolicy', 'registration')?.revision ?? 0;
  const rows = await tx.$queryRaw<
    Row[]
  >`select * from guest_register where property_id=${p} and booking=${b.id} order by recorded,id`;
  const count = rows.filter((a) => ['Lead', 'Companion'].includes(a.role) && !a.departed).length;
  const expected = b.partySize ?? count;
  const decode = (row: { sealed: string }) => JSON.parse(crypto.decrypt(row.sealed)) as Details;
  const mask = (row: { sealed: string }) => decode(row).fields.name?.slice(0, 1) + '•••';
  const index = (k: string, v?: string) =>
    v ? crypto.blindIndex('register/' + p + '/' + k, v) : null;
  const matches = async (f: Record<string, string>, exclude?: string) => {
    const n = index('name', f.name),
      a = index('address', f.address),
      phone = index('phone', f.phone),
      passport = index('passport', f.passport);
    return tx.$queryRaw<{ guest_id: string; score: number; sealed: string }[]>`
 select distinct on (guest_id) guest_id,sealed,
 ((name_key=${n}) is true)::int+((address_key=${a}) is true)::int+((phone_key=${phone}) is true)::int+((passport_key=${passport}) is true)::int as score
 from guest_register where property_id=${p} and role in ('Lead','Companion') and id is distinct from ${exclude ?? null} and
 (name_key=${n} or phone_key=${phone} or passport_key=${passport})
 order by guest_id,score desc,recorded desc limit 51`;
  };
  async function log(id: string, extra: Record<string, string | number | boolean> = {}) {
    await tx.auditLog.create({
      data: {
        propertyId: p,
        actorType: 'staff',
        actorId: who,
        action: 'register.' + x.op,
        targetType: 'GuestRegister',
        targetId: id,
        reason: 'evidence' in x ? x.evidence : undefined,
        after: { booking: b!.id, room: b!.room, policy: revision, ...extra },
      },
    });
  }
  if (x.op === 'list') {
    const versions = await tx.$queryRaw<
      Paper[]
    >`select f.entry,f.version,f.recorded,f.accepted from guest_papers f join guest_register g on g.property_id=f.property_id and g.id=f.entry where g.property_id=${p} and g.booking=${b.id} and f.sealed<>'' order by f.version desc`;
    await log(b.id);
    return {
      active: liveRegister(c),
      required: r.required,
      idTypes: r.idTypes,
      uploads: papers.enabled,
      rights: (Object.keys(guestRights) as GuestRight[]).filter(can),
      count,
      expected,
      rows: rows.map((row) => ({
        id: row.id,
        guest: row.guest_id,
        label: mask(row),
        role: row.role,
        version: row.version,
        arrived: row.arrived,
        departed: row.departed,
        held: row.held,
        pending: !!row.candidates.length,
        papers: versions.filter((v) => v.entry === row.id),
      })),
    };
  }
  if (x.op === 'search') {
    permit(can('search'));
    requireThat(
      ['name', 'phone', 'passport'].some((k) => (x.fields[k]?.length ?? 0) >= 3),
      'Enter an exact name, phone or passport number.',
    );
    const found = await matches(x.fields);
    await log(b.id, { results: found.length });
    return {
      matches: found
        .slice(0, 50)
        .map((v) => ({ guest: v.guest_id, label: mask(v), confirmed: v.score >= 2 })),
    };
  }
  const entry = 'entry' in x ? rows.find((a) => a.id === x.entry) : undefined;
  if ('entry' in x) current(entry && entry.version === x.version);
  const id = entry?.id ?? randomUUID();
  if (x.op === 'visit' || x.op === 'add' || x.op === 'overnight' || x.op === 'correct') {
    const visit = x.op === 'visit';
    const role = visit
      ? 'Visitor'
      : x.op === 'add'
        ? x.role
        : x.op === 'overnight'
          ? 'Companion'
          : entry!.role;
    permit(can(visit ? 'visitor' : x.op === 'correct' ? 'correct' : 'write'));
    requireThat(
      liveRegister(c) && privacy.days,
      'Management must approve and activate the register first.',
    );
    requireThat(
      x.op === 'correct' || ['Confirmed', 'In house'].includes(b.state),
      'Select a confirmed booking or current stay.',
    );
    if (x.op === 'correct')
      requireThat(
        ['Lead', 'Companion'].includes(role) && !entry!.held,
        'Review the record and hold before correcting.',
      );
    const fields: Record<string, string> = visit ? { name: x.name, idType: x.idType } : x.fields;
    requireThat(
      fields.name && r.idTypes.includes(fields.idType),
      'Check the name and approved ID type.',
    );
    if (visit) {
      requireThat(
        visitors.enabled &&
          b.state === 'In house' &&
          rows.filter((a) => a.role === 'Visitor').length < visitors.max,
        'Check the resident and visitor limit.',
      );
    } else {
      for (const k of [
        'address',
        'occupation',
        ...r.required,
        ...(x.immigrant ? ['passport', 'nationality'] : []),
        ...(x.assisted ? ['assistant'] : []),
      ])
        requireThat(fields[k], 'Missing field: ' + k);
      if (fields.email) requireThat(z.email().safeParse(fields.email).success, 'Check email.');
      if (x.op !== 'correct') {
        const [room] = await tx.$queryRaw<
          { capacity: number }[]
        >`select capacity from booking_room_status where property_id=${p} and room=${b.room} and approved and maintenance is not true`;
        requireThat(
          room && count < room.capacity,
          'Recheck approved room capacity and maintenance.',
        );
        if (x.op === 'overnight') {
          requireThat(
            !rule(c, 'residence').enabled || count < (b.partySize ?? 0),
            'Approve the new party size first.',
          );
          permit(can('overnight') && visitors.overnight);
          requireThat(
            entry?.role === 'Visitor' &&
              !entry.held &&
              b.state === 'In house' &&
              fields.name &&
              entry.charge_digest === crypto.blindIndex('room-charge-guest-name', fields.name),
            'Verify the current visitor and approval.',
          );
        } else
          requireThat(
            !b.partySize || count < b.partySize,
            'Review party size and terms before adding occupants.',
          );
        if (role === 'Lead')
          requireThat(!rows.some((a) => a.role === 'Lead'), 'Lead already registered.');
      }
    }
    const found = visit ? [] : await matches(fields, entry?.id);
    requireThat(found.length <= 50, 'Narrow the guest match or refer to management.');
    if (x.op === 'overnight')
      requireThat(
        !found.length || !!x.link,
        'Review the matching profile before overnight conversion.',
      );
    const link = !visit ? x.link : undefined;
    if (link) {
      permit(can('search') && x.op !== 'correct');
      requireThat(
        found.some((y) => y.guest_id === link && y.score >= 2),
        'Confirm two matching attributes.',
      );
    }
    const guest = link || entry?.guest_id || randomUUID();
    requireThat(
      !rows.some((row) => row.id !== id && row.guest_id === guest),
      'This guest is already on the register.',
    );
    const candidates = link ? [] : found.filter((y) => y.guest_id !== guest).map((y) => y.guest_id);
    const details: Details = {
      fields,
      verified: true,
      form: r.form,
      jurisdiction: r.jurisdiction,
      ...(visit ? { consent: x.consent } : { immigrant: x.immigrant, assisted: x.assisted }),
      ...(x.op === 'overnight' ? { chargeApproval: x.chargeApproval } : {}),
    };
    const sealed = crypto.encrypt(JSON.stringify(details)),
      charge = crypto.blindIndex('room-charge-guest-name', fields.name);
    const version = (entry?.version ?? 0) + 1;
    const days = privacy.days;
    if (entry) {
      await tx.$executeRaw`update guest_register set role=${role},sealed=${sealed},version=${version},registration_version=${revision},name_key=${index('name', fields.name)},phone_key=${index('phone', fields.phone)},address_key=${index('address', fields.address)},passport_key=${index('passport', fields.passport)},charge_digest=${charge},guest_id=${guest},candidates=${candidates}::text[],arrived=case when ${x.op === 'overnight'} then now() else arrived end,retain_until=greatest(retain_until,now()+${days}::int*interval '1 day') where property_id=${p} and id=${id}`;
      if (role === 'Lead' && b.state === 'In house')
        await tx.roomStay.updateMany({
          where: { OR: [{ id: b.id }, { folioGroupId: b.id }], checkedOutAt: null },
          data: { guestNameDigest: charge },
        });
    } else {
      await tx.$executeRaw`insert into guest_register(property_id,id,booking,guest_id,room,role,registration_version,sealed,name_key,address_key,phone_key,passport_key,charge_digest,candidates,creator,retain_until,arrived)
 values(${p},${id},${b.id},${guest},${b.room},${role},${revision},${sealed},${index('name', fields.name)},${index('address', fields.address)},${index('phone', fields.phone)},${index('passport', fields.passport)},${charge},${candidates}::text[],${who},now()+${days}::int*interval '1 day',case when ${b.state === 'In house'} then now() end)`;
    }
    await tx.$executeRaw`insert into guest_revisions(property_id,entry,version,sealed,actor) values(${p},${id},${version},${sealed},${who})`;
    await log(id, { version, guest, role, review: !!candidates.length });
    return { id, version, review: !!candidates.length };
  }
  requireThat(entry, 'Select a current record.');
  if (x.op === 'exit') {
    permit(can('visitor'));
    current(entry.role === 'Visitor');
    await tx.$executeRaw`update guest_register set role='Exited',departed=now(),version=version+1 where property_id=${p} and id=${id}`;
  } else if (x.op === 'resolve') {
    permit(can('resolve') && entry.creator !== who && !entry.held);
    requireThat(entry.candidates.length, 'No duplicate to review.');
    const [latest] = await tx.$queryRaw<
      { actor: string }[]
    >`select actor from guest_revisions where property_id=${p} and entry=${id} order by version desc limit 1`;
    permit(latest.actor !== who);
    if (!x.distinct) {
      permit(can('search'));
      const actual = decode(entry).fields;
      const checked = Object.fromEntries(
        Object.entries(x.fields).filter(
          ([key, v]) => v && index(key, v) === index(key, actual[key]),
        ),
      );
      const found = await matches(checked, entry.id);
      requireThat(
        x.link &&
          entry.candidates.includes(x.link) &&
          found.some((y) => y.guest_id === x.link && y.score >= 2) &&
          !rows.some((y) => y.guest_id === x.link),
        'Verify both attributes and select an unlinked candidate.',
      );
    }
    await tx.$executeRaw`update guest_register set candidates='{}',guest_id=${x.distinct ? entry.guest_id : x.link!},version=version+1 where property_id=${p} and id=${id}`;
  } else if (x.op === 'hold') {
    permit(can('hold'));
    current(entry.held !== x.held);
    await tx.$executeRaw`update guest_register set held=${x.held},version=version+1 where property_id=${p} and id=${id}`;
  } else if (x.op === 'erase') {
    permit(can('erase') && !entry.held);
    const now = Date.now();
    requireThat(
      entry.departed || ['Cancelled', 'NoShow', 'No-show', 'Expired'].includes(b.state),
      'Active or future record.',
    );
    if (x.paper !== undefined) {
      const n =
        await tx.$executeRaw`update guest_papers set sealed='',digest=version::text where sealed<>'' and property_id=${p} and entry=${id} and version=${x.paper} and retain_until<=now()`;
      current(n === 1);
    } else {
      requireThat(entry.retain_until.getTime() <= now, 'The retention period has not expired.');
      const n =
        await tx.$executeRaw`delete from guest_register g where property_id=${p} and id=${id} and not exists(select from guest_papers where property_id=${p} and entry=${id} and retain_until>now())`;
      current(n === 1);
    }
  } else if (x.op === 'upload') {
    permit(can('upload') && papers.enabled);
    requireThat(x.location, 'Record original custody.');
    const [previous] = await tx.$queryRaw<
      { last: number; visible: number }[]
    >`select coalesce(max(version),0) as last,coalesce(max(version) filter(where sealed<>''),0) as visible from guest_papers where property_id=${p} and entry=${id}`;
    current(previous.visible === x.previous);
    requireThat(x.pages.join('').length <= 5600000, 'Maximum total size exceeded.');
    requireThat(
      x.pages.reduce((total, page) => total + Buffer.byteLength(page, 'base64'), 0) <= 4194304,
      'Maximum total size exceeded.',
    );
    const mime = [];
    for (const page of x.pages) mime.push(await validatePage(page));
    const sealed = crypto.encrypt(
      JSON.stringify({ pages: x.pages, location: x.location, form: x.form, mime }),
    );
    const digest = createHash('sha256').update(JSON.stringify(x.pages)).digest('hex');
    current(
      (await tx.$executeRaw`insert into guest_papers(property_id,entry,version,entry_version,sealed,digest,author,retain_until) values(${p},${id},${previous.last + 1},${entry.version},${sealed},${digest},${who},now()+${papers.days}::int*interval '1 day') on conflict do nothing`) ===
        1,
    );
  } else if (x.op === 'review') {
    permit(can('review'));
    requireThat(
      !x.accepted || (x.legible && x.signed && x.matched),
      'Check legibility, signature and guest match.',
    );
    current(
      (await tx.$executeRaw`update guest_papers set accepted=${x.accepted},reviewer=${who},reviewed=now() where property_id=${p} and entry=${id} and version=${x.paper} and sealed<>'' and accepted is null and (not ${papers.independent} or author<>${who})`) ===
        1,
    );
  } else {
    const disclosure = x.op === 'export' || x.op === 'release';
    permit(can(x.op));
    if (x.op !== 'read') {
      requireThat(
        x.from <= x.to && x.recipient && x.verified,
        'Verify authority, scope and dates.',
      );
      const day = (entry.arrived ?? new Date(b.arrival + 'T12:00Z')).toLocaleDateString('sv-SE', {
        timeZone: c.zone,
      });
      requireThat(day >= x.from && day <= x.to, 'Arrival outside authorised period.');
      if (disclosure) {
        const rules = rule(c, 'authority-requests');
        permit(rules.copies && rules.recipients.includes(x.recipient));
      }
    }
    await log(id, {
      version: entry.version,
      ...('paper' in x ? { paper: x.paper } : {}),
      ...(x.op === 'read'
        ? {}
        : {
            basis: x.basis,
            officer: x.officer,
            from: x.from,
            to: x.to,
            recipient: crypto.blindIndex('recipient/' + p, x.recipient),
          }),
      ...(disclosure
        ? {
            mode: x.mode,
            approval: x.approval,
            ...(x.op === 'export' ? { columns: x.columns.join(',') } : {}),
          }
        : {}),
    });
    if (x.op === 'read' || x.op === 'release') {
      const [file] = await tx.$queryRaw<
        { sealed: string }[]
      >`select sealed from guest_papers where sealed<>'' and property_id=${p} and entry=${id} and version=${x.paper} and (${x.op === 'read'} or accepted is true)`;
      requireThat(file, 'No permitted form version.');
      const scan = JSON.parse(crypto.decrypt(file.sealed));
      return { file: x.op === 'release' ? { pages: scan.pages, mime: scan.mime } : scan };
    }
    const d = decode(entry);
    const fields =
      x.op === 'export'
        ? Object.fromEntries(x.columns.map((k) => [k, d.fields[k] || '']))
        : d.fields;
    return {
      details: {
        ...(!disclosure ? d : {}),
        fields,
        arrival: entry.arrived,
        departure: entry.departed,
        plannedDeparture: b.departure,
        reference: b.reference,
        version: entry.version,
      },
    };
  }
  await log(id, {
    version: entry.version,
    ...(x.op === 'resolve' ? { distinct: x.distinct, guest: x.link ?? entry.guest_id } : {}),
    ...(x.op === 'upload' ? { pages: x.pages.length } : {}),
    ...('paper' in x && x.paper ? { paper: x.paper } : {}),
    ...(x.op === 'hold' ? { held: x.held } : {}),
    ...(x.op === 'review' ? { accepted: x.accepted } : {}),
  });
  return { ok: true };
}
