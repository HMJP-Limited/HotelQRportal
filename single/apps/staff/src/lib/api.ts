import { accessToken, clearSession, refreshToken, updateTokens } from './auth.js';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response = await request(path, init, accessToken());
  if (response.status === 401 && refreshToken()) {
    const refreshed = await fetch('/api/v1/auth/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: refreshToken() }),
    });
    if (refreshed.ok) {
      const body = (await refreshed.json()) as { accessToken: string; refreshToken: string };
      updateTokens(body.accessToken, body.refreshToken);
      response = await request(path, init, body.accessToken);
    }
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as any;
    const message = body?.error?.message ?? body?.message ?? `Request failed (${response.status})`;
    if (response.status === 401) {
      clearSession();
      window.location.assign('/staff/login');
    }
    throw new ApiError(response.status, message);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export async function download(path: string) {
  const response = await request(path, {}, accessToken());
  if (!response.ok) throw new ApiError(response.status, 'Download failed');
  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') ?? '';
  const fileName = disposition.match(/filename="([^"]+)"/)?.[1] ?? 'hotelqr-cards.pdf';
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}

function request(path: string, init: RequestInit, token: string | null) {
  const headers = new Headers(init.headers);
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
  return fetch(path, { ...init, headers });
}
