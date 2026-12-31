import { describe, expect, it } from 'vitest';
import { checkDirectorRequest } from './director-access.js';

describe('Hotel Director business actions', () => {
  const director = { role: 'director', scope: 'property' };
  const path = '/api/v1/staff/stocktaking/:property';
  it('requires a hotel assignment and keeps technical administration separate', () => {
    expect(() => checkDirectorRequest([director], 'POST', path)).not.toThrow();
    expect(() => checkDirectorRequest([director], 'POST', path + '/transactions')).not.toThrow();
    for (const assignment of [
      { ...director, outletId: 'bar' },
      { ...director, scope: 'unassigned' },
      { role: 'director' },
    ])
      expect(() => checkDirectorRequest([assignment], 'POST', path)).toThrow();
    for (const url of [
      '/api/v1/superadmin/updates',
      '/api/v1/admin/users',
      '/api/v1/admin/credentials',
    ])
      expect(() => checkDirectorRequest([director], 'POST', url)).toThrow();
  });
});
