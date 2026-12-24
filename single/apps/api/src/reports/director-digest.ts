import { Temporal } from '@js-temporal/polyfill';
import type { PrismaClient } from '@prisma/client';
import { runWithTenantScope } from '../prisma/tenant-context.js';
import { directorScope, frequencies } from '../manager/director-policy.js';
import { outletSelect, summary } from '../finance/pos-summary.js';
import { targetForRange } from '../manager/director-metrics.js';
import type { ReportMail } from './report-mail.js';

export function closedPeriod(
  now: Date,
  zone: string,
  frequency: (typeof frequencies)[number],
  hour: number,
) {
  const time = Temporal.Instant.fromEpochMilliseconds(+now).toZonedDateTimeISO(zone);
  if (time.hour < hour) return;
  const day = time.toPlainDate();
  if (frequency === 'weekly' && day.dayOfWeek !== 1) return;
  if (frequency === 'monthly' && day.day !== 1) return;
  const begin = day.subtract(
    frequency === 'daily' ? { days: 1 } : frequency === 'weekly' ? { weeks: 1 } : { months: 1 },
  );
  return {
    begin,
    day,
    start: new Date(begin.toZonedDateTime(zone).epochMilliseconds),
    end: new Date(day.toZonedDateTime(zone).epochMilliseconds),
  };
}

export async function directorDigests(db: PrismaClient, mail: Pick<ReportMail, 'send'>, now: Date) {
  const rows = await db.$queryRaw<{ p: string; u: string; zone: string }[]>`
 select d.property_id p,d.user_id u,h."timeZone" zone from director_settings d join properties h on h.id=d.property_id
 where d.config->'grants' @> '["email"]'::jsonb and jsonb_array_length(d.config->'schedules')>0
 and exists(select 1 from role_assignments a join users s on s.id=a."userId" where a.role='director' and a."userId"=d.user_id and a."propertyId"=d.property_id and s.status='active')`;
  for (const { p, u, zone } of rows)
    await runWithTenantScope([p], async () => {
      const scope = await directorScope(db, p, u);
      if (!scope.config.grants.includes('email')) return;
      for (const frequency of scope.config.schedules) {
        const period = closedPeriod(now, zone, frequency, scope.config.hour);
        if (!period) continue;
        const { begin, day, start, end } = period;
        const key = begin.toString();
        const claim =
          await db.$executeRaw`insert into director_digest(property_id,user_id,frequency,period,state) values(${p},${u},${frequency},${key}::date,'Preparing') on conflict do nothing`;
        if (!claim) continue;
        let state = 'Blocked',
          attempted = false;
        try {
          const sites = await db.outlet.findMany({
            where: { propertyId: p, id: scope.full ? undefined : { in: scope.ids } },
            select: outletSelect,
          });
          if (!sites.length) continue;
          const r = await db.$transaction(
            (tx) => summary(tx, sites, { start, end, timed: true, scope: 'hotel' }),
            { isolationLevel: 'RepeatableRead', timeout: 45000 },
          );
          const cash = (value: number) => r.currency + ' ' + (value / 100).toFixed(2);
          const t = r.totals;
          const target = targetForRange(begin, day.subtract({ days: 1 }), scope.config.target);
          const lines = [
            r.property,
            frequency.toUpperCase() + ' DIRECTOR REPORT',
            key + ' to ' + day.subtract({ days: 1 }).toString() + ' · ' + zone,
            scope.full
              ? 'Entire property'
              : sites.map((s) => (s.nameI18n as { en: string }).en).join(', '),
            'Orders ' + t.orders,
            'Sales ' + cash(t.sales),
            ...(target
              ? ['Target ' + cash(target), 'Sales variance ' + cash(t.sales - target)]
              : []),
            'Net collected ' + cash(t.net),
            'Outstanding ' + cash(t.outstanding),
            'Credits ' + cash(t.credits),
            'VAT ' + cash(t.vat),
            'Cancellations ' + t.cancelled,
            'Refunds ' + cash(t.refunded),
            'Sign in to God View for the full report.',
          ];
          const current = await directorScope(db, p, u);
          const person = await db.user.findUnique({
            where: { id: u },
            select: { status: true, email: true },
          });
          const recipient = await db.reportRecipient.findUnique({
            where: { propertyId_userId: { propertyId: p, userId: u } },
          });
          const channel = await db.reportEmailChannel.findUnique({ where: { propertyId: p } });
          if (
            !channel?.enabled ||
            !channel.testedAt ||
            channel.testedRevision !== channel.revision ||
            !person ||
            person.status !== 'active' ||
            person.email !== current.address ||
            !current.config.grants.includes('email') ||
            current.config.revision !== scope.config.revision ||
            (recipient &&
              (recipient.revokedAt ||
                recipient.suppressedReason ||
                !recipient.emailEnabled ||
                recipient.verifiedEmail !== person.email))
          )
            continue;
          attempted = true;
          await mail.send(
            channel,
            person.email,
            'Director report · ' + frequency + ' · ' + key,
            lines.join('\n'),
            '<hotelqr-report-director-' +
              u +
              '-' +
              p +
              '-' +
              frequency +
              '-' +
              key +
              '@' +
              channel.fromEmail.split('@')[1] +
              '>',
          );
          state = 'Accepted';
        } catch {
          state = attempted ? 'Delivery unconfirmed' : 'Preparation failed';
        } finally {
          await db.$executeRaw`update director_digest set state=${state},updated=now() where property_id=${p} and user_id=${u} and frequency=${frequency} and period=${key}::date`;
        }
      }
    }).catch(() => undefined);
}
