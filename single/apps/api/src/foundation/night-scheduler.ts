import { Injectable, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { startDueNights } from './lodging-date.js';
@Injectable()
export class NightScheduler {
  private timer?: NodeJS.Timeout;
  private readonly log = new Logger(NightScheduler.name);
  constructor(private readonly db: PrismaClient) {}
  onModuleInit() {
    const tick = () =>
      void startDueNights(this.db).catch(() =>
        this.log.error('Scheduled lodging audit start failed. Retrying next minute.'),
      );
    this.timer = setInterval(tick, 60000);
    this.timer.unref();
    tick();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
}
