import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Job } from 'bullmq';

export const CORRELATION_HEADER = 'x-correlation-id';
export const CORRELATION_JOB_FIELD = '__correlationId';

const correlationStorage = new AsyncLocalStorage<string>();
const safeCorrelationId = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export function parseCorrelationId(value: unknown): string | undefined {
  const candidate = Array.isArray(value) ? value[0] : value;
  if (typeof candidate !== 'string') return undefined;
  const trimmed = candidate.trim();
  return safeCorrelationId.test(trimmed) ? trimmed : undefined;
}

export function resolveCorrelationId(...candidates: unknown[]): string {
  for (const candidate of candidates) {
    const parsed = parseCorrelationId(candidate);
    if (parsed) return parsed;
  }
  return randomUUID();
}

export function currentCorrelationId(): string | undefined {
  return correlationStorage.getStore();
}

export function ensureCorrelationId(): string {
  return currentCorrelationId() ?? resolveCorrelationId();
}

export function runWithCorrelation<T>(candidate: unknown, callback: () => T): T {
  return correlationStorage.run(resolveCorrelationId(candidate), callback);
}

export function correlationHeaders(headers?: ConstructorParameters<typeof Headers>[0]): Headers {
  const result = new Headers(headers);
  result.set(CORRELATION_HEADER, ensureCorrelationId());
  return result;
}

export function correlatedJobData<T extends Record<string, unknown>>(
  data: T,
): T & { [CORRELATION_JOB_FIELD]: string } {
  return { ...data, [CORRELATION_JOB_FIELD]: ensureCorrelationId() };
}

export function runCorrelatedJob<T>(job: Job, callback: () => T): T {
  const data = job.data as Record<string, unknown> | null;
  return runWithCorrelation(data?.[CORRELATION_JOB_FIELD], callback);
}

export function correlatedPayload<T>(
  payload: T,
  correlationId = ensureCorrelationId(),
): T & { correlationId: string } {
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    return { ...payload, correlationId };
  }
  return { data: payload, correlationId } as unknown as T & {
    correlationId: string;
  };
}

type CorrelatedRequest = IncomingMessage & { id?: unknown };

export function correlationMiddleware(
  request: CorrelatedRequest,
  response: ServerResponse,
  next: () => void,
) {
  const id = resolveCorrelationId(request.headers[CORRELATION_HEADER], request.id);
  response.setHeader(CORRELATION_HEADER, id);
  runWithCorrelation(id, next);
}
