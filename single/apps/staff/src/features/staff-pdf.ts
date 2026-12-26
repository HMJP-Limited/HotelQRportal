import { api } from '../lib/api.js';
import { saveA4, type Section } from './a4-report.js';
type Person = {
  id: string;
  name: string;
  employeeNumber: string | null;
  jobTitle: string | null;
  department: string | null;
  status: string;
  email?: string;
  phone?: string;
  contact?: boolean;
  employmentType?: string;
  createdAt?: string;
  lastAuthenticatedAt?: string;
  invitedAt?: string;
  activatedAt?: string;
  updatedAt?: string;
  suspendedAt?: string;
  deactivatedAt?: string;
  roleAssignments: { outletId: string | null; role: string }[];
};
type Data = {
  hotel: { timeZone: string; name: string };
  outlets: { id: string; name: string }[];
  people: Person[];
  testing: boolean;
  history: boolean;
  shifts: {
    role: string;
    outletId: string | null;
    startsAt: string;
    endsAt: string;
    status: string;
    origin: string;
    section: string | null;
    floor: string | null;
  }[];
  logins: { at: string; platform: string | null; mfa: boolean }[];
};
export async function staffPdf(url: string, kind: string, ids: string[], site: string) {
  const d = await api<Data>(url);
  const people = new Map(d.people.map((p) => [p.id, p]));
  const rows = ids.map((id) => people.get(id));
  const u = rows[0];
  if (!u || rows.some((r) => !r)) throw Error('Staff visibility changed. Refresh the directory.');
  const sections: Section[] = [];
  const zone = d.hotel.timeZone;
  const stamp = (date?: string) =>
    date
      ? new Date(date).toLocaleString('en-GB', {
          timeZone: zone,
          dateStyle: 'medium',
          timeStyle: 'short',
        })
      : '—';
  const outlet = (id: string | null) =>
    id ? (d.outlets.find((x) => x.id === id)?.name ?? 'Assigned outlet') : 'Entire property';
  const format = (s: string) => s.replaceAll('_', ' ').replace(/^./, (v) => v.toUpperCase());
  const directory = kind === 'directory';
  if (directory)
    sections.push({
      title: 'Staff list · ' + rows.length,
      headers: ['Employee', 'Role / outlet', 'Department', 'Status'],
      widths: [30, 35, 20, 15],
      rows: rows.map((p) => [
        p!.name + (p!.employeeNumber ? ' · ' + p!.employeeNumber : ''),
        p!.roleAssignments
          .filter((x) => !site || !x.outletId || x.outletId === site)
          .map((x) => format(x.role) + ' / ' + outlet(x.outletId))
          .join(' • ') || p!.jobTitle,
        p!.department,
        format(p!.status),
      ]),
    });
  else {
    if (kind !== 'shifts')
      sections.push({
        title: 'Employee profile',
        headers: ['Field', 'Details'],
        widths: [32, 68],
        rows: [
          ['Staff name', u.name],
          ['Employee number', u.employeeNumber],
          ['Status', format(u.status)],
          ['Job title', u.jobTitle],
          ['Department', u.department],
          ['Employment', u.employmentType],
          ...(u.contact
            ? [
                ['Phone', u.phone],
                ['Email', u.email],
              ]
            : [['Contact', 'Restricted']]),
        ],
      });
    if (kind === 'full') {
      sections.push({
        title: 'Access assignments',
        headers: ['Role', 'Scope'],
        widths: [40, 60],
        rows: u.roleAssignments.map((r) => [format(r.role), outlet(r.outletId)]),
      });
      sections.push({
        title: 'Account timeline',
        headers: ['Activity', 'Local date and time'],
        widths: [40, 60],
        rows: [
          ['Created', stamp(u.createdAt)],
          ['Invited', stamp(u.invitedAt)],
          ['Activated', stamp(u.activatedAt)],
          ['Updated', stamp(u.updatedAt)],
          ['Suspended', stamp(u.suspendedAt)],
          ['Deactivated', stamp(u.deactivatedAt)],
          ...(u.contact ? [['Last sign-in', stamp(u.lastAuthenticatedAt)]] : []),
        ],
      });
    }
    if (kind !== 'biodata')
      sections.push({
        title: 'Shift history · ' + d.shifts.length,
        headers: ['Starts', 'Ends', 'Duty / location', 'Status', 'Source'],
        widths: [22, 22, 28, 14, 14],
        rows: d.shifts.map((s) => [
          stamp(s.startsAt),
          stamp(s.endsAt),
          [format(s.role), outlet(s.outletId), s.section, s.floor].filter(Boolean).join(' · '),
          format(s.status),
          format(s.origin),
        ]),
      });
    if (kind === 'full')
      sections.push({
        title: 'Sign-in history',
        headers: ['Sign-in time', 'Platform', 'MFA at sign-in'],
        widths: [40, 33, 27],
        rows: d.history
          ? d.logins.map((l) => [
              stamp(l.at),
              l.platform || 'Unspecified',
              l.mfa ? 'Verified' : 'Not recorded',
            ])
          : [['Restricted to authorised reviewers of single-property accounts.']],
      });
  }
  const title = directory
    ? 'Staff directory'
    : kind === 'full'
      ? 'Full employee report'
      : kind === 'shifts'
        ? 'Staff shift history'
        : 'Employee biodata';
  return saveA4({
    hotel: d.hotel.name,
    zone,
    title,
    name: 'Staff-' + kind + '-' + new Date().toISOString().slice(0, 10),
    description:
      (d.testing ? 'TEST ACCOUNTS  •  ' : '') +
      (directory
        ? site
          ? outlet(site)
          : 'Current directory selection'
        : u.name + '  /  ' + (u.employeeNumber || u.jobTitle || 'Staff')) +
      '  •  ' +
      zone +
      (kind === 'full' ? '  •  Retained sign-ins only. Refreshes excluded.' : ''),
    sections,
  });
}
