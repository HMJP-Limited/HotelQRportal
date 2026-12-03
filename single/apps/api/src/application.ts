import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import type { IncomingMessage } from 'node:http';
import type { Http2ServerRequest } from 'node:http2';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { ConfigService } from '@nestjs/config';
import cookie from '@fastify/cookie';
import { ValkeyIoAdapter } from './realtime/valkey-io.adapter.js';
import {
  CORRELATION_HEADER,
  correlationMiddleware,
  resolveCorrelationId,
} from './telemetry/correlation.js';
import { tenantContextMiddleware } from './prisma/tenant-context.js';
import { configureBrandUploadLimit } from './admin/brand-upload.js';

export async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({
      trustProxy: true,
      logger: false,
      genReqId: (request: IncomingMessage | Http2ServerRequest) =>
        resolveCorrelationId(request.headers[CORRELATION_HEADER]),
    }),
    { bufferLogs: true, rawBody: true },
  );

  app.useLogger(app.get(Logger));
  await app.register(cookie);
  const fastify = app.getHttpAdapter().getInstance();
  configureBrandUploadLimit(fastify);
  if (!fastify.hasContentTypeParser('application/x-www-form-urlencoded')) {
    fastify.addContentTypeParser(
      'application/x-www-form-urlencoded',
      { parseAs: 'string', bodyLimit: 16384 },
      (_req, body, done) => {
        const params = new URLSearchParams(String(body));
        if ([...params.keys()].some((k) => params.getAll(k).length !== 1))
          return done(new Error('Duplicate form parameter'));
        done(null, Object.fromEntries(params));
      },
    );
  }
  fastify.addHook('onRequest', (request, reply, done) =>
    correlationMiddleware(request.raw, reply.raw, () =>
      tenantContextMiddleware(request.raw, reply.raw, done),
    ),
  );
  fastify.addHook('onRequest', (request, reply, done) => {
    if (
      request.url.startsWith('/api/v1/auth/') ||
      request.url.startsWith('/api/v1/admin/') ||
      request.url.startsWith('/api/v1/superadmin/') ||
      request.url.startsWith('/api/v1/reports/')
    ) {
      reply.header('Cache-Control', 'no-store');
    }
    done();
  });

  const config = app.get(ConfigService);
  const port = Number(config.get<string>('PORT') ?? '3001');
  const host = config.get<string>('HOST') ?? '0.0.0.0';
  const realtimeAdapter = new ValkeyIoAdapter(
    app,
    config.get<string>('valkey.url') ?? 'redis://hotelqrportal-valkey:6379',
  );
  await realtimeAdapter.connect();
  app.useWebSocketAdapter(realtimeAdapter);

  app.enableShutdownHooks();

  await app.listen(port, host);
  app.get(Logger).log(`API listening on http://${host}:${port}`);
}
