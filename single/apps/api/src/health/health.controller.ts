import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { Public } from '../auth/public.decorator.js';

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaClient) {}

  @Public()
  @Get()
  check() {
    return {
      status: 'ok',
      service: 'hotelqr-api',
      timestamp: new Date().toISOString(),
      version: process.env.HOTELQR_VERSION ?? process.env.npm_package_version ?? 'dev',
    };
  }

  @Public()
  @Get('ready')
  async ready() {
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.prisma.$queryRaw`SELECT 1`,
        new Promise<never>((_, reject) => {
          deadline = setTimeout(() => reject(new Error('Readiness deadline exceeded')), 3000);
        }),
      ]);
    } catch {
      throw new ServiceUnavailableException('Database is unavailable');
    } finally {
      clearTimeout(deadline);
    }
    return { status: 'ready' };
  }
}
