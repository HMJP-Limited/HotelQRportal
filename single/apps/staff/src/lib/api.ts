import { accessToken, clearSession, hasSessionHint, updateAccessToken } from './auth.js';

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
  if (response.status === 401 && hasSessionHint()) {
    const refreshed = await fetch('/api/v1/auth/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
      credentials: 'same-origin',
    });
    if (refreshed.ok) {
      const body = (await refreshed.json()) as { accessToken: string };
      updateAccessToken(body.accessToken);
      response = await request(path, init, body.accessToken);
    }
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
        }
      } else if (challenge?.error?.code === 'SSO_REAUTH_REQUIRED') {
        clearSession();
        window.location.assign('/login');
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
    const message = body?.error?.message ?? body?.message ?? `Request failed (${response.status})`;
    if (response.status === 401) {
      clearSession();
      window.location.assign('/login');
    }
    throw new ApiError(response.status, message);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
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
  return fetch(path, { ...init, headers, credentials: 'same-origin' });
}
