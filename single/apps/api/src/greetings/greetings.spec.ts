import { it, expect, describe } from 'vitest';
import { draft, calendar, day, schedule, occasionDay, profile, empty } from './calendar.js';
import { compose, christmas, preview, fingerprint } from './design.js';
const d = draft.parse({
  ...christmas,
  occasion: 'Christmas',
  localDate: '2027-12-25',
  localTime: '08:00',
  confirmed: false,
  includeInvited: false,
  design: 2,
});
const brand = {
  name: 'Demo & Hotel',
  website: 'example.test',
  logo: Buffer.from('image'),
  light: Buffer.from('light'),
};
describe('Staff occasions', () => {
  it.each([1, 2, 3, 4, 5])('renders email %i with embedded banner and correct year', (design) => {
    const m = compose({ ...d, design }, brand);
    expect(m.html).toContain('2028');
    expect(m.html).toContain('Demo &amp; Hotel');
    expect(m.html.match(/src="cid:/g)).toHaveLength(2);
    expect(preview(m)).not.toContain('cid:');
    expect(fingerprint(m, 2, 'a')).not.toEqual(fingerprint(m, 3, 'a'));
  });
  it('escapes edits and leaves Christmas artwork off personal letters', () => {
    const x = compose({ ...d, design: 0, p0: '{{first_name}}<img>', note: '' }, brand, '<Guest>');
    expect(x.html).toContain('&lt;Guest&gt;&lt;img&gt;');
    expect(x.html).not.toContain('star.jpg');
    expect(x.html).not.toContain('{{');
  });
  it('validates fixed celebrations, computed dates, WAT and confirmation', () => {
    expect(calendar(2027)).toMatchObject({
      Easter: '2027-03-28',
      'Good Friday': '2027-03-26',
      'Easter Monday': '2027-03-29',
      'Democracy Day': '2027-06-12',
    });
    expect(schedule(d, 'Africa/Lagos').toISOString()).toBe('2027-12-25T07:00:00.000Z');
    expect(() => schedule({ ...d, localDate: '2027-12-24' }, 'Africa/Lagos')).toThrow();
    const e = { ...d, occasion: 'Eid al-Fitr', design: 0 };
    expect(() => schedule(e, 'Africa/Lagos')).toThrow();
    expect(schedule({ ...e, confirmed: true }, 'Africa/Lagos')).toBeInstanceOf(Date);
    expect(day.safeParse('2027-02-29').success).toBe(false);
  });
  it('handles private opt-in, leap birthdays and first year', () => {
    const p = {
      ...empty,
      birthday: '02-29',
      start: '2024-02-29',
      birthdayOptIn: true,
      anniversaryOptIn: true,
    };
    expect(occasionDay('Birthday', p, 2027)).toBe('2027-02-28');
    expect(occasionDay('Work anniversary', p, 2024)).toBe('');
    expect(occasionDay('Work anniversary', p, 2028)).toBe('2028-02-29');
    expect(occasionDay('Birthday', { ...p, optOut: true }, 2028)).toBe('');
    expect(profile.safeParse({ ...p, birthday: '02-30' }).success).toBe(false);
    expect(profile.safeParse({ ...p, birthday: '1980-01-01' }).success).toBe(false);
  });
});
it('keeps staff-only occasions and invited users out of guest campaigns', () => {
  for (const audienceType of ['loyalty', 'guests'] as const) {
    for (const occasion of ['Birthday', 'Work anniversary', 'Staff recognition']) {
      expect(() => schedule({ ...d, audienceType, occasion, design: 0 }, 'Africa/Lagos')).toThrow();
    }
    expect(() => schedule({ ...d, audienceType, includeInvited: true }, 'Africa/Lagos')).toThrow();
  }
});
it('includes the opt-out in both formats only for guest messages and protects test previews', () => {
  const cfg = { ...d, audienceType: 'guests' as const };
  const identity = {
    ...brand,
    preferences: 'https://guest.example.test/greeting-preferences#hotel',
  };
  const test = compose(cfg, identity);
  expect(test.html).toContain('Unsubscribe from hotel greetings (sample)');
  expect(test.text).not.toContain(identity.preferences);
  const mail = compose(cfg, identity, 'J', 2027, 0, 'secret');
  expect(mail.html).toContain(identity.preferences + '.secret');
  expect(mail.text).toContain(identity.preferences + '.secret');
  expect(compose(d, identity).html).not.toContain('Unsubscribe');
  expect(fingerprint(test, 2, 'a', identity.preferences)).not.toEqual(
    fingerprint(test, 2, 'a', 'https://new.example.test'),
  );
});
