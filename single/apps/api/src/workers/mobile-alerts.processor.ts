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
   FROM (SELECT DISTINCT "outletId","propertyId" FROM mobile_supervisor_due WHERE "startedAt">now()-interval '1 day'
    UNION SELECT after->>'outletId',"propertyId" FROM audit_logs WHERE action IN ('station.incident','station.settlement')
     AND "createdAt">now()-interval '7 days' AND after->>'status' IN ('open','assigned')
    UNION SELECT "targetId" ,"propertyId" FROM audit_logs WHERE action='mobile.help' AND "createdAt">now()-interval '30 minutes') q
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
      SET attempts=a.attempts+1,delivered=false,"retryAt"=now()+interval '3 minutes'
      WHERE a."retryAt"<=now() AND a.attempts<5 AND (NOT a.delivered OR a.attempts<3)
      RETURNING "orderId",kind,"startedAt"`;
    // One follow-up per unanswered request and current supervisor device.
    // Use a time bucket to bound retries if delivery fails. No guest or token data is stored.
    const reminders = await db.$queryRaw<{ reason: string }[]>`
      INSERT INTO audit_logs (id,"actorType","actorId","propertyId",action,"targetId","targetType",reason)
      SELECT concat('remind-',a.id,'-',${id}::text,'-',${userId}::text,'-',floor(extract(epoch from (now()-a."createdAt"))/300)),
       'system',${userId},a."propertyId",'mobile.help.reminder',${id},'device',a.id
      FROM audit_logs a JOIN outlets o ON o.id=a."targetId" AND o."propertyId"=a."propertyId"
      LEFT JOIN mobile_supervisor_settings m ON m."outletId"=o.id
      WHERE a.action='mobile.help' AND a."actorId"<>${userId} AND a."targetId"=${outletId}
       AND a."createdAt">now()-interval '30 minutes' AND coalesce(m.minutes,5)>0
       AND a."createdAt"<=now()-make_interval(mins=>coalesce(m.minutes,5))
       AND NOT EXISTS(SELECT 1 FROM audit_logs b WHERE b.reason=a.id AND
         (b.action='mobile.help.ack' OR (b.action='mobile.help.reminded' AND b."actorId"=${userId} AND b."targetId"=${id})))
      ON CONFLICT DO NOTHING RETURNING reason`;
    // Alert managers when due, then administrators after another response interval.
    // A revision supersedes all prior notes. Only the outlet identifier goes to push.
    const tasks = await db.$queryRaw<{ reason: string }[]>`
      WITH latest AS (
        SELECT DISTINCT ON(a.action,a."targetId") a.id,a.after,a."propertyId",a."createdAt"
        FROM audit_logs a INNER JOIN outlets o ON o.id=${outletId} AND a."propertyId"=o."propertyId"
        WHERE a.action IN ('station.incident','station.settlement') AND a.after->>'outletId'=o.id
          AND a."createdAt">now()-interval '7 days'
        ORDER BY a.action,a."targetId",a."createdAt" DESC,a.id DESC
      ), due AS (
        SELECT a.*, CASE WHEN (extract(epoch from now())*1000)::bigint >= (a.after->>'due')::bigint +
          60000*coalesce(m.minutes,15) THEN 2 ELSE 1 END AS stage
        FROM latest a LEFT JOIN mobile_supervisor_settings m ON m."outletId"=${outletId}
        WHERE a.after->>'status' IN ('open','assigned') AND coalesce(m.minutes,15)>0
         AND (a.after->>'due')::bigint<=(extract(epoch from now())*1000)::bigint
      )
      INSERT INTO audit_logs (id,"actorType","actorId","propertyId",action,"targetId","targetType",reason)
      SELECT concat('task-',a.id,'-',a.stage,'-',${id}::text,'-',${userId}::text,'-',floor(extract(epoch from now())/300)),
        'system',${userId},a."propertyId",'mobile.task.notice',${id},'device',concat(a.id,'-',a.stage)
      FROM due a WHERE EXISTS (SELECT 1 FROM role_assignments r WHERE r."userId"=${userId} AND r."propertyId"=a."propertyId"
        AND (r."outletId" IS NULL OR r."outletId"=${outletId})
        AND (r.role='property_admin' OR (r.role='group_admin' AND r."outletId" IS NULL) OR (r.role='manager' AND a.stage=1)))
        AND NOT EXISTS(SELECT 1 FROM audit_logs b WHERE b.action='mobile.task.sent' AND b.reason=concat(a.id,'-',a.stage)
        AND b."targetId"=${id} AND b."actorId"=${userId})
        AND (SELECT count(*) FROM audit_logs b WHERE b.action='mobile.task.notice' AND b.reason=concat(a.id,'-',a.stage)
        AND b."targetId"=${id} AND b."actorId"=${userId})<3
      ON CONFLICT DO NOTHING RETURNING reason`;
    if (!claimed.length && !reminders.length && !tasks.length) continue;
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
      if (result === 'accepted' && tasks.length)
        await db.auditLog.createMany({
          data: tasks.map(({ reason }) => ({
            actorType: 'system',
            actorId: userId,
            action: 'mobile.task.sent',
            targetType: 'device',
            targetId: id,
            reason,
          })),
        });
      if (reminders.length)
        await db.auditLog.createMany({
          data: reminders.map(({ reason }) => ({
            actorType: 'system',
            actorId: userId,
            action: 'mobile.help.reminded',
            targetType: 'device',
            targetId: id,
            reason,
          })),
        });
      await db.$executeRaw`UPDATE mobile_supervisor_alerts a SET delivered=true,"retryAt"=now()+interval '10 minutes'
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
