import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

export interface ExecutionContextData {
  correlationId: string;
  propertyIds?: readonly string[];
  actorId?: string;
}

const context = new AsyncLocalStorage<ExecutionContextData>();
const safeId = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

/** Never put arbitrary header values, credentials or guest data into trace identifiers. */
export function correlationId(value?: unknown): string {
  return typeof value === 'string' && safeId.test(value) ? value : randomUUID();
}

export function executionContext(): ExecutionContextData | undefined {
  return context.getStore();
}

export function withExecutionContext<T>(value: ExecutionContextData, run: () => T): T {
  return context.run({ ...value, correlationId: correlationId(value.correlationId) }, run);
}

export function withCorrelation<T>(value: unknown, run: () => T): T {
  return withExecutionContext({ ...context.getStore(), correlationId: correlationId(value) }, run);
}

/** Propagate tracing to trusted integration endpoints, never a request's incoming auth headers. */
export const correlatedFetch: typeof fetch = (input, init) => {
  const current = context.getStore();
  if (!current) return fetch(input, init);
  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
  headers.set('x-correlation-id', current.correlationId);
  return fetch(input, { ...init, headers });
};

export function tracedJob<T extends object>(data: T): T & { correlationId: string } {
  return { ...data, correlationId: context.getStore()?.correlationId ?? randomUUID() };
}

/** Old/repeating jobs without a trace get a new valid ID; retries retain the persisted ID. */
export function withJobContext<T>(job: { data: unknown; id?: string }, run: () => T): T {
  const data = job.data && typeof job.data === 'object' ? job.data as Record<string, unknown> : {};
  return withCorrelation(data.correlationId ?? `job-${job.id ?? randomUUID()}`, run);
}
