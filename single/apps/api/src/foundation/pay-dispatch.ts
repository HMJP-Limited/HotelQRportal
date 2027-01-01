import { livePayrollEnabled } from './payroll-pilot.js';
import { Injectable } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { transact, type Instruction, type Result } from './pay-gateways.js';
import { lock } from './finance.js';
import { money } from './pay-engine.js';
import { requireThat, type Tx, type Data } from './model.js';

export async function posting(
  tx: Tx,
  p: string,
  key: string,
  ref: string,
  debit: string,
  credit: string,
  n: number,
  location = 'shared',
) {
  const blocks = await tx.$queryRaw<
    unknown[]
  >`select 1 from store_periods22 s join properties p on p.id=s.property_id where p.id=${p} and opened_by is null and through_day>=(now() at time zone p."timeZone")::date`;
  requireThat(
    !blocks.length && Number.isSafeInteger(n) && n > 0,
    'Check posting period and amount',
  );
  await tx.$executeRaw`insert into store_postings(property_id,location,event,reference,debit,credit,amount) values(${p},${location},${'payroll/' + key},${ref},${debit},${credit},${n})`;
}
type Lease = {
  property_id: string;
  employee: string;
  run: string;
  batch: string;
  reference: string;
  sealed: string;
  checks: number;
  prior: string;
};
@Injectable()
export class PayrollDispatcher {
  constructor(
    private db: PrismaClient,
    private vault: PhoneEncryptionService,
  ) {}
  async tick(request = fetch) {
    if (!process.env.LADYLYNX_PAYOUTS) return;
    const [r] = await this.db.$queryRaw<
      Lease[]
    >`with picked as (select reference,status prior from payroll_dispatch d where due<=now() and (status<>'queued' or ${livePayrollEnabled()}) and status in ('queued','checking','attention') and (status<>'queued' or not exists(select 1 from payroll_window w where w.property_id=d.property_id and w.gateway=d.gateway and (w.paused or w.earliest>now()))) order by due for update skip locked limit 1)
 update payroll_dispatch t set status='checking',checks=checks+1,due=now()+interval '2 minutes',updated=now() from picked where picked.reference=t.reference returning t.*,picked.prior`;
    if (!r) {
      const [prior] = await this.db.$queryRaw<
        Lease[]
      >`with picked as (select reference from payroll_dispatch where status='cleared' and monitor='normal' and cleared_at>now()-interval '7 days' and due<=now() order by due for update skip locked limit 1) update payroll_dispatch t set due=now()+interval '6 hours' from picked where t.reference=picked.reference returning t.*`;
      if (!prior) return;
      const original = JSON.parse(this.vault.decrypt(prior.sealed)) as Instruction;
      const status = await transact(prior.property_id, original, false, request).catch(
        () => 'attention',
      );
      if (status !== 'cleared')
        await this.db
          .$executeRaw`update payroll_dispatch set monitor='disputed',updated=now() where reference=${prior.reference} and monitor='normal'`;
      return;
    }
    const p = r.property_id,
      ref = r.reference;
    const i = JSON.parse(this.vault.decrypt(r.sealed)) as Instruction & {
      policy: string;
      verification: string;
      destination: string;
    };
    requireThat(i.reference === ref, 'Invalid reference');
    let result: Result = 'attention';
    try {
      if (r.prior === 'queued') {
        const settings = await this.db.$queryRaw<
          { id: string; kind: string; sealed: string; today: string }[]
        >`select w.id,w.kind,w.sealed,(now() at time zone p."timeZone")::date::text today from workforce_records w join properties p on p.id=w.property_id where p.id=${p} and p.status='active' and w.kind in ('PayoutPolicy','Destination','Bank','SettlementPolicy','GatewayTest') and w.decision='Approved' order by decided desc`;
        const rows = settings.map((x) => ({
          ...x,
          f: (JSON.parse(this.vault.decrypt(x.sealed)) as { fields: Data }).fields,
        }));
        const test = rows.find(
          (x) =>
            x.kind === 'GatewayTest' &&
            x.f.gateway === i.gateway &&
            x.f.vault === (i.vault ?? 'primary'),
        );
        const policy = rows.find((x) => x.kind === 'PayoutPolicy' && x.f.gateway === i.gateway);
        const bank = rows.find((x) => x.kind === 'Bank' && x.f.employee === r.employee);
        const d = rows.find(
          (x) =>
            x.kind === 'Destination' && x.f.employee === r.employee && x.f.gateway === i.gateway,
        );
        requireThat(
          rows.find((x) => x.kind === 'SettlementPolicy')?.f.settlementDesk === 'Enabled' &&
            test &&
            test.f.verifiedThrough >= test.today &&
            policy?.id === i.policy &&
            policy.f.activation === 'Live' &&
            bank?.id === i.verification &&
            d?.id === i.destination &&
            [policy, bank, d].every((x) => x.f.verifiedThrough >= x.today),
          'Approval expired',
        );
      }
      result = await transact(p, i, r.prior === 'queued', request);
    } catch {
      result = 'attention';
    }
    await this.db.$transaction(async (tx) => {
      await lock(tx, p);
      const changed =
        await tx.$executeRaw`update payroll_dispatch set status=${result},cleared_at=case when ${result}='cleared' then now() else null end,updated=now(),due=now()+case when checks>100 then interval '6 hours' when checks>8 then interval '15 minutes' else interval '1 minute' end where reference=${ref} and checks=${r.checks} and status='checking'`;
      if (!changed || result !== 'cleared') return;
      const sealed = this.vault.encrypt(
        JSON.stringify({
          fields: {
            employee: r.employee,
            run: r.run,
            value: money(i.minor),
            reference: ref,
            outcome: 'Cleared',
          },
          reason: 'Verified transfer status',
        }),
      );
      const inserted =
        await tx.$executeRaw`insert into workforce_records(property_id,id,author,reviewer,kind,decision,decided,sealed) select property_id,${ref},author,reviewer,'Payment','Approved',now(),${sealed} from workforce_records where property_id=${p} and id=${r.batch} and kind in ('Disburse','ReplaceTransfer','ExtraTransfer') and decision='Approved'`;
      requireThat(inserted === 1, 'Batch not approved');
      await posting(tx, p, ref, ref, 'Salary payable', 'Bank', i.minor);
    });
  }
}
