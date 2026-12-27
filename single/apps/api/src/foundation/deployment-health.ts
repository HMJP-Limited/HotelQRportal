import type { Tx } from './model.js';

// Only aggregate counts enter the readiness export. Heartbeats change independently of the
// historical financial evidence and must never invalidate or sign that evidence.
export async function deploymentHealth(tx: Tx, p: string) {
  return tx.$queryRaw<
    {
      platform: string;
      tracked: number;
      assigned: number;
      verified: number;
      waiting: number;
      stale: number;
      issues: number;
      enrolling: number;
    }[]
  >`
 with devices as (
 select d.platform,d.status='approved' approved,
 case when d.platform='windows' then u.version else m.version end as version,
 case when d.platform='windows' then u.target else m.target end as target,
 case when d.platform='windows' then u.status else m.status end as state,
 case when d.platform='windows' then u."seenAt" else m."seenAt" end as seen,
 coalesce(u.paused,false) as paused
 from staff_devices d left join pos_updates u on u."deviceId"=d.id left join staff_update_status m on m."deviceId"=d.id
 where d."propertyId"=${p} and d.status in ('approved','pending') and d.platform in ('windows','android','ios','hotel-sku')
 ), checks as (
 select *,coalesce(seen between now()-interval '24 hours' and now()+interval '1 minute',false) fresh,
 paused or coalesce(state in ('failed','paused','rolled_back','recovered'),false) problem from devices
 )
 select platform,count(*) filter(where approved)::int tracked,
 count(*) filter(where approved and target is not null)::int assigned,
 count(*) filter(where approved and fresh and target=version and not problem)::int verified,
 count(*) filter(where approved and target is not null and version is distinct from target and not problem)::int waiting,
 count(*) filter(where approved and not fresh)::int stale,
 count(*) filter(where approved and problem)::int issues,
 count(*) filter(where not approved)::int enrolling from checks group by platform order by platform`;
}

export async function pilotChecks(tx: Tx, p: string) {
  const devices = await tx.$queryRaw<
    {
      id: string;
      name: string;
      platform: string;
      version: string | null;
      target: string | null;
      state: string | null;
      seen: Date | null;
      paused: boolean;
      fresh: boolean;
    }[]
  >`
 with d as (select d.id,coalesce(d.terminal->>'name',d.platform||' '||left(d.id,8)) name,d.platform,
 case when d.platform='windows' then u.version else m.version end as version,
 case when d.platform='windows' then u.target else m.target end as target,
 case when d.platform='windows' then u.status else m.status end as state,
 case when d.platform='windows' then u."seenAt" else m."seenAt" end as seen,
 coalesce(u.paused,false) paused from staff_devices d left join pos_updates u on u."deviceId"=d.id left join staff_update_status m on m."deviceId"=d.id
 where d."propertyId"=${p} and d.status='approved' and d.platform in ('windows','ios','android','hotel-sku'))
 select *,coalesce(seen between now()-interval '24 hours' and now()+interval '1 minute',false) fresh from d order by platform,name,id`;
  return devices.map((d) => {
    const action =
      d.paused || d.state === 'paused'
        ? 'Review pause in QR Admin'
        : ['failed', 'recovered', 'rolled_back'].includes(d.state ?? '')
          ? 'Review failure log and rollback before retry'
          : !d.fresh
            ? 'Reconnect and open the app to refresh its heartbeat'
            : !d.target
              ? 'No approved target'
              : d.version !== d.target
                ? d.platform === 'windows'
                  ? 'Check updater, network and idle window'
                  : 'Open mobile updates and confirm installation'
                : 'Confirmed';
    return { ...d, action };
  });
}
