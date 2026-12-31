import { assessments } from './guide-tests.js';
import { specialist } from './operations324.js';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { Data } from './model.js';
import { readFile } from 'node:fs/promises';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import type { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { members, permit, type Tx } from './model.js';

type Audience = { roles: string[]; hr: boolean; admin: boolean; settlement: boolean };
const topics = [
  [
    'staff-lifecycle',
    'Recruitment and development',
    'From a funded post through performance reviews and departure.',
    'hr',
  ],
  [
    'roster',
    'Roster and attendance',
    'Plan cover, import clock events and check premium rates.',
    'hr',
  ],
  [
    'pay-control',
    'Payroll adjustments',
    'Check recovery schedules, final pay and hotel costs.',
    'settlement',
  ],
  [
    'exchange',
    'Provider exchanges',
    'Reconcile file batches, responses and posting codes.',
    'settlement',
  ],
  [
    'controls',
    'Readiness and retention',
    'Review operational controls, holds and payroll readiness.',
    'admin',
  ],
  [
    'publishing',
    'Publishing guides',
    'Create illustrated training and track acknowledgements.',
    'admin',
  ],
] as const;
const manuals = [
  [
    'role-director',
    'director ceo',
    'Director',
    'Hotel performance review',
    'Open Reports and analytics and set the hotel and reporting dates.',
  ],
  [
    'role-manager',
    'hotel_manager',
    'Hotel Manager',
    'Daily operations review',
    'Open Hotel Operations and check the property, outlet scope and business day.',
  ],
  [
    'role-supervisor',
    'supervisor',
    'Supervisor',
    'Independent shift checks',
    'Open Staff shifts. Set the outlet and dates and select the outgoing employee.',
  ],
  [
    'role-accounts',
    'accountant',
    'Accountant',
    'Reconcile the daily takings',
    'Open Banking and select the collection outlet and capture date. Open the unmatched receipt.',
  ],
  [
    'role-inventory',
    'stock_keeper',
    'Stock Keeper',
    'Receive and count stock',
    'Open Storekeeping and select the receiving location. Check the delivery note and count accepted units.',
  ],
  [
    'role-cash',
    'cashier',
    'Cashier',
    'Check and settle bills',
    'Open Till. Select the correct outlet and shift, then search by order number or room.',
  ],
  [
    'role-service',
    'waiter bar front_desk',
    'Service team',
    'Order to handover',
    'Open Order and confirm the guest destination, outlet and exact product variant before sending.',
  ],
  [
    'role-kitchen',
    'kitchen',
    'Kitchen',
    'Receive and prepare',
    'Open Incoming orders and confirm the receiving outlet and Waiting count.',
  ],
  [
    'role-delivery',
    'runner',
    'Delivery team',
    'Delivery and guest requests',
    'Open Delivery queue and select the serving outlet. Review available ready tickets.',
  ],
  [
    'role-executive',
    '*',
    'Executive beneficiaries',
    'Review a beneficiary request',
    'If eligible, open Executive Orders and select Review queue. Check the beneficiary, date, purpose and amount.',
  ],
  [
    'role-qr',
    'property_admin',
    'QR Admin',
    'Configure People and Payroll',
    'Open People and Payroll, then QR Admin. Review employer policy, evidence dates and specialist access.',
  ],
  [
    'role-admin',
    'group_admin',
    'Super Admin',
    'Govern access and integrations',
    'Select the hotel. Review existing specialist grants and check separation of payroll, treasury and independent review.',
  ],
  [
    'role-filing',
    'pay',
    'Payroll and review',
    'Manual statutory filing',
    'In Payroll, open a reconciled run. Download PAYE by authority, pension by PFA and the applicable NHF, NSITF, health and ITF schedules.',
  ],
];
const trainingGuides = [
  {
    id: 'files-324',
    title: 'Employee management',
    description:
      'HR desk • From application to exit. Use protected references for private documents.',
    category: 'Operations training',
    audience: 'HR desk',
    visible: (a: Audience) => a.admin || a.hr,
  },
  {
    id: 'salary-324',
    title: 'Payroll preparation',
    description:
      'Payroll preparers and independent reviewers • Work through a practice period before approval.',
    category: 'Operations training',
    audience: 'Payroll preparers and independent reviewers',
    visible: (a: Audience) => a.admin || a.settlement || a.roles.includes('accountant'),
  },
  {
    id: 'clocks-324',
    title: 'Attendance administration',
    description:
      'Clock administrators • Verify the interface, then commission a real terminal independently.',
    category: 'Operations training',
    audience: 'Clock administrators',
    visible: (a: Audience) => a.admin || a.hr,
  },
  {
    id: 'roster-324',
    title: 'Shift management',
    description: 'Roster planners • Arrange cover and reconcile the actual shift.',
    category: 'Operations training',
    audience: 'Roster planners',
    visible: (a: Audience) => a.admin || a.hr || a.roles.includes('supervisor'),
  },
  {
    id: 'payments-324',
    title: 'Payment settlement',
    description: 'Treasury and review teams • Match the original transfer before taking action.',
    category: 'Operations training',
    audience: 'Treasury and review teams',
    visible: (a: Audience) => a.admin || a.settlement || a.roles.includes('accountant'),
  },
  {
    id: 'closing-324',
    title: 'Accounting and close',
    description: 'Finance teams • Tie payroll to the ledger before locking the period.',
    category: 'Operations training',
    audience: 'Finance teams',
    visible: (a: Audience) => a.admin || a.settlement || a.roles.includes('accountant'),
  },
  {
    id: 'statutory-324',
    title: 'Statutory filing',
    description: 'Compliance team • Use the approved authority calendar and current instructions.',
    category: 'Operations training',
    audience: 'Compliance team',
    visible: (a: Audience) => a.admin || a.settlement || a.roles.includes('accountant'),
  },
  {
    id: 'recovery-324',
    title: 'Backup and restoration',
    description: 'QR administrators • Preserve the primary backup during a recovery exercise.',
    category: 'Operations training',
    audience: 'QR administrators',
    visible: (a: Audience) => a.admin || false,
  },
  {
    id: 'kitchen-324',
    title: 'Kitchen operations',
    description: 'Kitchen team • Work from the latest outlet queue and original guest checks.',
    category: 'Operations training',
    audience: 'Kitchen team',
    visible: (a: Audience) => a.admin || a.roles.includes('kitchen'),
  },
  {
    id: 'supervision-324',
    title: 'Supervisor responsibilities',
    description: 'Shift supervisors • Check evidence independently and document any exceptions.',
    category: 'Operations training',
    audience: 'Shift supervisors',
    visible: (a: Audience) => a.admin || a.roles.includes('supervisor'),
  },
];
const catalogue = [
  ...trainingGuides,
  {
    id: 'personnel-314',
    title: 'Staff files and attendance',
    category: 'People & Payroll',
    audience: 'HR and administrators',
    description:
      'Link accounts, approve contact changes and reconcile overnight shifts against POS activity.',
    visible: (a: Audience) => a.hr || a.admin,
  },
  {
    id: 'finance-314',
    title: 'Payroll and filing checks',
    category: 'People & Payroll',
    audience: 'Payroll and settlement teams',
    description:
      'Practise salary changes, verify bank exceptions and track statutory filing and payment evidence.',
    visible: (a: Audience) => a.settlement || a.admin,
  },

  ...manuals.map(([id, roles, audience, title, description]) => ({
    id,
    audience,
    title,
    description,
    category: 'Role practice',
    visible: (a: Audience) =>
      a.admin ||
      roles === '*' ||
      (roles === 'pay' && a.settlement) ||
      roles.split(' ').some((r) => a.roles.includes(r)),
  })),
  ...topics.map(([id, title, description, group]) => ({
    id,
    title,
    description,
    category: 'People & Payroll',
    audience: {
      hr: 'HR and administrators',
      settlement: 'Payroll and settlement teams',
      admin: 'Administrators',
    }[group],
    visible: (a: Audience) => a[group],
  })),
  {
    id: 'operations-247',
    category: 'People & Payroll',
    title: 'Workforce field guide',
    description:
      'Practise employee onboarding, pay rules, return eligibility and release verification.',
    audience: 'HR, administrators and settlement teams',
    visible: (a: Audience) => a.admin || a.hr || a.settlement,
  },
  {
    id: 'operations-235',
    category: 'People & Payroll',
    title: 'Workforce launch guide',
    description:
      'Commission a hotel, review employee files, reconcile payroll and rehearse recovery.',
    audience: 'HR, administrators and settlement teams',
    visible: (a: Audience) => a.admin || a.hr || a.settlement,
  },
  {
    id: 'operations-223',
    category: 'People & Payroll',
    title: 'Workforce readiness',
    description:
      'Review onboarding, rest intervals, department spending, parallel registers, filings and payroll exceptions.',
    audience: 'HR, administrators and settlement teams',
    visible: (a: Audience) => a.admin || a.hr || a.settlement,
  },
  {
    id: 'operations-212',
    category: 'People & Payroll',
    title: 'Daily workforce checks',
    description:
      'Check file quality, staffing, pay, cost allocations, confidential deadlines and payout risks.',
    audience: 'HR, administrators and settlement teams',
    visible: (a: Audience) => a.admin || a.hr || a.settlement,
  },
  {
    id: 'operations-202',
    category: 'People & Payroll',
    title: 'Attendance, payroll and settlement controls',
    description:
      'Certify duties, compare cycles, allocate POS earnings and verify bank and filing evidence.',
    audience: 'HR, administrators and settlement teams',
    visible: (a: Audience) => a.admin || a.hr || a.settlement,
  },
  {
    id: 'operations-192',
    category: 'People & Payroll',
    title: 'Workforce planning and reconciliation',
    description: 'Plan shifts, approve incentives and review payroll evidence.',
    audience: 'HR, administrators and settlement teams',
    visible: (a: Audience) => a.admin || a.hr || a.settlement,
  },
  {
    id: 'operations-182',
    category: 'People & Payroll',
    title: 'Workforce and pay controls',
    description: 'Register kiosks, plan pay, manage recruitment and compare funding.',
    audience: 'HR, administrators and settlement teams',
    visible: (a: Audience) => a.admin || a.hr || a.settlement,
  },
  {
    id: 'operations-172',
    category: 'People & Payroll',
    title: 'Workforce implementation handbook',
    description: 'Illustrated steps for personnel, payroll, attendance and settlement controls.',
    audience: 'HR, administrators and settlement teams',
    visible: (a: Audience) => a.admin || a.hr || a.settlement,
  },
  {
    id: 'operations-162',
    category: 'People & Payroll',
    title: 'Workforce operations',
    description: 'Configure controls, check staff files, prepare shifts and rehearse settlement.',
    audience: 'HR, administrators and settlement teams',
    visible: (a: Audience) => a.admin || a.hr || a.settlement,
  },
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
  ack = false,
  reader = false,
  answer?: unknown,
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
    const [localDay] = await tx.$queryRaw<
      { today: string }[]
    >`select (now() at time zone "timeZone")::date::text today from properties where id=${p}`;
    settlement = ['review', 'treasury'].some((d) =>
      specialist(
        grants.map((fields) => ({ id: '', kind: 'Grant', fields })),
        hotel.map((m) => m.assignment),
        d,
        localDay.today,
      ),
    );
  }
  const admin = hotel.some((x) =>
    ['group_admin', 'property_admin', 'hotel_manager'].includes(x.role),
  );
  const audience = {
    admin,
    hr: admin || hotel.some((x) => x.duty === 'HR'),
    roles: mine.map((m) => m.role),
    settlement,
  };
  const available = catalogue
    .filter((g) => g.visible(audience))
    .map(({ id, title, category, audience, description }) => ({
      id,
      title,
      category,
      audience,
      description,
      edition: id.endsWith('-324')
        ? 'RC48.324'
        : id.endsWith('-314')
          ? 'RC48.314'
          : id === 'operations-247'
            ? 'RC48.247'
            : id === 'operations-235'
              ? 'RC48.235'
              : id === 'operations-223'
                ? 'RC48.223'
                : id === 'operations-212'
                  ? 'RC48.212'
                  : id === 'operations-202'
                    ? 'RC48.202'
                    : id === 'operations-192'
                      ? 'RC48.192'
                      : id === 'operations-182'
                        ? 'RC48.182'
                        : id === 'operations-172'
                          ? 'RC48.172'
                          : id === 'operations-162'
                            ? 'RC48.162'
                            : id.startsWith('role-')
                              ? 'RC48.150'
                              : 'RC48.141',
    }));
  const records = await tx.$queryRaw<
    { id: string; kind: string; sealed: string }[]
  >`select id,kind,sealed from workforce_records where property_id=${p} and kind in ('Guide','Withdraw') and decision='Approved' order by decided desc,created desc`;
  const local = active(
    records.map((r) => ({ ...r, fields: JSON.parse(crypto.decrypt(r.sealed)).fields as Data })),
  ).filter(
    (r) => r.fields.audience === 'All' || audience.roles.some((x) => x === r.fields.audience),
  );
  const done = await tx.$queryRaw<
    { action: string }[]
  >`select action from workforce_access where property_id=${p} and actor=${user.id} and action like 'Training %'`;
  const items = [
    ...local.map(({ id, fields: f, edition }) => ({
      id,
      title: f.title,
      description: f.introduction,
      category: f.topic,
      audience: f.audience,
      edition,
      video: f.video,
      steps: f.instructions,
      required: f.learning === 'Required',
      deadline: f.deadline,
    })),
    ...available,
  ].map((g) => ({
    ...g,
    assessment: assessments[g.id]?.slice(0, 3),
    acknowledged: done.some((x) => x.action === 'Training ' + g.id + ' ' + g.edition),
  }));
  if (id === undefined) return items;
  const guide = items.find((g) => g.id === id);
  permit(guide);
  if (ack) {
    if (assessments[id]) permit(answer === assessments[id][3]);
    if (!guide.acknowledged)
      await tx.$executeRaw`insert into workforce_access(property_id,actor,action) values(${p},${user.id},${'Training ' + id + ' ' + guide.edition})`;
    return { ok: true };
  }
  const entry = local.find((g) => g.id === id);
  if (entry) {
    const [image] = await tx.$queryRaw<
      { sealed: string }[]
    >`select sealed from workforce_scans where property_id=${p} and record_id=${id}`;
    permit(image);
    if (reader)
      return {
        sections: [
          {
            title: entry.fields.title,
            lead: entry.fields.introduction,
            steps: entry.fields.instructions.split('\n'),
            shot: 'data:image/jpeg;base64,' + crypto.decrypt(image.sealed),
          },
        ],
      };
    return { content: await illustrate(entry.fields, guide.edition, crypto.decrypt(image.sealed)) };
  }
  if (reader)
    return {
      sections: JSON.parse(
        await readFile(
          new URL('../../assets/guides/' + guide.id + '.json', import.meta.url),
          'utf8',
        ),
      ) as unknown[],
    };
  return {
    content: (
      await readFile(new URL('../../assets/guides/' + guide.id + '.pdf', import.meta.url))
    ).toString('base64'),
  };
}
type Row = { kind: string; id: string; fields: Data };
function active(rows: Row[]) {
  const seen = new Set<string>();
  return rows
    .filter((x) => ['Guide', 'Withdraw'].includes(x.kind))
    .flatMap((r) => {
      if (seen.has(r.fields.code)) return [];
      seen.add(r.fields.code);
      return r.kind === 'Guide'
        ? [
            {
              ...r,
              edition:
                'v' +
                rows.filter((x) => x.kind === 'Guide' && x.fields.code === r.fields.code).length,
            },
          ]
        : [];
    });
}
export async function trainingStatus(
  tx: Tx,
  p: string,
  rows: Row[],
  staff: Awaited<ReturnType<typeof members>>,
  today: string,
) {
  const done = await tx.$queryRaw<
    { actor: string; action: string }[]
  >`select actor,action from workforce_access where property_id=${p} and action like 'Training %'`;
  const tracked = trainingGuides.flatMap((g) =>
    [...new Set(staff.map((x) => x.id))].flatMap((id) => {
      const roles = staff.filter((x) => x.id === id),
        hotel = roles.filter((x) => !x.outlet);
      const admin = hotel.some((x) =>
        ['group_admin', 'property_admin', 'hotel_manager'].includes(x.role),
      );
      const settlement =
        hotel.some((x) => x.duty === 'Payroll') ||
        ['review', 'treasury'].some((d) =>
          specialist(
            rows,
            hotel.map((x) => x.assignment),
            d,
            today,
          ),
        );
      if (
        !g.visible({
          roles: roles.map((x) => x.role),
          admin,
          settlement,
          hr: hotel.some((x) => x.duty === 'HR'),
        })
      )
        return [];
      return [
        {
          guide: g.title,
          edition: 'RC48.324',
          staff: roles[0].name,
          due: 'Training',
          status: done.some((x) => x.actor === id && x.action === 'Training ' + g.id + ' RC48.324')
            ? 'Passed and acknowledged'
            : 'Pending assessment',
        },
      ];
    }),
  );
  return tracked.concat(
    active(rows).flatMap((r) =>
      [
        ...new Set(
          staff
            .filter((s) => r.fields.audience === 'All' || r.fields.audience === s.role)
            .map((x) => x.id),
        ),
      ].map((actor) => ({
        guide: r.fields.title,
        edition: r.edition,
        staff: staff.find((x) => x.id === actor)?.name ?? actor,
        due: r.fields.learning === 'Required' ? r.fields.deadline : 'Optional',
        status: done.some(
          (x) => x.actor === actor && x.action === 'Training ' + r.id + ' ' + r.edition,
        )
          ? 'Acknowledged'
          : 'Unread',
      })),
    ),
  );
}
async function illustrate(v: Data, edition: string, image: string) {
  const pdf = await PDFDocument.create();
  pdf.setAuthor('LadyLynx POS');
  pdf.setTitle(v.title);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = () => {
    const p = pdf.addPage([595, 842]);
    p.drawRectangle({ x: 0, y: 765, width: 595, height: 77, color: rgb(0.04, 0.18, 0.23) });
    p.drawText('LadyLynx POS   /   ' + v.code + '   /   ' + edition, {
      x: 38,
      y: 795,
      size: 16,
      color: rgb(1, 1, 1),
    });
    return p;
  };
  let p = page(),
    y = 730;
  function write(text: string, size: number) {
    for (const line of text.split(/\r?\n/)) {
      let s = line.trim();
      while (s) {
        let i = s.length;
        while (font.widthOfTextAtSize(s.slice(0, i), size) > 510) i--;
        if (i < s.length && s.lastIndexOf(' ', i) > 0) i = s.lastIndexOf(' ', i);
        if (y < 48) {
          p = page();
          y = 730;
        }
        p.drawText(s.slice(0, i), { font, x: 40, y, size, color: rgb(0.04, 0.2, 0.24) });
        y -= size + 6;
        s = s.slice(i).trim();
      }
      y -= 6;
    }
  }
  write(v.title, 20);
  write(v.introduction, 12);
  const shot = await pdf.embedJpg(Uint8Array.from(Buffer.from(image, 'base64')));
  const size = shot.scaleToFit(515, 310);
  y -= size.height + 8;
  p.drawImage(shot, { x: 40, y, ...size });
  y -= 32;
  write('How to', 16);
  write(v.instructions, 12);
  return Buffer.from(await pdf.save()).toString('base64');
}
