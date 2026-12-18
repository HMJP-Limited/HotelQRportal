import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job, Queue } from 'bullmq';
import { PrismaClient } from '@prisma/client';
import { firebase } from '../realtime/firebase.js';
import { applePush } from '../realtime/apple-push.js';

type Destination = { id: string; outletId: string; userId: string; token: string };
type Sender = {
  send(token: string, data: { event: 'supervisor'; outletId: string }): Promise<string>;
};
export async function escalate(
  db: PrismaClient,
  android: Sender | undefined = firebase(),
  apple: Sender | undefined = applePush,
) {
  await db.$executeRaw`DELETE FROM mobile_supervisor_alerts WHERE "retryAt"<now()-interval '2 days'`;
  if (!android && !apple) return;
  // A device can change operators. Bind every delivery to its current live session and assignment.
  const destinations = await db.$queryRaw<Destination[]>`
   SELECT DISTINCT ON(d.id,q."outletId") d.id,q."outletId",s."userId",s."mobilePushToken" AS token
   FROM (SELECT DISTINCT "outletId","propertyId" FROM mobile_supervisor_due WHERE "startedAt">now()-interval '1 day') q
   JOIN properties p ON p.id=q."propertyId"
   JOIN staff_devices d ON d."propertyId"=p.id AND d.status<>'blocked'
    AND (d.terminal->>'outletId' IS NULL OR d.terminal->>'outletId' IN ('',q."outletId"))
    AND (NOT p."approvedMobileOnly" OR d.status='approved')
   JOIN staff_refresh_sessions s ON s."mobileDeviceId"=d.id AND s.id=(SELECT recent.id FROM staff_refresh_sessions recent
       WHERE recent."mobileDeviceId"=d.id ORDER BY recent."createdAt" DESC,recent.id DESC LIMIT 1)
    AND s."mobilePlatform"=d.platform AND s."revokedAt" IS NULL AND s."expiresAt">now() AND s."idleUntil">now()
   JOIN users u ON u.id=s."userId" AND u.status='active'
   JOIN role_assignments a ON a."userId"=u.id AND a."propertyId"=p.id
    AND ((a.role IN ('manager','property_admin') AND (a."outletId" IS NULL OR a."outletId"=q."outletId"))
     OR (a.role='group_admin' AND a."outletId" IS NULL))
   WHERE (d.platform='android' AND s."mobilePushToken" LIKE 'fcm:%')
      OR (d.platform='ios' AND s."mobilePushToken" LIKE 'apns:%')
   ORDER BY d.id,q."outletId",s."createdAt" DESC`;
  let failed = 0;
  for (const { id, outletId, userId, token } of destinations) {
    const provider = token.startsWith('fcm:') ? android : apple;
    if (!provider) continue;
    // A single atomic lease groups all currently due tickets per device and outlet.
    const claimed = await db.$queryRaw<{ orderId: string; kind: string; startedAt: Date }[]>`
      INSERT INTO mobile_supervisor_alerts AS a ("orderId",kind,"startedAt","deviceId","userId","retryAt")
      SELECT "orderId",kind,"startedAt",${id},${userId},now()+interval '3 minutes' FROM mobile_supervisor_due
      WHERE "outletId"=${outletId} AND "startedAt">now()-interval '1 day'
      AND NOT EXISTS (SELECT 1 FROM mobile_alert_reads r WHERE r."userId"=${userId} AND
       r."outletId"=${outletId} AND r.kind='supervisor_'||mobile_supervisor_due.kind AND
       r."orderId"=mobile_supervisor_due."orderId" AND r."seenAt">=mobile_supervisor_due."startedAt")
      ORDER BY "orderId",kind
      ON CONFLICT ("orderId",kind,"startedAt","deviceId","userId") DO UPDATE
      SET attempts=a.attempts+1,"retryAt"=now()+interval '3 minutes'
      WHERE NOT a.delivered AND a."retryAt"<=now() AND a.attempts<5
      RETURNING "orderId",kind,"startedAt"`;
    if (!claimed.length) continue;
    try {
      const result = await provider.send(token.slice(token.indexOf(':') + 1), {
        event: 'supervisor',
        outletId,
      });
      if (result === 'invalid') {
        await db.staffRefreshSession.updateMany({
          where: { mobilePushToken: token, mobileDeviceId: id, userId },
          data: { mobilePushToken: null },
        });
        continue;
      }
      await db.$executeRaw`UPDATE mobile_supervisor_alerts a SET delivered=true
        FROM jsonb_to_recordset(${JSON.stringify(claimed)}::jsonb) AS b("orderId" text, kind text, "startedAt" timestamp)
        WHERE a."deviceId"=${id} AND a."userId"=${userId} AND a."orderId"=b."orderId"
          AND a.kind=b.kind AND a."startedAt"=b."startedAt"`;
    } catch {
      failed++;
    }
  }
  if (failed) throw Error('Escalation delivery incomplete');
}

@Processor('mobile-alerts')
export class MobileAlerts extends WorkerHost {
  constructor(
    private db: PrismaClient,
    @InjectQueue('mobile-alerts') private queue: Queue,
  ) {
    super();
  }
  async onModuleInit() {
    await this.queue.add(
      'review',
      {},
      {
        repeat: { every: 60000 },
        jobId: 'mobile-attention',
        removeOnComplete: 60,
        removeOnFail: 100,
      },
    );
  }
  async process(job: Job) {
    const scheduled = Number(job.id?.split(':').at(-1)) || job.timestamp + job.delay;
    if (Date.now() - scheduled > 300000) return;
    await escalate(this.db);
  }
}
