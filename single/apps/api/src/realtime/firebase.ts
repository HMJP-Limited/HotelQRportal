import { sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

type Credentials = { project_id: string; client_email: string; private_key: string };
const oauth = 'https://oauth2.googleapis.com/token';
const scope = 'https://www.googleapis.com/auth/firebase.messaging';
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

export class FirebaseSender {
  private cached?: { token: string; until: number };
  private refreshing?: Promise<string>;

  constructor(private readonly account: Credentials) {
    if (
      !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(account.project_id) ||
      !account.client_email ||
      !account.private_key
    )
      throw Error('Invalid Firebase service account');
  }

  private async exchange() {
    const now = Math.floor(Date.now() / 1000);
    const claims = encode({
      iss: this.account.client_email,
      scope,
      aud: oauth,
      iat: now,
      exp: now + 3600,
    });
    const input = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + claims;
    // Sign the service assertion as RS256 using the account's RSA key.
    const signature = sign('RSA-SHA256', Buffer.from(input), this.account.private_key).toString(
      'base64url',
    );
    const response = await fetch(oauth, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: input + '.' + signature,
      }),
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
    });
    if (!response.ok) throw Error('Firebase authorization failed (' + response.status + ')');
    const { access_token, expires_in } = (await response.json()) as {
      access_token: string;
      expires_in: number;
    };
    if (!access_token || !Number.isFinite(expires_in))
      throw Error('Invalid Firebase authorization response');
    this.cached = { token: access_token, until: (now + expires_in - 120) * 1000 };
    return access_token;
  }

  private access() {
    if (this.cached && Date.now() < this.cached.until) return Promise.resolve(this.cached.token);
    return (this.refreshing ??= this.exchange().finally(() => {
      this.refreshing = undefined;
    }));
  }

  async send(
    target: string,
    data: { event: string; outletId: string; requestId?: string; department?: string },
    validateOnly = false,
    androidPackage:
      | 'com.hotelqr.staffnative'
      | 'com.hotelqr.hotelview'
      | 'com.hotelqr.sku' = 'com.hotelqr.staffnative',
  ): Promise<'accepted' | 'invalid'> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const auth = await this.access();
      const response = await fetch(
        'https://fcm.googleapis.com/v1/projects/' + this.account.project_id + '/messages:send',
        {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            validate_only: validateOnly,
            message: {
              ...(validateOnly ? { topic: 'hotelqr-validation' } : { token: target }),
              data,
              android: {
                priority: 'high',
                ttl: '120s',
                restricted_package_name: androidPackage,
              },
            },
          }),
          signal: AbortSignal.timeout(8000),
          redirect: 'error',
        },
      );
      if (response.ok) return 'accepted';
      const error = (await response.json().catch(() => ({}))) as {
        error?: { details?: { errorCode?: string }[] };
      };
      if (error.error?.details?.some((d) => d.errorCode === 'UNREGISTERED')) return 'invalid';
      if (response.status === 401 && attempt === 0) {
        if (this.cached?.token === auth) this.cached = undefined;
        continue;
      }
      if ((response.status === 429 || response.status >= 500) && attempt < 2) {
        const seconds =
          Number(response.headers.get('retry-after')) ||
          (response.status === 429 ? 60 : 2 ** attempt);
        if (seconds > 60 || seconds < 0 || (response.status === 429 && attempt > 0)) break;
        await wait(seconds * 1000 + Math.random() * 500);
        continue;
      }
      throw Error('Firebase rejected notification (' + response.status + ')');
    }
    throw Error('Firebase delivery unavailable');
  }
}

let sender: FirebaseSender | undefined;
export function firebase() {
  const file = process.env.FIREBASE_CREDENTIALS_FILE;
  if (!file) return undefined;
  if (!sender) {
    const account = JSON.parse(readFileSync(file, 'utf8')) as Credentials;
    if (account.project_id !== process.env.FIREBASE_PROJECT_ID)
      throw Error('Firebase project mismatch');
    sender = new FirebaseSender(account);
  }
  return sender;
}
