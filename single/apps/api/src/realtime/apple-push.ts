import { connect } from 'node:http2';
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { MobileEvent } from './mobile-push.js';

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
export function appleSender(env = process.env) {
  const { HOTELQR_APNS_TEAM: team, HOTELQR_APNS_KEY: keyId, HOTELQR_APNS_P8: file } = env;
  if (!team || !keyId || !file || ![team, keyId].every((v) => /^[A-Z0-9]{10}$/.test(v))) return;
  const host =
    env.HOTELQR_APNS_SANDBOX === 'true'
      ? 'https://api.sandbox.push.apple.com'
      : 'https://api.push.apple.com';
  let bearer = '',
    expires = 0;
  return {
    async send(token: string, data: { event: MobileEvent | 'supervisor'; outletId: string }) {
      if (!/^[a-f0-9]{64}$/i.test(token)) return 'invalid';
      const now = Math.floor(Date.now() / 1000);
      if (now >= expires) {
        const jwt = encode({ alg: 'ES256', kid: keyId }) + '.' + encode({ iss: team, iat: now });
        const key = createPrivateKey(readFileSync(file));
        bearer =
          jwt +
          '.' +
          sign('sha256', Buffer.from(jwt), { key, dsaEncoding: 'ieee-p1363' }).toString(
            'base64url',
          );
        expires = now + 2700;
      }
      return new Promise<'accepted' | 'invalid'>((resolve, reject) => {
        const session = connect(host);
        const timer = setTimeout(() => finish(), 8000);
        function finish(outcome?: 'accepted' | 'invalid') {
          clearTimeout(timer);
          session.destroy();
          if (outcome) resolve(outcome);
          else reject(Error('Apple push unavailable'));
        }
        session.once('error', () => finish());
        const req = session.request({
          ':method': 'POST',
          ':path': '/3/device/' + token,
          authorization: 'bearer ' + bearer,
          'apns-topic': 'com.hotelqr.staffnative',
          'apns-push-type': 'alert',
          'apns-expiration': String(now + 120),
        });
        let status = 0,
          body = '';
        req
          .on('error', () => finish())
          .on('response', (h) => {
            status = Number(h[':status']);
          })
          .on('data', (chunk) => {
            body += chunk;
          })
          .on('end', () => {
            if (status === 200) return finish('accepted');
            if (status === 410 || (status === 400 && /"reason"\s*:\s*"BadDeviceToken"/.test(body)))
              return finish('invalid');
            finish();
          });
        req.end(
          JSON.stringify({
            aps: {
              alert: { title: 'HotelQR Staff', body: 'Open the staff inbox for an update.' },
              sound: 'default',
            },
            ...data,
          }),
        );
      });
    },
  };
}
export const applePush = appleSender();
