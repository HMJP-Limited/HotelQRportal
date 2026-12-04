import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  canonicalReportLink,
  clearReportLink,
  consumeReportLink,
  rememberReportLink,
} from '@hotelqr/report-ui/report-link';
const id = '55555555-5555-4555-8555-555555555555';
const owner = `/reports/library?report=${id}`;
const staff = `/reports?report=${id}`;
afterEach(() => vi.unstubAllGlobals());
describe('report notification sign-in destinations', () => {
  it('canonicalizes only the matching portal report link', () => {
    expect(canonicalReportLink('owner', `${owner}&secret=discard#unused`)).toBe(owner);
    expect(canonicalReportLink('staff', staff)).toBe(staff);
    expect(canonicalReportLink('staff', owner)).toBeNull();
    expect(canonicalReportLink('owner', staff)).toBeNull();
  });
  it('rejects external redirects, non-report paths and invalid report IDs', () => {
    for (const target of [
      `https://evil.test${owner}`,
      `//evil.test${owner}`,
      `/\\evil.test${owner}`,
      '/settings?report=' + id,
      '/reports/library?report=bad',
      '/reports/library',
    ]) {
      expect(canonicalReportLink('owner', target)).toBeNull();
    }
  });
  it('returns an owner to the exact invitation and property after login', () => {
    const link = '/access/staff-mcp?property=' + id + '&invitation=' + id;
    expect(canonicalReportLink('owner', link + '&extra=discard')).toBe(link);
    expect(canonicalReportLink('staff', link)).toBeNull();
    expect(canonicalReportLink('owner', 'https://other.invalid' + link)).toBeNull();
    expect(canonicalReportLink('owner', link.replace('invitation=', 'invalid='))).toBeNull();
  });
  it('retains each portal independently and consumes the link once', () => {
    const values = new Map<string, string>();
    const location = { pathname: '/reports/library', search: `?report=${id}` };
    vi.stubGlobal('window', {
      location,
      sessionStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
      },
    });
    rememberReportLink('owner');
    location.pathname = '/reports';
    rememberReportLink('staff');
    expect(consumeReportLink('owner')).toBe(owner);
    expect(consumeReportLink('owner')).toBeNull();
    expect(consumeReportLink('staff')).toBe(staff);
    rememberReportLink('staff');
    clearReportLink('staff');
    expect(consumeReportLink('staff')).toBeNull();
    values.set('hotelqr.owner.report-return', 'https://evil.test');
    expect(consumeReportLink('owner')).toBeNull();
  });
  it('keeps sign-in usable when storage is blocked', () => {
    vi.stubGlobal('window', {
      location: { pathname: '/reports', search: `?report=${id}` },
      get sessionStorage() {
        throw new Error('blocked');
      },
    });
    expect(() => rememberReportLink('staff')).not.toThrow();
    expect(consumeReportLink('staff')).toBeNull();
    expect(() => clearReportLink('staff')).not.toThrow();
  });
});
