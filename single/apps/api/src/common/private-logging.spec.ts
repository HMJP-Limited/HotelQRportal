import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { privateLogPaths, privateRequestSerializer } from './private-logging.js';
describe('staff access log confidentiality', () => {
  it('keeps request diagnostics while excluding OAuth codes, PINs, photos, client secrets and session material', () => {
    let output = '';
    const logger = pino(
      {
        serializers: { req: privateRequestSerializer },
        redact: { paths: privateLogPaths, censor: '[Redacted]' },
      },
      {
        write: (value) => {
          output += value;
        },
      },
    );
    logger.info(
      {
        req: {
          id: 'request-1',
          method: 'POST',
          url: '/api/v1/auth/sso/callback?code=provider-private-code&state=private-state',
          headers: {
            authorization: 'Bearer private-access',
            cookie: 'private-cookie',
            'x-step-up-token': 'private-proof',
          },
          body: {
            pin: 'private-pin',
            clientSecret: 'private-client-secret',
            photoDataUrl: 'private-photo',
          },
        },
        res: {
          statusCode: 302,
          headers: {
            location: '/sso/callback?code=private-exchange-code',
            'set-cookie': 'private-refresh',
          },
          body: { enrollment: { secret: 'private-enrollment' } },
        },
        correlationId: 'request-1',
      },
      'request completed',
    );
    expect(output).toContain('/api/v1/auth/sso/callback');
    expect(output).toContain('request-1');
    expect(output).toContain('POST');
    for (const value of [
      'provider-private-code',
      'private-state',
      'private-access',
      'private-cookie',
      'private-proof',
      'private-pin',
      'private-client-secret',
      'private-photo',
      'private-exchange-code',
      'private-refresh',
      'private-enrollment',
    ])
      expect(output).not.toContain(value);
  });
});
