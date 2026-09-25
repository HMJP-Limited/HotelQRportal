import {
  clearOwnerSession,
  hasOwnerSessionHint,
  ownerAccessToken,
  updateOwnerAccessToken,
} from './auth.js';

export class OwnerApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

let refreshInFlight: Promise<string | null> | null = null;

async function refreshOwnerSession() {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const refreshed = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
        credentials: 'same-origin',
      });
      if (!refreshed.ok) return null;
      const session = (await refreshed.json()) as { accessToken: string };
      updateOwnerAccessToken(session.accessToken);
      return session.accessToken;
    })().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

export async function ownerApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response = await request(path, init, ownerAccessToken());
  if (response.status === 401 && hasOwnerSessionHint()) {
    const accessToken = await refreshOwnerSession();
    if (accessToken) response = await request(path, init, accessToken);
  }

  if (response.status === 403) {
    const denied = (await response
      .clone()
      .json()
      .catch(() => null)) as { error?: { code?: string } } | null;
    if (denied?.error?.code === 'STEP_UP_REQUIRED') {
      const code = window.prompt('Enter your authenticator or one-time recovery code');
      if (code?.trim()) {
        const verified = await request(
          '/api/v1/auth/mfa/step-up',
          { method: 'POST', body: JSON.stringify({ code: code.trim() }) },
          ownerAccessToken(),
        );
        if (verified.ok) {
          const proof = (await verified.json()) as { stepUpToken: string };
          const headers = new Headers(init.headers);
          headers.set('x-step-up-token', proof.stepUpToken);
          response = await request(path, { ...init, headers }, ownerAccessToken());
        }
      }
    }
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      message?: string;
      error?: { message?: string };
    } | null;
    if (response.status === 401) {
      clearOwnerSession();
      window.history.replaceState({}, '', '/login');
      window.location.reload();
    }
    throw new OwnerApiError(
      response.status,
      body?.error?.message ?? body?.message ?? `Request failed (${response.status})`,
    );
  }
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}

function request(path: string, init: RequestInit, token: string | null) {
  const headers = new Headers(init.headers);
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
  return fetch(path, { ...init, headers, credentials: 'same-origin' });
}
