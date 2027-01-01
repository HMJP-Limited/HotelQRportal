import { dayOffset, requireThat, type Data, type Member, type Tx } from './model.js';
import type { Entry } from './pay-engine.js';
import { exitRoles } from './lifecycle.js';

const normalize = (text: string | null | undefined) => text?.trim().toUpperCase() ?? '';
type FileRow = Entry & { decision: string | null };

// Project only the attributes needed by HR. No contacts, login secrets or pay rates.
export async function directoryChecks(
  tx: Tx,
  p: string,
  staff: Member[],
  all: FileRow[],
  now: string,
) {
  const today = now.slice(0, 10);
  const users = await tx.$queryRaw<
    {
      id: string;
      name: string;
      number: string | null;
      department: string | null;
      title: string | null;
      phone: boolean;
      status: string;
      expires: string | null;
      windows: number;
      long: number;
      cross: boolean;
      restricted: boolean;
    }[]
  >`
 select u.id,u.name,u."employeeNumber" as number,u.department,u."jobTitle" as title,
 coalesce(u."staffPhoneEnc",'')<>'' as phone,u.status,
 (select max(t."expiresAt") at time zone 'UTC' at time zone h."timeZone" from staff_credential_tokens t where t."userId"=u.id and t.purpose='invite' and t."consumedAt" is null and t."revokedAt" is null)::text as expires,
 w.windows,w.long,
 exists(select 1 from role_assignments r where r."userId"=u.id and r."propertyId"<>${p}) as cross,
 exists(select 1 from role_assignments r where r."userId"=u.id and r."propertyId"=${p} and not (r.role=any(${exitRoles}::text[]))) as restricted
 from users u join properties h on h.id=u."propertyId"
 cross join lateral (select count(*)::int as windows,count(*)filter(where s."endsAt"-s."startsAt">interval '24 hours')::int as long
 from staff_shifts s where s."propertyId"=${p} and s."userId"=u.id and s.status='scheduled' and s."startsAt">=timezone('UTC',now())-interval '30 days' and s."startsAt"<=timezone('UTC',now())) w
 where u."propertyId"=${p} and not u."isTestAccount" and u.status in ('active','invited') order by u.name,u.id`;
  const active = users.filter((u) => u.status === 'active');
  const directory = new Map(active.map((u) => [u.id, u]));
  const files = all.filter((x) => x.kind === 'Employee' && x.decision !== 'Declined');
  const shifts: Data[] = [],
    identity: Data[] = [],
    access: Data[] = [];
  for (const u of active) {
    const matches = files.filter((e) => e.fields.login === u.id);
    const e = matches[0],
      number = normalize(u.number),
      roles = staff.filter((a) => a.id === u.id);
    const flags: string[] = [];
    if (!number) flags.push('Missing directory number');
    if (number && users.some((x) => x.id !== u.id && normalize(x.number) === number))
      flags.push('Duplicate number');
    if (!roles.length) flags.push('No operational role');
    if (!e) {
      const exception = all.find(
        (r) =>
          r.kind === 'StaffExclusion' &&
          r.decision === 'Approved' &&
          r.fields.login === u.id &&
          r.fields.verifiedThrough >= today,
      );
      flags.push(
        exception ? 'Exclusion through ' + exception.fields.verifiedThrough : 'No employee file',
      );
    }
    if (matches.length > 1 || (number && e && number !== e.fields.number))
      flags.push('Identity mismatch');
    if (e && !e.decision) flags.push('Awaiting file approval');
    if (!u.department || !u.title || !u.phone) flags.push('Check title, department or phone');
    if (active.some((x) => x.id !== u.id && normalize(x.name) === normalize(u.name)))
      flags.push('Same name');
    identity.push({
      account: u.name,
      number: number || 'Missing',
      employee: e?.fields.number || 'Unlinked',
      department: u.department || 'Missing',
      title: u.title || 'Missing',
      roles: String(roles.length),
      action: flags.join(' · ') || 'Matched',
    });
    if (u.windows)
      shifts.push({
        account: u.name,
        number: number || 'Missing',
        windows: String(u.windows),
        over24h: String(u.long),
        action: !number || !e ? 'Confirm identity first' : 'Verify actual start, end and breaks',
      });
    const end = all.find(
      (x) => x.kind === 'Exit' && x.decision === 'Approved' && e && x.fields.employee === e.id,
    );
    access.push({
      account: u.name,
      number: number || 'Missing',
      lastPaid: end?.fields.day ?? '—',
      route:
        u.cross || u.restricted || !roles.length
          ? 'Administrator review'
          : 'Guided exit after last paid day',
      action:
        end && end.fields.day < today
          ? 'Urgent · access still active'
          : !e
            ? 'Link employee before exit'
            : 'Check on separation',
    });
  }
  const invites = users
    .filter((x) => x.status === 'invited')
    .map((x) => ({
      account: x.name,
      number: x.number || 'Unassigned',
      expiry: x.expires?.slice(0, 16) ?? 'No open link',
      action: !x.expires
        ? 'Check or reissue invitation'
        : x.expires.slice(0, 16).replace(' ', 'T') <= now
          ? 'Expired · check recipient before reissue'
          : 'Verify recipient and exact expiry in staff access',
    }));
  return { directory, identity, shifts, access, invites };
}

export async function checkNumber(tx: Tx, p: string, v: Data) {
  const match = await tx.$queryRaw<
    { id: string; employeeNumber: string | null; isTestAccount: boolean; status: string }[]
  >`
 select id,"employeeNumber","isTestAccount",status from users where "propertyId"=${p}
 and (id=${v.login || ''} or upper(trim("employeeNumber"))=${v.number})`;
  requireThat(
    !match.some((u) => u.id !== v.login && normalize(u.employeeNumber) === v.number),
    'Staff number already belongs to a different directory account',
  );
  if (v.login) {
    const user = match.find((u) => u.id === v.login);
    requireThat(
      user &&
        user.status === 'active' &&
        !user.isTestAccount &&
        (!normalize(user.employeeNumber) || normalize(user.employeeNumber) === v.number),
      'Confirm active local account and matching staff number',
    );
    return user;
  }
}
export async function publishNumber(
  tx: Tx,
  p: string,
  v: Data,
  rows: Entry[],
  who: string,
  apply: boolean,
) {
  const e = rows.find((r) => r.id === v.employee && r.kind === 'Employee');
  requireThat(
    e?.fields.login &&
      e.fields.number === v.number &&
      !rows.some((r) => r.kind === 'Exit' && r.fields.employee === v.employee),
    'Select a linked employee and confirm the approved staff number',
  );
  const user = await checkNumber(tx, p, e.fields);
  requireThat(
    user && !normalize(user.employeeNumber),
    'Only missing directory numbers can be filled',
  );
  if (!apply) return;
  const updated = await tx.user.updateMany({
    where: {
      id: user.id,
      propertyId: p,
      status: 'active',
      isTestAccount: false,
      employeeNumber: user.employeeNumber,
    },
    data: { employeeNumber: v.number },
  });
  requireThat(updated.count === 1, 'Account changed. Review again.');
  await tx.auditLog.create({
    data: {
      propertyId: p,
      actorId: who,
      actorType: 'staff',
      action: 'staff.number.approved',
      targetType: 'user',
      targetId: user.id,
      after: { employee: v.employee },
    },
  });
}
export function expiryWatch(rows: Entry[], today: string) {
  const seen = new Set<string>();
  const result: Data[] = [];
  for (const r of rows) {
    const f = r.fields;
    if (
      ![
        'Profile',
        'QualificationRecord',
        'Document',
        'Fitness',
        'Contract',
        'Development',
        'FileReview',
        'Employee',
      ].includes(r.kind)
    )
      continue;
    const id = r.kind === 'Employee' ? r.id : f.employee;
    const e = rows.find((t) => t.id === id && t.kind === 'Employee');
    const next = f.verifiedThrough || f.end || f.deadline;
    if (
      !next ||
      !e ||
      rows.some((x) => x.kind === 'Exit' && x.fields.employee === id && x.fields.day < today)
    )
      continue;
    const subject =
      f.fileSection ||
      f.documentType ||
      f.qualification ||
      f.activity ||
      (['Profile', 'Employee'].includes(r.kind) ? 'Employee profile' : r.kind);
    const key = JSON.stringify([id, subject]);
    if (seen.has(key)) continue;
    seen.add(key);
    if (next > dayOffset(today, 60)) continue;
    result.push({
      number: e.fields.number,
      subject,
      due: next,
      priority:
        next < today
          ? 'Overdue'
          : next <= dayOffset(today, 7)
            ? 'Within 7 days'
            : next <= dayOffset(today, 30)
              ? 'Within 30 days'
              : 'Within 60 days',
    });
  }
  return result.sort((a, b) => a.due.localeCompare(b.due));
}
