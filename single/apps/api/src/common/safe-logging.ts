import { correlationId, executionContext } from './execution-context.js';

/** Allowlist serializers: no headers, cookies, query strings, request/response bodies or secrets. */
export function safeRequest(request: { id?: unknown; method?: string; url?: string }) {
  return { id: request.id, method: request.method, path: request.url?.split('?')[0] };
}

export function safeError(error: unknown) {
  if (!error || typeof error !== 'object') return { type: 'Error' };
  const value = error as Record<string, unknown>;
  return {
    type: typeof value.name === 'string' ? value.name.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 64) : 'Error',
    code: typeof value.code === 'string' && /^[A-Z0-9_]{1,64}$/.test(value.code) ? value.code : undefined,
  };
}

export const safePinoOptions = {
  genReqId: (request: { headers: Record<string, unknown> }) => correlationId(request.headers['x-correlation-id']),
  mixin: () => ({ correlationId: executionContext()?.correlationId }),
  customProps: () => ({ correlationId: executionContext()?.correlationId }),
  serializers: {
    req: safeRequest,
    res: (response: { statusCode?: number }) => ({ statusCode: response.statusCode }),
    err: safeError,
  },
  redact: {
    paths: [
      'req.headers', 'req.body', 'req.query', 'res.headers',
      'password', 'secret', 'secretKey', 'clientSecret', 'accessToken', 'refreshToken',
      'authorization', 'cookie', 'credentials', 'credentialsEncrypted',
      '*.password', '*.secret', '*.secretKey', '*.clientSecret', '*.accessToken',
      '*.refreshToken', '*.authorization', '*.cookie', '*.credentials', '*.credentialsEncrypted',
    ],
    censor: '[REDACTED]',
  },
};
