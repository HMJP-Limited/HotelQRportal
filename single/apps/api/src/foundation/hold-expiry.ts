import { Injectable, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { expireHolds } from './availability.js';
import { lock } from './finance.js';

@Injectable()
export class HoldExpiry {
  private readonly log = new Logger(HoldExpiry.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  constructor(private readonly db: PrismaClient) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.tick(), 60_000);
    this.timer.unref();
    void this.tick();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const due = await this.db.$queryRaw<{ property_id: string; delayed: boolean }[]>`
        select property_id,min(expires)<statement_timestamp()-interval '2 minutes' as delayed
        from hotel_bookings where state='Held' and expires<=statement_timestamp() group by property_id`;
      for (const row of due) {
        if (row.delayed) this.log.warn('Booking hold cleanup delayed by more than two minutes');
        try {
          await this.db.$transaction(async (tx) => {
            await lock(tx, row.property_id);
            await expireHolds(tx, row.property_id);
          });
        } catch {
          this.log.error('Booking hold cleanup failed. Will retry on the next pass.');
        }
      }
    } catch {
      this.log.error('Cannot check expired booking holds. Will retry on the next pass.');
    } finally {
      this.running = false;
    }
  }
}
