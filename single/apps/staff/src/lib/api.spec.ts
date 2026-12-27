import { afterEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ token: 'old-access', hint: true, clear: vi.fn() }));
vi.mock('./auth.js', () => ({
  accessToken: () => state.token,
  hasSessionHint: () => state.hint,
  updateAccessToken: (value: string) => {
    state.token = value;
  },
  clearSession: state.clear,
}));
import { api } from './api.js';
describe('staff refresh coordination', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    state.token = 'old-access';
    state.hint = true;
    state.clear.mockClear();
  });
  it('shares one rotating-cookie refresh across concurrent requests and coordinates tabs', async () => {
    const lock = vi.fn(async (_name: string, fn: () => Promise<unknown>) => fn());
    vi.stubGlobal('navigator', { locks: { request: lock } });
    let refreshes = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, init?: RequestInit) => {
        if (path.endsWith('/auth/refresh')) {
          refreshes++;
          await new Promise((r) => setTimeout(r, 20));
          return Response.json({ accessToken: 'new-access' });
        }
        return new Headers(init?.headers).get('authorization') === 'Bearer new-access'
          ? Response.json({ ok: true })
          : Response.json({ error: { message: 'Expired' } }, { status: 401 });
      }),
    );
    expect(await Promise.all([api('/one'), api('/two'), api('/three')])).toEqual([
      { ok: true },
      { ok: true },
      { ok: true },
    ]);
    expect(refreshes).toBe(1);
    expect(lock).toHaveBeenCalledOnce();
    expect(state.clear).not.toHaveBeenCalled();
  });
  it('renews before a desktop checkout and sends the order just once', async () => {
    vi.stubGlobal('window', { hotelPOS: {} });
    vi.stubGlobal('navigator', {});
    state.token =
      'header.' + btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 10 })) + '.signature';
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push(url);
      if (url.endsWith('/refresh')) return Response.json({ accessToken: 'fresh' });
      expect(new Headers(init.headers).get('authorization')).toBe('Bearer fresh');
      return Response.json({ ok: true });
    });
    await Promise.all([api('/order', { method: 'POST', body: '{}' }), api('/heartbeat')]);
    expect(calls).toEqual(['/api/v1/auth/refresh', '/order', '/heartbeat']);
    expect(state.clear).not.toHaveBeenCalled();
  });
  it('keeps the session hint during a temporary refresh outage', async () => {
    vi.stubGlobal('navigator', {});
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string) =>
        Response.json(
          { error: { message: 'temporary' } },
          { status: path.endsWith('/auth/refresh') ? 503 : 401 },
        ),
      ),
    );
    await expect(api('/one')).rejects.toThrow('temporarily unavailable');
    expect(state.clear).not.toHaveBeenCalled();
  });
});
