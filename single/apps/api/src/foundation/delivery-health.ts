import type { Tx } from './model.js';

// Monitor the dispatch system without exposing report contents, recipients, keys or raw errors.
export async function deliveryHealth(
  tx: Tx,
  p: string,
  zone: string,
  from: string,
  through: string,
) {
  return tx.$queryRaw<
    {
      id: string;
      ref: string;
      at: string;
      site: string | null;
      status: string;
      attempts: number;
      token: string;
    }[]
  >`
 with jobs(id,ref,site,status,attempts,created,changed,lease,retry) as (
 select 'notify/'||id,'Notification · '||channel,"outletId",status,attempts,"createdAt","updatedAt","leaseUntil","nextAttemptAt" from notification_deliveries where "propertyId"=${p}
 union all
 select 'dispatch/'||id,'Report · '||channel,null,status,attempts,"createdAt","updatedAt","leaseUntil","nextAttemptAt" from report_deliveries where "propertyId"=${p}
 union all
 select 'run/'||id,'Report · '||pack,null,status,attempts,"createdAt","updatedAt","leaseUntil","nextAttemptAt" from report_runs where "propertyId"=${p}
 union all
 select 'schedule/'||id,'Schedule · '||pack,null,case when "lastError" is not null then 'schedule error' else 'behind schedule' end,0,
 case when "lastError" is not null then "updatedAt" else "nextRunAt" end,"updatedAt",null,null
 from report_schedules where "propertyId"=${p} and status='active' and ("lastError" is not null or "nextRunAt"< (now() at time zone 'UTC') - interval '15 minutes')
 )
 select id,ref,site,status,attempts,to_char(created at time zone 'UTC' at time zone ${zone},'YYYY-MM-DD HH24:MI') as at,changed::text as token
 from jobs where (created at time zone 'UTC' at time zone ${zone})::date between ${from}::date and ${through}::date
 and (status in ('unknown','failed','bounced','complained','schedule error','behind schedule')
 or (status in ('processing','sending') and lease<now() at time zone 'UTC')
 or (status in ('queued','pending') and retry<(now() at time zone 'UTC')-interval '15 minutes'))
 order by created,id`;
}
export function recoveryHint(status: string) {
  switch (status) {
    case 'complained':
    case 'bounced':
      return 'Stop delivery. Check recipient consent and verify the address in QR Admin.';
    case 'unknown':
    case 'sending':
      return 'Delivery may have succeeded. Check provider history before any retry.';
    case 'failed':
      return 'Check access and configuration. Retry the failed job in QR Admin after review.';
    default:
      return 'Check the scheduler, worker and report channel before requeueing.';
  }
}
