import { describe, expect, it } from 'vitest';
import { initial, schedule, validatePlan, type Plan, type Target } from './shift-plan.js';

const today = '2026-12-21';
const t: Target = { user: 'a', outlet: 'bar', roles: ['waiter'], name: 'A' };
const rule: Plan['rules'][number] = {
  person: null,
  role: null,
  outlet: null,
  days: [1, 2, 3, 4, 5, 6, 7],
  from: null,
  until: null,
  alternate: false,
  slots: ['night'],
};
const p: Plan = { ...initial, enabled: true, baseline: 'morning' };
const when = new Date('2026-12-21T07:00Z');
const shifts = (
  settings: Plan,
  target = t,
  at = when,
  manual: Parameters<typeof schedule>[4] = [],
) =>
  schedule(
    [{ revision: 1, effective: '2026-01-01', settings }],
    target,
    today,
    'Africa/Lagos',
    manual,
    at,
  );
describe('Staff shift planning', () => {
  it('requires opt in', () => expect(shifts(initial).periods).toEqual([]));
  it('isolates personal exceptions and falls back by role and outlet', () => {
    const plan = {
      ...p,
      rules: [
        { ...rule, role: 'waiter', slots: ['day'] },
        { ...rule, outlet: 'bar', slots: ['afternoon'] },
        { ...rule, person: 'a', from: today, until: today },
      ],
    };
    validatePlan(plan, [t], today);
    const names = (target: Target) =>
      shifts(plan, target)
        .periods.filter((w) => w.day >= today)
        .slice(0, 2)
        .map((w) => w.name);
    expect(names(t)).toEqual(['Night', 'Afternoon']);
    expect(names({ ...t, user: 'b' })[0]).toBe('Afternoon');
    expect(names({ ...t, user: 'b', outlet: 'food' })[0]).toBe('Day');
    expect(names({ ...t, user: 'b', outlet: 'food', roles: [] })[0]).toBe('Morning');
  });
  it('preserves the previous start date through midnight when the plan changes', () => {
    const result = schedule(
      [
        { revision: 2, effective: today, settings: p },
        { revision: 1, effective: '2026-12-20', settings: { ...p, baseline: 'night' } },
      ],
      t,
      today,
      'Africa/Lagos',
      [],
      new Date('2026-12-21T01:00Z'),
    );
    expect(result.current).toMatchObject({ day: '2026-12-20', revision: 1, name: 'Night' });
  });
  it('uses an exclusive end for adjoining periods', () => {
    const result = shifts(
      { ...p, rules: [{ ...rule, slots: ['morning', 'afternoon'] }] },
      t,
      new Date('2026-12-21T13:00Z'),
    );
    expect(result.current?.name).toBe('Afternoon');
    expect(result.previous?.name).toBe('Morning');
  });
  it('alternates days off by week', () => {
    const result = shifts({
      ...p,
      rules: [{ ...rule, from: today, days: [1], slots: [], alternate: true }],
    });
    expect(result.off).toEqual([today]);
    expect(result.periods.find((w) => w.day === '2026-12-28')?.name).toBe('Morning');
  });
  it('respects a specific roster and never shows another outlet assignment', () => {
    const manual = [
      { startsAt: when, endsAt: new Date(+when + 3600000), outletId: 'bar', role: 'waiter' },
    ];
    expect(shifts(p, t, when, manual).current?.source).toBe('Manager roster');
    expect(shifts(p, { ...t, outlet: 'other' }, when, manual).current).toBeNull();
  });
  it('blocks rules outside assigned scope', () => {
    expect(() => validatePlan({ ...p, rules: [{ ...rule, person: 'other' }] }, [t], today)).toThrow(
      /scope/,
    );
  });
  it('rejects competing and overlapping rules, including the prior night', () => {
    expect(() => validatePlan({ ...p, rules: [rule, rule] }, [t], today)).toThrow(/Competing/);
    expect(() =>
      validatePlan({ ...p, rules: [{ ...rule, slots: ['day', 'morning'] }] }, [t], today),
    ).toThrow(/Overlapping/);
    expect(() => validatePlan(p, [t], today, { ...p, baseline: 'overnight' })).toThrow(
      /Overlapping/,
    );
  });
  it('flags a daylight saving gap for review', () => {
    const settings = {
      ...p,
      templates: [{ id: 'morning', name: 'Early', from: '02:30', to: '08:00' }],
    };
    const result = schedule(
      [{ revision: 1, effective: '2026-03-01', settings }],
      t,
      '2026-03-08',
      'America/New_York',
      [],
      new Date('2026-03-08T07:00Z'),
    );
    expect(result.ambiguous).toContain('2026-03-08');
    expect(result.current).toBeNull();
  });
});
