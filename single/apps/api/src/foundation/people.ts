import { type Ctx, type Data, save, requireThat, permit, amount } from './model.js';
import { forms } from './forms.js';

export function qualified(c: Ctx, id: string, k: string) {
  if (c.access.owner && id === c.who) return true;
  const rows = c.staff.filter((s) => s.id === id && !s.outlet);
  const access = forms[k].access;
  return rows.some(
    (s) =>
      s.role === 'group_admin' ||
      (access === 'finance' && ['accountant', 'property_admin'].includes(s.role)) ||
      (access === 'admin' && s.role === 'property_admin') ||
      (access === 'hr' && s.duty === 'HR') ||
      (access === 'pay' && s.duty === 'Payroll') ||
      (access === 'audit' && s.duty === 'Auditor'),
  );
}

export async function organisation(c: Ctx, k: string, v: Data, id: string) {
  const { p, tx, staff, who } = c;
  if (k === 'Duty') {
    const row = staff.find((s) => s.assignment === v.assignment && !s.outlet);
    requireThat(row && row.id !== who, 'Select another employee with hotel-wide access');
    if (v.action === 'Grant') {
      requireThat(
        !staff.some((s) => s.id === row.id && s.duty === v.duty),
        'Duty already assigned',
      );
      await tx.$executeRaw`insert into hotel_duties values(${p},${v.assignment},${v.duty})`;
    } else {
      requireThat(
        await tx.$executeRaw`delete from hotel_duties where property_id=${p} and assignment=${v.assignment} and duty=${v.duty}`,
        'Duty not assigned',
      );
    }
    return { employee: row.id, duty: v.duty, action: v.action };
  }
  if (k === 'Retention') {
    requireThat(qualified(c, v.officer, 'Recovery'), 'Choose a Super Admin or delegated auditor');
    return save(c, k, k, v, id);
  }
  if (k === 'Policy') {
    if (v.area === 'Expenses')
      requireThat(
        staff
          .filter(
            (s) => !s.outlet && ['accountant', 'group_admin', 'property_admin'].includes(s.role),
          )
          .reduce((set, s) => set.add(s.id), new Set<string>()).size >= (amount(v.limit) ? 3 : 2),
        'Assign enough independent finance staff first',
      );
    requireThat(v.reviewer !== v.substitute, 'Select two different reviewers');
    for (const uid of [v.reviewer, v.substitute])
      requireThat(
        Object.keys(forms).some(
          (key) => forms[key].area === v.area && forms[key].review && qualified(c, uid, key),
        ),
        'Both reviewers need an eligible duty',
      );
    return save(c, k, v.area, v, id);
  }
  if (k === 'Centre') {
    requireThat(
      await tx.staffDepartment.findFirst({ where: { id: v.department, propertyId: p } }),
      'Select a hotel department',
    );
    requireThat(
      v.location === 'shared' ||
        (await tx.outlet.findFirst({ where: { id: v.location, propertyId: p } })),
      'Select a hotel location',
    );
    requireThat(
      !c.controls.some((x) => x.kind === k && x.data.code === v.code && x.data.start >= v.start),
      'Use a later effective date',
    );
    return save(c, k, v.code + '/' + v.start, v, id);
  }
  const overlap = (a: Data) => a.start <= v.end && a.end >= v.start;
  const records = c.controls.filter((x) => x.data.employee === v.employee);
  const terms = c.controls.filter((x) => x.kind === 'Contract');
  if (k === 'Contract') {
    requireThat(!records.some((x) => x.kind === k && overlap(x.data)), 'Contract dates overlap');
    let chain = [v.supervisor];
    const seen = new Set<string>();
    while (chain.length) {
      const uid = chain.pop()!;
      requireThat(uid !== v.employee, 'Reporting line would form a cycle');
      if (!seen.has(uid)) {
        seen.add(uid);
        chain = chain.concat(
          terms
            .filter((t) => t.data.employee === uid && overlap(t.data))
            .map((t) => t.data.supervisor),
        );
      }
    }
    requireThat(
      !terms.some((t) => t.data.reference === v.reference),
      'Contract reference already used',
    );
  } else {
    const start = v.day || v.start,
      end = v.day || v.end;
    requireThat(
      terms.some(
        (x) => x.data.employee === v.employee && x.data.start <= start && x.data.end >= end,
      ),
      'Approved employment terms must cover the selected dates',
    );
    if (k === 'Attendance') {
      requireThat(v.arrival !== v.departure && v.day <= c.today, 'Check shift times and date');
      requireThat(
        !records.some(
          (x) =>
            (x.kind === k && x.data.day === v.day) ||
            (x.kind === 'Leave' && x.data.start <= v.day && x.data.end >= v.day),
        ),
        'Day already recorded or on leave',
      );
      const mins = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(-2));
      v = { ...v, workedMinutes: String((mins(v.departure) - mins(v.arrival) + 1440) % 1440) };
    } else {
      requireThat(!records.some((x) => x.kind === k && overlap(x.data)), 'Dates already recorded');
      if (k === 'Leave')
        requireThat(
          !records.some((x) => x.kind === 'Attendance' && x.data.day >= start && x.data.day <= end),
          'Leave overlaps a worked shift',
        );
      if (k === 'Pay') {
        const net = amount(v.salary) + amount(v.allowance) - amount(v.deduction);
        requireThat(net >= 0 && amount(v.salary) > 0, 'Check pay and deductions');
        v = { ...v, net: (net / 100).toFixed(2) };
      }
    }
  }
  permit(['Contract', 'Leave', 'Attendance', 'Pay'].includes(k));
  return save(c, k, id, v, id);
}
