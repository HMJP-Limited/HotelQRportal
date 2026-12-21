import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { firebase } from '../realtime/firebase.js';
import { ViewGuard, owned, parse } from './access.js';
import { dashboard } from './dashboard.js';
import { runWithTenantScope } from '../prisma/tenant-context.js';

export const clientSchema = z
  .object({
    appId: z.string().regex(/^1:\d+:android:[a-f0-9]+$/),
    senderId: z.string().regex(/^\d{5,20}$/),
    projectId: z.string().max(64),
    apiKey: z.string().regex(/^AIza[\w-]{35}$/),
  })
  .strict();
export function validateClient(value: unknown, project = process.env.FIREBASE_PROJECT_ID) {
  const config = parse(clientSchema, value);
  if (!project || config.projectId !== project || config.appId.split(':')[1] !== config.senderId)
    throw new BadRequestException(
      'Select the Hotel View Android app in the configured Firebase project.',
    );
  return config;
}
type Device = {
  id: string;
  owner_id: string;
  family: string;
  version: number;
  push_property: string;
  push_token: string;
  last_alert: string | null;
};
@Injectable()
export class OwnerAlerts {
  private timer?: NodeJS.Timeout;
  private running = false;
  private log = new Logger('HotelView');
  constructor(
    private db: PrismaClient,
    private guard: ViewGuard,
  ) {}
  onModuleInit() {
    if (process.env.FIREBASE_CREDENTIALS_FILE)
      this.timer = setInterval(() => {
        void this.poll().catch(() => this.log.warn('Alert poll unavailable'));
      }, 60000);
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  async poll() {
    if (this.running) return;
    this.running = true;
    try {
      const send = firebase();
      if (!send) return;
      const devices = await this.db.$queryRaw<
        Device[]
      >`UPDATE hotel_view_devices SET next_check=now()+interval '55 seconds' WHERE id IN (
       SELECT d.id FROM hotel_view_devices d JOIN staff_refresh_sessions s ON s.id=d.family
       JOIN hotel_view_options o ON o.property_id=d.push_property
       WHERE d.push_token IS NOT NULL AND NOT d.blocked AND d.token_hash IS NOT NULL
       AND o.firebase_config IS NOT NULL AND s."expiresAt">now() AND s."idleUntil">now() AND s."revokedAt" IS NULL
       AND next_check<=now() ORDER BY next_check LIMIT 30 FOR UPDATE OF d SKIP LOCKED)
       RETURNING id,owner_id,family,version,push_property,push_token,last_alert`;
      for (const d of devices) {
        try {
          const actor = await this.guard.verify(d);
          const p = d.push_property;
          const scope = await owned(this.db, actor);
          if (!scope.includes(p)) continue;
          const model = await runWithTenantScope(scope, () => dashboard(this.db, actor, p, {}));
          const events = model.alerts.filter((a) => !a.read).map((a) => a.event);
          const key = createHash('sha256').update(JSON.stringify(events)).digest('hex');
          if (d.last_alert === key) continue;
          const invalid =
            events.length > 0 &&
            (await send.send(
              d.push_token,
              { event: 'owner', outletId: '' },
              false,
              'com.hotelqr.hotelview',
            )) === 'invalid';
          await this.db
            .$executeRaw`UPDATE hotel_view_devices SET last_alert=${key},push_token=CASE WHEN ${invalid} THEN NULL ELSE push_token END
            WHERE id=${d.id} AND push_token=${d.push_token} AND family=${d.family} AND push_property=${p}`;
        } catch {
          this.log.warn('Could not check an owner installation');
        }
      }
    } finally {
      this.running = false;
    }
  }
}
