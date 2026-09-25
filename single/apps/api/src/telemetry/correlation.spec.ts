import { describe, expect, it } from 'vitest';
import type { Job } from 'bullmq';
import {
  CORRELATION_HEADER,
  CORRELATION_JOB_FIELD,
  correlatedJobData,
  correlatedPayload,
  correlationHeaders,
  currentCorrelationId,
  parseCorrelationId,
  resolveCorrelationId,
  runCorrelatedJob,
  runWithCorrelation,
} from './correlation.js';

describe('correlation propagation', () => {
  it('accepts bounded safe identifiers and rejects header injection', () => {
    expect(parseCorrelationId('request:hotel-42')).toBe('request:hotel-42');
    expect(parseCorrelationId('request\r\ninjected: true')).toBeUndefined();
    expect(parseCorrelationId('x'.repeat(129))).toBeUndefined();
  });

  it('reuses the framework request identifier when no client identifier was supplied', () => {
    expect(resolveCorrelationId(undefined, 'fastify-request-42')).toBe('fastify-request-42');
  });

  it('isolates nested asynchronous contexts', async () => {
    await runWithCorrelation('outer', async () => {
      expect(currentCorrelationId()).toBe('outer');
      await runWithCorrelation('inner', async () => {
        await Promise.resolve();
        expect(currentCorrelationId()).toBe('inner');
      });
      expect(currentCorrelationId()).toBe('outer');
    });
    expect(currentCorrelationId()).toBeUndefined();
  });

  it('propagates the current identifier to providers, jobs, and realtime payloads', () => {
    runWithCorrelation('flow-123', () => {
      expect(
        correlationHeaders({
          authorization: 'Bearer token',
          [CORRELATION_HEADER]: 'stale-flow',
        }).get(CORRELATION_HEADER),
      ).toBe('flow-123');
      expect(correlatedJobData({ orderId: 'order-1' })).toEqual({
        orderId: 'order-1',
        [CORRELATION_JOB_FIELD]: 'flow-123',
      });
      expect(correlatedPayload({ status: 'ready' })).toEqual({
        status: 'ready',
        correlationId: 'flow-123',
      });
    });
  });

  it('restores job metadata or generates a new identifier for scheduled work', () => {
    const inherited = { data: { [CORRELATION_JOB_FIELD]: 'http-456' } } as unknown as Job;
    expect(runCorrelatedJob(inherited, currentCorrelationId)).toBe('http-456');
    const scheduled = { data: {} } as unknown as Job;
    expect(runCorrelatedJob(scheduled, currentCorrelationId)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f-]{27}$/,
    );
  });
});
