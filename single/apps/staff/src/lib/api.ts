import { assistance, endAssistance } from './assistance.js';
import { rememberReportLink } from '@hotelqr/report-ui/report-link';
import {
  currentUser,
  accessToken,
  clearSession,
  hasSessionHint,
  updateAccessToken,
} from './auth.js';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly repeat?: {
      token: string;
      count: number;
      matches: import('./repeat-check.js').Match[];
    },
  ) {
    super(message);
  }
}

let refreshInFlight: Promise<string | null> | null = null;
export function refreshStaffAccessToken(): Promise<string | null> {
  if (assistance) return Promise.resolve(null);
  if (!refreshInFlight) {
    const refresh = async () => {
      const response = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
        credentials: 'same-origin',
      });
      if (response.status === 401 || response.status === 403) return null;
      if (!response.ok)
        throw new ApiError(
          response.status,
          'Session refresh is temporarily unavailable. Please try again.',
        );
      const body = (await response.json()) as { accessToken?: string };
      if (typeof body.accessToken !== 'string' || !body.accessToken || !hasSessionHint())
        return null;
      updateAccessToken(body.accessToken);
      return body.accessToken;
    };
    refreshInFlight = (async () =>
      typeof navigator !== 'undefined' && navigator.locks
        ? await navigator.locks.request('hotelqr.staff.refresh', refresh)
        : await refresh())().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight!;
}

async function apiResponse(path: string, init: RequestInit = {}): Promise<Response> {
  if (assistance) {
    if ((init.method ?? 'GET').toUpperCase() !== 'GET' || !path.startsWith('/api/v1/staff/'))
      throw new ApiError(403, 'Read-only assistance. Ask the staff member to perform this action.');
    const headers = new Headers(init.headers);
    headers.set('Authorization', 'Bearer ' + assistance.token);
    const response = await fetch(path, {
      ...init,
      headers,
      credentials: 'omit',
      cache: 'no-store',
    });
    if (response.status === 401) endAssistance();
    if (!response.ok) throw new ApiError(response.status, 'Unavailable in this staff view.');
    return response;
  }
  let initialToken = accessToken();
  if (typeof window !== 'undefined' && window.hotelPOS && initialToken && hasSessionHint()) {
    // Only a scheduling hint. Authentication and session expiry stay server-side.
    let exp = 0;
    try {
      exp = JSON.parse(atob(initialToken.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))).exp;
    } catch {
      /* Unknown token format uses normal 401 handling. */
    }
    if (exp && exp * 1000 <= Date.now() + 45000) {
      const next = await refreshStaffAccessToken();
      if (!next) {
        clearSession();
        window.location.assign('/login');
        throw new ApiError(401, 'Sign in again.');
      }
      initialToken = next;
    }
  }
  let response = await request(path, init, initialToken);
  if (response.status === 401 && hasSessionHint()) {
    const currentToken = accessToken();
    const refreshed =
      currentToken && currentToken !== initialToken
        ? currentToken
        : await refreshStaffAccessToken();
    if (refreshed) response = await request(path, init, refreshed);
  }

  if (response.status === 403) {
    const denied = (await response
      .clone()
      .json()
      .catch(() => null)) as any;
    if (denied?.error?.code === 'STEP_UP_REQUIRED') {
      let verified = await request(
        '/api/v1/auth/mfa/step-up',
        { method: 'POST', body: '{}' },
        accessToken(),
      );
      const challenge = (await verified
        .clone()
        .json()
        .catch(() => null)) as any;
      if (challenge?.error?.code === 'MFA_CODE_REQUIRED') {
        const code = await promptForStepUpCode();
        if (code) {
          verified = await request(
            '/api/v1/auth/mfa/step-up',
            { method: 'POST', body: JSON.stringify({ code }) },
            accessToken(),
          );
          if (!verified.ok) {
            const failure = await verified.json().catch(() => null);
            throw new ApiError(
              verified.status,
              failure?.error?.message ?? 'Verification failed. Please try again.',
            );
          }
        } else {
          throw new ApiError(403, 'Verification cancelled. No changes were made.');
        }
      } else if (challenge?.error?.code === 'SSO_REAUTH_REQUIRED') {
        rememberReportLink('staff');
        clearSession();
        window.location.assign('/login');
      }
      if (!verified.ok) {
        throw new ApiError(
          403,
          'Verification did not complete. Retry with a fresh code or sign in again.',
        );
      }
      if (verified.ok) {
        const proof = (await verified.json()) as { stepUpToken: string };
        const headers = new Headers(init.headers);
        headers.set('x-step-up-token', proof.stepUpToken);
        response = await request(path, { ...init, headers }, accessToken());
      }
    }
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as any;
    if (
      body?.error?.code === 'BUSINESS_REVIEW' &&
      body.error.details?.id &&
      typeof document !== 'undefined'
    ) {
      const actor = currentUser()?.id;
      const { id, property } = body.error.details;
      if (
        (await approvalWait(property, id)) &&
        actor &&
        actor === currentUser()?.id &&
        !init.signal?.aborted
      )
        return apiResponse(path, init);
    }
    const message = body?.error?.message ?? body?.message ?? `Request failed (${response.status})`;
    if (response.status === 401) {
      rememberReportLink('staff');
      clearSession();
      window.location.assign('/login');
    }
    throw new ApiError(
      response.status,
      message,
      body?.error?.code === 'CHECK_REPEAT' ? body.error.details : undefined,
    );
  }
  return response;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await apiResponse(path, init);
  return response.status === 204 ? (undefined as T) : (response.json() as Promise<T>);
}

function promptForStepUpCode(): Promise<string | null> {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'staff-step-up';
    dialog.setAttribute('aria-labelledby', 'staff-step-up-title');

    const form = document.createElement('form');
    form.method = 'dialog';
    const eyebrow = document.createElement('span');
    eyebrow.className = 'staff-eyebrow';
    eyebrow.textContent = 'Confirm it is you';
    const title = document.createElement('h2');
    title.id = 'staff-step-up-title';
    title.textContent = 'Security check';
    const copy = document.createElement('p');
    copy.textContent =
      'This sensitive action needs a fresh authenticator or one-time recovery code.';
    const label = document.createElement('label');
    label.textContent = 'Authenticator or recovery code';
    const input = document.createElement('input');
    input.name = 'code';
    input.inputMode = 'text';
    input.autocomplete = 'one-time-code';
    input.maxLength = 14;
    input.pattern =
      '(?:[0-9]{6}|[A-HJ-NP-Za-hj-np-z2-9]{4}-[A-HJ-NP-Za-hj-np-z2-9]{4}-[A-HJ-NP-Za-hj-np-z2-9]{4})';
    input.required = true;
    input.placeholder = '000000 or recovery code';
    label.append(input);
    const actions = document.createElement('div');
    actions.className = 'staff-step-up__actions';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = 'Cancel';
    const confirm = document.createElement('button');
    confirm.type = 'submit';
    confirm.textContent = 'Verify and continue';
    actions.append(cancel, confirm);
    form.append(eyebrow, title, copy, label, actions);
    dialog.append(form);
    document.body.append(dialog);

    let completed = false;
    const finish = (value: string | null) => {
      if (completed) return;
      completed = true;
      dialog.close();
      dialog.remove();
      resolve(value);
    };
    cancel.addEventListener('click', () => finish(null));
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      finish(null);
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (input.reportValidity()) finish(input.value.trim());
    });
    dialog.showModal();
    input.focus();
  });
}

export async function fetchPrintPdf(path: string) {
  const response = await apiResponse(path);
  if (!response.headers.get('content-type')?.startsWith('application/pdf')) {
    throw new Error('The printable document is unavailable. Try again.');
  }
  const name = response.headers
    .get('content-disposition')
    ?.match(/filename="([a-z0-9._-]+)\.pdf"/i)?.[1];
  return {
    blob: await response.blob(),
    name,
    zone: response.headers.get('X-Order-Timezone') ?? undefined,
    repeat: response.headers.get('X-Order-Copy') === '1',
    copies: Number(response.headers.get('X-Order-Copies')),
  };
}

export async function fetchStaffBlob(path: string) {
  return (await apiResponse(path)).blob();
}

export async function download(path: string, init: RequestInit = {}) {
  const response = await apiResponse(path, init);
  let blob: Blob;
  try {
    blob = await response.blob();
  } catch {
    throw new Error('Download was interrupted. Please retry the export.');
  }
  if (init.signal?.aborted) throw new DOMException('Download cancelled', 'AbortError');
  const disposition = response.headers.get('content-disposition') ?? '';
  const fileName = disposition.match(/filename="([^"]+)"/)?.[1] ?? 'hotelqr-cards.pdf';
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}

async function request(path: string, init: RequestInit, token: string | null) {
  const headers = new Headers(init.headers);
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
  const response = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  // This authenticated endpoint returns 401 for a rejected current password as well
  // as for an expired JWT. Preserve the session only for that specific validation error.
  if (
    response.status === 401 &&
    path === '/api/v1/auth/password/change' &&
    init.method === 'POST'
  ) {
    const rejection = (await response
      .clone()
      .json()
      .catch(() => null)) as { message?: string } | null;
    if (rejection?.message === 'Current password is incorrect') {
      throw new ApiError(401, 'Current password is incorrect. Check it and try again.');
    }
  }
  return response;
}

function approvalWait(property: string, id: string): Promise<boolean> {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'staff-step-up';
    const title = document.createElement('h2'),
      message = document.createElement('p'),
      link = document.createElement('a'),
      actions = document.createElement('div'),
      close = document.createElement('button'),
      retry = document.createElement('button');
    title.textContent = 'Awaiting business approval';
    message.textContent =
      'Request ' +
      id +
      ' is pending. Leave this window open to complete the original action when approved.';
    link.href = '/business-approvals?hotel=' + encodeURIComponent(property);
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'View approval inbox';
    actions.className = 'staff-step-up__actions';
    close.textContent = 'Close without posting';
    retry.textContent = 'Check decision';
    const done = (ok: boolean) => {
      dialog.close();
      dialog.remove();
      resolve(ok);
    };
    close.onclick = () => done(false);
    dialog.oncancel = () => done(false);
    retry.onclick = async () => {
      retry.disabled = true;
      try {
        const r = await api<{ tickets: { id: string; state: string }[] }>(
          '/api/v1/staff/business-approvals/' + encodeURIComponent(property),
        );
        const state = r.tickets.find((t) => t.id === id)?.state;
        if (state === 'Approved') {
          message.textContent = 'Approved. Confirm the original action to run it once.';
          retry.textContent = 'Complete action';
          retry.onclick = () => done(true);
        } else
          message.textContent =
            'Status · ' + (state ?? 'Unavailable') + '. No action has been posted.';
      } catch (e) {
        message.textContent = (e as Error).message;
      } finally {
        retry.disabled = false;
      }
    };
    actions.append(close, retry);
    dialog.append(title, message, link, actions);
    document.body.append(dialog);
    dialog.showModal();
  });
}
