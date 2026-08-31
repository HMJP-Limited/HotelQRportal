import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { ConfigService } from '@nestjs/config';
import cookie from '@fastify/cookie';

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ trustProxy: true, logger: false }),
    { bufferLogs: true, rawBody: true },
  );

  app.useLogger(app.get(Logger));
  await app.register(cookie);

  const config = app.get(ConfigService);
  const port = Number(config.get<string>('PORT') ?? '3001');
  const host = config.get<string>('HOST') ?? '0.0.0.0';

  app.enableShutdownHooks();

  await app.listen(port, host);
  app.get(Logger).log(`API listening on http://${host}:${port}`);
}

void bootstrap().catch((error: unknown) => {
  console.error('API bootstrap failed', error);
  process.exitCode = 1;
});
