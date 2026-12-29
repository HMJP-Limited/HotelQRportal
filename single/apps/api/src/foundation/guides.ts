import { readFile } from 'node:fs/promises';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import type { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { members, permit, type Tx } from './model.js';

type Audience = { roles: string[]; settlement: boolean };
const catalogue = [
  {
    id: 'payroll-settlement',
    category: 'People & Payroll',
    title: 'Payroll settlement',
    description:
      'Match bank evidence, investigate exceptions, reconcile creditors and verify a monthly close.',
    audience: 'QR Admin, hotel managers, Payroll, Treasury and Payroll Review',
    visible: (a: Audience) => a.settlement,
  },
  {
    id: 'staff-self-service',
    category: 'People & Payroll',
    title: 'Staff self service',
    description: 'Find your payroll preview, request leave and check a time record.',
    audience: 'Employees with People & Payroll access',
    visible: (a: Audience) => a.roles.some((r) => r !== 'director'),
  },
  {
    id: 'guide-library',
    category: 'Getting started',
    title: 'Using the guide library',
    description: 'Find the right instructions for your hotel, open a PDF and check the edition.',
    audience: 'All staff',
    visible: () => true,
  },
];
export async function guides(
  tx: Tx,
  p: string,
  user: StaffUserData,
  crypto: PhoneEncryptionService,
  id?: string,
) {
  permit(user.familyId && !user.lockedStation && !user.mcpGrantId);
  const mine = (await members(tx, p)).filter(
    (m) =>
      m.id === user.id &&
      user.roles.some(
        (r) => r.propertyId === p && r.role === m.role && (r.outletId ?? null) === m.outlet,
      ),
  );
  permit(
    mine.length &&
      (await tx.property.findFirst({ where: { id: p, status: 'active' }, select: { id: true } })),
  );
  const hotel = mine.filter((m) => !m.outlet);
  let settlement = hotel.some(
    (m) =>
      ['group_admin', 'property_admin', 'hotel_manager'].includes(m.role) || m.duty === 'Payroll',
  );
  if (!settlement && hotel.length) {
    const records = await tx.$queryRaw<
      { sealed: string }[]
    >`select sealed from workforce_records where property_id=${p} and kind='Grant' and decision='Approved' order by decided desc,created desc`;
    const grants = records.map(
      (r) => JSON.parse(crypto.decrypt(r.sealed)).fields as Record<string, string>,
    );
    settlement = ['review', 'treasury'].some(
      (d) =>
        grants.find((g) => g.duty === d && hotel.some((m) => m.assignment === g.assignment))
          ?.action === 'Grant',
    );
  }
  const audience = { roles: mine.map((m) => m.role), settlement };
  const available = catalogue
    .filter((g) => g.visible(audience))
    .map(({ id, title, category, audience, description }) => ({
      id,
      title,
      category,
      audience,
      description,
      edition: 'RC48.135',
    }));
  if (id === undefined) return available;
  const guide = available.find((g) => g.id === id);
  permit(guide);
  return {
    content: (
      await readFile(new URL('../../assets/guides/' + guide.id + '.pdf', import.meta.url))
    ).toString('base64'),
  };
}
