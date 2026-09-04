import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/public.decorator.js';

@Controller('health')
export class HealthController {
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
  ready() {
    return { status: 'ready' };
  }
}
