import { afterEach, beforeEach, vi, it, expect } from 'vitest';
import { captureNativeRequest, returnToNative } from './native-transfer.js';
import { clearSession } from './auth.js';
vi.mock('./auth.js', () => ({
  accessToken: () => 'browser-token',
  currentUser: () => ({ email: 'tester@example.invalid' }),
  clearSession: vi.fn(),
}));
const challenge = 'a'.repeat(64),
  state = 'b'.repeat(64),
  code = 'c'.repeat(64);
const assign = vi.fn(),
  confirm = vi.fn(),
  post = vi.fn(),
  replaceState = vi.fn();
beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => storage.get(k),
    setItem: (k: string, v: string) => storage.set(k, v),
    removeItem: (k: string) => storage.delete(k),
  });
  vi.stubGlobal('location', {
    pathname: '/login',
    hash: '#native_challenge=' + challenge + '&native_state=' + state,
    assign,
  });
  vi.stubGlobal('history', { replaceState });
  vi.stubGlobal('window', { confirm });
  vi.stubGlobal('fetch', post);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  vi.useRealTimers();
});
it('returns a one-time code to the native app only after explicit confirmation', async () => {
  captureNativeRequest();
  expect(replaceState).toHaveBeenCalledWith(null, '', '/login');
  confirm.mockReturnValue(true);
  post.mockResolvedValue(new Response(JSON.stringify({ code })));
  expect(await returnToNative()).toBe(true);
  expect(post).toHaveBeenCalledWith(
    '/api/v1/auth/native/transfer',
    expect.objectContaining({ body: JSON.stringify({ challenge }) }),
  );
  expect(assign).toHaveBeenCalledWith('hotelqr-native://signin?state=' + state + '&code=' + code);
  expect(clearSession).toHaveBeenCalledOnce();
  expect(await returnToNative()).toBe(false);
});
it('keeps a normal browser session on cancel, expiry or invalid input', async () => {
  vi.useFakeTimers();
  captureNativeRequest();
  confirm.mockReturnValue(false);
  expect(await returnToNative()).toBe(false);
  confirm.mockReturnValue(true);
  captureNativeRequest();
  vi.advanceTimersByTime(301000);
  expect(await returnToNative()).toBe(false);
  location.hash = '#native_challenge=abc';
  captureNativeRequest();
  expect(await returnToNative()).toBe(false);
  expect(post).not.toHaveBeenCalled();
  expect(clearSession).not.toHaveBeenCalled();
});
