import { describe, expect, it } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { checkDirectorCombination, checkDirectorRequest } from './director-access.js';
import { permits } from '../manager/oversight.controller.js';

const director = { role: 'director' };
const cashier = { role: 'cashier' };
const reports = '/api/v1/staff/oversight/:propertyId/';

describe('Director access', () => {
  it('limits guide library access to reads on dedicated routes', () => {
    for (const suffix of ['guides', 'guides/:guide']) {
      const path = '/api/v1/staff/hotel-controls/:propertyId/' + suffix;
      expect(() => checkDirectorRequest([director], 'GET', path)).not.toThrow();
      expect(() => checkDirectorRequest([director], 'POST', path)).toThrow(ForbiddenException);
      expect(() => checkDirectorRequest([director, cashier], 'GET', path)).toThrow(
        ForbiddenException,
      );
    }
  });

  it('permits multiple assignments without mixing operational and reporting-only duties', () => {
    expect(() => checkDirectorCombination('director', [director])).not.toThrow();
    expect(() => checkDirectorCombination('director', [cashier])).toThrow(ForbiddenException);
    expect(() => checkDirectorCombination('manager', [director])).toThrow(ForbiddenException);
    expect(() => checkDirectorCombination('manager', [cashier])).not.toThrow();
  });

  it('allows reports and personal security, including on shared terminals', () => {
    for (const path of ['report', 'options/:area', 'history/:id', 'directory'])
      expect(() => checkDirectorRequest([director], 'GET', reports + path)).not.toThrow();
    expect(() =>
      checkDirectorRequest([director], 'POST', '/api/v1/staff/mobile/terminal'),
    ).not.toThrow();
    expect(() => checkDirectorRequest([director], 'POST', '/api/v1/auth/logout')).not.toThrow();
  });

  it('allows only the director greeting routes and rejects mixed logins', () => {
    const root = '/api/v1/greetings/:property';
    for (const path of [root, root + '/card', root + '/export'])
      expect(() => checkDirectorRequest([director], 'GET', path)).not.toThrow();
    expect(() =>
      checkDirectorRequest([director], 'POST', root + '/campaigns/:id/:action'),
    ).not.toThrow();
    expect(() => checkDirectorRequest([director], 'POST', root + '/contacts')).toThrow();
    expect(() => checkDirectorRequest([director, cashier], 'GET', root)).toThrow();
  });
  it('rejects operational reads, mutations and mixed sessions', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'])
      expect(() => checkDirectorRequest([director], method, reports + 'snapshot')).toThrow(
        ForbiddenException,
      );
    for (const path of ['/api/v1/staff/orders', '/api/v1/admin/users', ''])
      expect(() => checkDirectorRequest([director], 'GET', path)).toThrow(ForbiddenException);
    expect(() => checkDirectorRequest([director, cashier], 'GET', reports + 'report')).toThrow(
      ForbiddenException,
    );
  });

  it('keeps prior overrides from granting filing or NRS privileges', () => {
    const old = {
      profile: 'custom' as const,
      grants: ['file', 'prepare', 'nrs'] as ('file' | 'prepare' | 'nrs')[],
      revision: 1,
    };
    for (const right of ['transactions', 'god', 'tax', 'export'] as const)
      expect(permits('director', old, right)).toBe(true);
    for (const right of old.grants) expect(permits('director', old, right)).toBe(false);
  });
});

it('allows legacy reads but prevents a director overriding the portal theme', () => {
  for (const method of ['GET'])
    expect(() =>
      checkDirectorRequest([director], method, '/api/v1/staff/workspace-theme'),
    ).not.toThrow();
  for (const path of [
    '/api/v1/staff/workspace-theme',
    '/api/v1/staff/workspace-theme/other',
    '/api/v1/staff/page-access',
  ])
    expect(() => checkDirectorRequest([director], 'PATCH', path)).toThrow(ForbiddenException);
});

it('allows directors to review and confirm corrections without granting general shift management', () => {
  const board = reports + 'staff-shifts';
  expect(() =>
    checkDirectorRequest([director], 'POST', board + '/corrections/review'),
  ).not.toThrow();
  for (const suffix of ['/:shiftId', '/:shiftId/end'])
    expect(() => checkDirectorRequest([director], 'POST', board + suffix)).toThrow(
      ForbiddenException,
    );
});

it('permits director paid corrections without giving general transaction authority', () => {
  const prefix = '/api/v1/staff/transactions/';
  for (const path of ['paid-reversals/:propertyId', 'paid-void']) {
    expect(() => checkDirectorRequest([director], 'POST', prefix + path)).not.toThrow();
    expect(() => checkDirectorRequest([director, cashier], 'POST', prefix + path)).toThrow(
      ForbiddenException,
    );
  }
  expect(() =>
    checkDirectorRequest([director], 'GET', prefix + 'paid-reversals/:propertyId'),
  ).not.toThrow();
  for (const path of ['item-void', 'delete', 'refund', 'paid-void/other'])
    expect(() => checkDirectorRequest([director], 'POST', prefix + path)).toThrow(
      ForbiddenException,
    );
});
