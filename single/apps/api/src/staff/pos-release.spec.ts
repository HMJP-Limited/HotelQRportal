import { describe, it, expect } from 'vitest';
import { defaults, inWindow, rank, unpack, settings } from './pos-release.js';
describe('Windows releases', () => {
  it('uses the property clock including midnight crossings', () => {
    const window = { ...defaults, start: '22:30', end: '02:00' };
    expect(inWindow(window, 'Africa/Lagos', new Date('2026-01-03T23:12:00Z'))).toBe(true);
    expect(inWindow(window, 'Africa/Lagos', new Date('2026-01-03T01:00:00Z'))).toBe(false);
    expect(inWindow(defaults, 'Africa/Lagos', new Date('2026-01-03T01:00:00Z'))).toBe(true);
    expect(inWindow(defaults, 'Africa/Lagos', new Date('2026-01-03T04:00:00Z'))).toBe(false);
  });
  it('rejects invalid policies and forged packages', () => {
    for (const p of [
      { minutes: 0 },
      { minutes: 900 },
      { start: '28:10' },
      { end: defaults.start },
      { url: 'http://localhost' },
    ])
      expect(settings.safeParse({ ...defaults, ...p }).success).toBe(false);
    expect(
      unpack({ version: '1.0.0', envelope: { data: 'e30=', signature: 'ZmFrZQ==' } }),
    ).toBeNull();
  });
  it('compares RC numbers numerically and stable versions above their RCs', () => {
    for (const edition of ['', '-legacy']) {
      const sequence = [
        '48',
        '48.1',
        '48.2',
        '48.9',
        '48.10',
        '48.11',
        '48.12',
        '48.13',
        '48.14',
        '48.15',
        '48.16',
        '48.17',
        '48.23',
        '48.24',
        '48.25',
        '48.26',
        '48.27',
        '48.28',
        '48.29',
        '48.30',
        '48.31',
        '48.32',
        '48.33',
        '48.34',
        '48.35',
        '48.36',
        '48.37',
        '48.45',
        '48.55',
        '48.56',
        '48.57',
        '48.66',
        '48.67',
        '48.68',
        '48.69',
        '48.70',
        '48.71',
        '48.72',
        '48.73',
        '48.74',
        '48.75',
        '48.76',
        '48.77',
        '48.78',
        '48.79',
        '48.80',
        '48.81',
        '48.82',
        '48.83',
        '48.84',
        '48.85',
        '48.86',
        '48.87',
        '48.88',
        '48.89',
        '48.90',
        '48.91',
        '48.92',
        '48.93',
        '48.94',
        '48.95',
        '48.96',
        '48.97',
        '48.98',
        '48.99',
        '48.100',
        '48.101',
        '48.102',
        '48.103',
        '48.104',
        '48.105',
        '48.106',
        '48.107',
        '48.108',
        '48.109',
        '48.110',
        '48.111',
        '48.112',
        '48.113',
        '48.114',
        '48.115',
        '48.116',
        '48.117',
        '48.118',
        '48.119',
        '48.120',
        '48.121',
        '48.122',
        '48.123',
        '48.124',
        '48.125',
        '48.126',
        '48.127',
        '48.128',
        '48.129',
        '48.130',
        '48.131',
        '48.132',
        '48.133',
        '48.134',
        '48.135',
        '48.136',
        '48.137',
        '48.138',
        '48.139',
        '48.140',
        '48.141',
        '48.142',
        '48.143',
        '48.144',
        '48.145',
        '48.146',
        '48.147',

        '49',
      ].map((n) => rank('1.0.0-rc.' + n + edition));
      expect(sequence.every((value, i) => !i || value > sequence[i - 1]!)).toBe(true);
    }
    expect(rank('1.0.0-rc.22')).toBeGreaterThan(rank('1.0.0-rc.9'));
    expect(rank('1.0.0')).toBeGreaterThan(rank('1.0.0-rc.22'));
    expect(rank('1.0.1-rc.1')).toBeGreaterThan(rank('1.0.0'));
  });
});
