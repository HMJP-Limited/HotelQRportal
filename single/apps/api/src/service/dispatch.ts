import { Injectable, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { firebase } from '../realtime/firebase.js';
import { OrderService } from '../order/order.service.js';
import { teamSchema } from './teams.js';

@Injectable()
export class DepartmentDispatch {
  private timer?: NodeJS.Timeout;
  private working = false;
  private log = new Logger('DepartmentDispatch');
  constructor(
    private db: PrismaClient,
    private orders: OrderService,
  ) {}
  onModuleInit() {
    if (process.env.NODE_ENV !== 'test')
      this.timer = setInterval(() => void this.tick(), 15000).unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  async tick() {
    if (this.working) return;
    this.working = true;
    try {
      await this.db
        .$executeRaw`UPDATE service_requests r SET status='open',"updatedAt"=now() FROM order_items i JOIN active_orders o ON o.id=i."orderId"
 WHERE r."paidItemId"=i.id AND r.status='scheduled' AND o.status IN ('placed','accepted','preparing','ready','out_for_delivery','delivered','collected') AND o."releaseAt"<=now()`;
      await this.db
        .$executeRaw`UPDATE service_requests r SET "escalatedAt"=now() WHERE status in ('open','claimed') AND "escalatedAt" IS NULL AND COALESCE("requestedFor",GREATEST("createdAt",COALESCE((select o."releaseAt" from active_orders o join order_items i on i."orderId"=o.id where i.id=r."paidItemId"),"createdAt"))+make_interval(mins=>coalesce((select minutes from service_teams t where t."outletId"=r."outletId" and t.team=coalesce(r.routed,r."serviceTeam")),15)))<=now()`;
      // Service-only orders have no kitchen actor. Keep financial completion and delivery under staff control.
      const ready = await this.db.$queryRaw<
        { id: string; status: string }[]
      >`select o.id,o.status from active_orders o where o.status in ('placed','accepted','preparing') and (o."releaseAt" is null or o."releaseAt"<=now())
 and exists(select 1 from order_items i join service_requests r on r."paidItemId"=i.id where i."orderId"=o.id and r.status='completed')
 and not exists(select 1 from order_items i left join service_requests r on r."paidItemId"=i.id where i."orderId"=o.id and i.status not in ('cancelled','voided') and r.status is distinct from 'completed') limit 30`;
      for (const row of ready) {
        const next = ['placed', 'accepted', 'preparing', 'ready'];
        for (const step of next.slice(next.indexOf(row.status) + 1)) {
          try {
            await this.orders.transitionStatus(
              row.id,
              step,
              'system',
              undefined,
              'Service Centre completed all tasks',
            );
          } catch {
            this.log.warn('Service status changed, checking again on next cycle');
            break;
          }
        }
      }
      await this.db
        .$executeRaw`delete from service_photos f using service_requests r where f.request=r.id and f.created<now()-make_interval(days=>coalesce((select "retentionDays" from service_teams t where t."outletId"=r."outletId" and t.team=coalesce(r.routed,r."serviceTeam")),7))`;
      await this.db
        .$executeRaw`delete from service_printer_pulses where checked<now()-interval '7 days'`;
      await this.db
        .$executeRaw`with due as (update service_requests r set "remindedAt"=now() where status in ('claimed','open') and coalesce("reviewAt","escalatedAt") is not null and coalesce("remindedAt","reviewAt","escalatedAt")<now()-make_interval(mins=>coalesce((select "repeatMinutes" from service_teams t where t."outletId"=r."outletId" and t.team=coalesce(r.routed,r."serviceTeam")),15)) and coalesce("reviewAt","escalatedAt")>now()-interval '8 hours' returning id) insert into service_alerts(request,kind) select id,'overdue' from due`;
      const alerts = await this.db.$queryRaw<
        { id: bigint; kind: string; request: string }[]
      >`update service_alerts a set attempts=attempts+1,available=now()+interval '3 minutes' where id in
 (select id from service_alerts where dispatched is null and attempts<4 and available<=now() order by id limit 25 for update skip locked) returning id,kind,request`;
      await Promise.allSettled(
        alerts.map(async (a) => {
          const tokens = await this.db.$queryRaw<{ token: string; oid: string; team: string }[]>`
 select distinct s."mobilePushToken" token,r."outletId" oid,coalesce(r.routed,r."serviceTeam") team from service_requests r
 join properties p on p.id=r."propertyId" join staff_devices d on d."propertyId"=p.id
 join staff_refresh_sessions s on s."mobileDeviceId"=d.id and s.id=(select l.id from staff_refresh_sessions l where l."mobileDeviceId"=d.id order by l."createdAt" desc,l.id desc limit 1)
 join users u on u.id=s."userId" and u.status='active'
 join role_assignments ra on ra."userId"=u.id and ra."propertyId"=p.id and (ra."outletId" is null or ra."outletId"=r."outletId")
 left join service_teams t on t."outletId"=r."outletId" and t.team=coalesce(r.routed,r."serviceTeam")
 where r.id=${a.request} and r.status in ('open','claimed') and d.status<>'blocked' and s."mobilePlatform"='android' and s."mobilePlatform"=d.platform
 and s."revokedAt" is null and s."expiresAt">now() and s."idleUntil">now() and s."mobilePushToken" like 'fcm:%'
 and (not p."approvedMobileOnly" or d.status='approved') and coalesce(d.terminal->>'outletId','') in ('',r."outletId")
 and (ra.role in ('manager','property_admin') or (ra.role='group_admin' and ra."outletId" is null) or
 (${a.kind}<>'overdue' and (ra.role in ('runner','waiter','front_desk') or (ra.role='cashier' and coalesce(r.routed,r."serviceTeam")='cashier'))
 and (coalesce(cardinality(t.members),0)=0 or u.id=any(t.members))
 and (u.id=any(t.exclusive) or not exists(select 1 from service_teams restricted where restricted."outletId"=r."outletId" and u.id=any(restricted.exclusive)))))
 and (${a.kind}='overdue' or (r.status='open' and ${a.kind}='opened') or (r."assignedStaffId"=u.id and ${a.kind}='assigned'))`;
          const results = await Promise.allSettled(
            tokens.map((t) => {
              if (!teamSchema.safeParse(t.team).success) return;
              return firebase()?.send(t.token.slice(4), {
                event:
                  a.kind === 'overdue'
                    ? 'supervisor'
                    : 'dept-' + (t.team.startsWith('custom-') ? 'service' : t.team),
                outletId: t.oid,
                requestId: a.request,
                department: t.team,
              });
            }),
          );
          const accepted = results.filter(
            (x) => x.status === 'fulfilled' && x.value === 'accepted',
          ).length;
          if (!accepted && results.some((x) => x.status === 'rejected')) return;
          await this.db
            .$executeRaw`update service_alerts set dispatched=now(),accepted=${accepted} where id=${a.id}`;
        }),
      );
    } catch (e) {
      this.log.error('Service dispatch cycle failed', e instanceof Error ? e.name : 'Error');
    } finally {
      this.working = false;
    }
  }
}
