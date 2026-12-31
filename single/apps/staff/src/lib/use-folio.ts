import { useState } from 'react';
type Sheet = {
  company?: number;
  credit?: {
    guest?: string;
    options: {
      code: string;
      name: string;
      services: string[];
      available: number;
      overdue: boolean;
    }[];
    holds: {
      id: string;
      company: string;
      amount: number;
      service: string;
      state: string;
      exception: boolean;
      approve: boolean;
      release: boolean;
    }[];
  };
  payments?: {
    methods: string[];
    posted: { reference: string; method: string }[];
    pending?: {
      id: string;
      method: string;
      reference: string;
      total: string;
      status: string;
      approve: boolean;
      collect?: string;
      verify: boolean;
      dismiss: boolean;
    };
  };
  currency: string;
  token: string;
  paid: number;
  verified: number;
  applied: number;
  unmatched: number;
  settled: number;
  due: number;
  lines: { label: string; value: number }[];
  history: { id: string; day: string; kind: string; value: number; parent?: string }[];
  proposals: {
    id: string;
    day: string;
    total: string;
    reference: string;
    valid: boolean;
    review: boolean;
  }[];
  blocked: boolean;
  match: boolean;
  post: boolean;
  byAmount: boolean;
  byLine: boolean;
  bill?: { first: number; second: number; source: number; lines?: number[] };
  message: string;
};
export type FolioProps = {
  booking: string;
  reference: string;
  send: (x: unknown) => Promise<Sheet>;
  uuid: () => string;
};
type Control = { label: string; run?: () => void; value?: string; set?: (s: string) => void };
export function useFolio(p: FolioProps) {
  const [data, set] = useState<Sheet>(),
    [busy, wait] = useState(false),
    [message, say] = useState(''),
    [values, edit] = useState<Record<string, string>>({}),
    [lines, select] = useState<number[]>([]);
  function clear() {
    set(undefined);
    edit({});
    select([]);
  }
  async function run(op: string, extra: object = {}) {
    if (busy) return;
    wait(true);
    say('');
    try {
      if (op !== 'list') {
        const r = await p.send({
          op,
          booking: p.booking,
          token: data?.token,
          id: p.uuid(),
          ...extra,
        });
        say(r.message);
        clear();
      }
      set(await p.send({ op: 'list', booking: p.booking }));
      edit({});
      select([]);
    } catch (e) {
      clear();
      say(e instanceof Error ? e.message : 'Refresh the ledger before trying again.');
    } finally {
      wait(false);
    }
  }
  if (busy) return [{ label: 'Checking balance…' }] as Control[];
  const out: Control[] = [{ label: 'Guest folio · ' + p.reference, run: () => void run('list') }];
  if (message) out.push({ label: message });
  if (!data) return out;
  const money = (n: number) => data.currency + ' ' + (n / 100).toFixed(2);
  const input = (key: string, label: string) =>
    out.push({ label, value: values[key] ?? '', set: (v) => edit({ ...values, [key]: v }) });
  out.push(
    {
      label: 'Close folio',
      run: () => {
        clear();
        say('');
      },
    },
    {
      label:
        'Balance ' +
        money(data.due) +
        ' · agreed charges ' +
        money(data.due + data.paid + (data.company ?? 0)),
    },
    {
      label:
        'Verified advances ' +
        money(data.verified) +
        ' · applied ' +
        money(data.applied) +
        ' · posted lodging ' +
        money(data.settled),
    },
  );
  if (data.company) out.push({ label: 'Approved company charges · ' + money(data.company) });
  if (data.credit) {
    const { guest, options, holds } = data.credit;
    out.push({
      label: guest
        ? 'Registered lead ID · ' + guest
        : 'Verify the registered lead before requesting credit.',
    });
    if (options.length || holds.some((h) => h.approve || h.release))
      input('authority', 'Company authority or decision reference');
    if (options.length) input('creditAmount', 'Amount to reserve (' + data.currency + ')');
    for (const o of options) {
      out.push({
        label:
          o.name +
          ' · ' +
          o.code +
          ' · ' +
          (o.overdue ? 'Overdue invoices' : money(o.available) + ' available'),
      });
      if (!o.overdue)
        for (const service of o.services)
          out.push({
            label: 'Reserve ' + service + ' · ' + o.code,
            run: () =>
              void run('reserve', {
                service,
                company: o.code,
                total: values.creditAmount,
                evidence: values.authority,
              }),
          });
    }
    for (const h of holds) {
      out.push({
        label:
          h.company +
          ' · ' +
          h.service +
          ' · ' +
          money(h.amount) +
          ' · ' +
          h.state +
          (h.exception ? ' · Limit exception' : ''),
      });
      for (const approve of [true, false])
        if (approve ? h.approve : h.release)
          out.push({
            label: (approve ? 'Approve ' : 'Release ') + h.company + ' · ' + h.id.slice(0, 8),
            run: () =>
              void run('creditReview', { reservation: h.id, approve, evidence: values.authority }),
          });
    }
  }
  const pending = data.payments?.pending;
  const names: Record<string, string> = {
    cash: 'cash approval',
    pos: 'external POS',
    transfer: 'bank transfer',
    paystack: 'Paystack card',
  };
  if (data.payments?.methods.length) {
    input('ref', 'Unique receipt or payment reference');
    input('payment', 'Amount to apply (' + data.currency + ')');
    for (const method of data.payments.methods)
      out.push({
        label: 'Request ' + names[method],
        run: () => void run('claim', { method, reference: values.ref, total: values.payment }),
      });
  }
  if (pending) {
    const { id: claim, method, reference, total, status } = pending;
    out.push(
      { label: method + ' · ' + reference + ' · ' + data.currency + ' ' + total + ' · ' + status },
      { label: 'Refresh payment status', run: () => void run('list') },
    );
    if (pending.approve)
      out.push({ label: 'Approve cash collection', run: () => void run('approveCash', { claim }) });
    if (pending.collect)
      out.push({
        label: 'Confirm I collected ' + data.currency + ' ' + total,
        run: () => void run('collectCash', { claim, approval: pending.collect }),
      });
    if (pending.verify && method === 'paystack')
      out.push({ label: 'Verify on Paystack', run: () => void run('checkOnline', { claim }) });
    if (pending.verify && method !== 'paystack') {
      out.push({
        label: 'Use the merchant settlement record. A guest screenshot is insufficient.',
      });
      input('merchant', 'Beneficiary or merchant ID');
      input('received', 'Settled amount');
      input('currency', 'Statement currency');
      input('observed', 'Statement transaction reference');
      input('proof', 'Bank statement or terminal evidence ID');
      out.push({
        label: 'Confirm independent verification',
        run: () =>
          void run('verify', {
            claim,
            merchant: values.merchant,
            total: values.received,
            currency: values.currency,
            reference: values.observed,
            evidence: values.proof,
          }),
      });
    }
    if (pending.dismiss) {
      input('reason', 'Reason for rejecting this claim');
      out.push({
        label: 'Reject without posting',
        run: () => void run('dismiss', { claim, evidence: values.reason }),
      });
    }
  }
  for (const receipt of data.payments?.posted ?? [])
    out.push({ label: 'Received · ' + receipt.method + ' · ' + receipt.reference });
  if (data.blocked)
    out.push({ label: 'Pending posting or payment review. Check before settlement.' });
  if (data.unmatched)
    out.push({
      label: 'Unmatched carried balance ' + money(data.unmatched) + ' · verify before settlement',
    });
  data.lines.forEach((l, i) => {
    const label = l.label + ' · ' + money(l.value);
    out.push(
      data.byLine
        ? {
            label: (lines.includes(i) ? 'Remove ' : 'Select ') + label,
            run: () => select(lines.includes(i) ? lines.filter((j) => j !== i) : [...lines, i]),
          }
        : { label },
    );
  });
  if (data.bill)
    out.push({
      label:
        'A ' +
        money(data.bill.first) +
        ' + B ' +
        money(data.bill.second) +
        ' = ' +
        money(data.bill.source) +
        (data.bill.lines
          ? ' · A covers ' + data.bill.lines.map((i) => data.lines[i]!.label).join(', ')
          : ''),
    });
  if (data.byAmount || data.byLine)
    out.push({
      label:
        'Split the outstanding balance. Advances reduce share B for line splits. Saving replaces the previous split without collecting money.',
    });
  if (lines.length) {
    const n = lines.reduce((s, i) => s + data.lines[i]!.value, 0);
    out.push(
      { label: 'A ' + money(n) + ' · B ' + money(data.due - n) },
      { label: 'Split selected lines', run: () => void run('line', { lines }) },
    );
  }
  if (data.byAmount) {
    input('share', 'Share A (' + data.currency + ')');
    out.push({ label: 'Split by amount', run: () => void run('amount', { total: values.share }) });
  }
  if (data.post) out.push({ label: 'Post completed nights', run: () => void run('post') });
  if (data.match) {
    input('reference', 'Original receipt reference');
    input('day', 'Service date (YYYY-MM-DD)');
    input('total', 'Receipt amount (' + data.currency + ')');
    out.push({
      label: 'Request receipt match',
      run: () =>
        void run('match', { reference: values.reference, day: values.day, total: values.total }),
    });
  }
  for (const m of data.proposals) {
    out.push({
      label:
        m.reference +
        ' · ' +
        m.day +
        ' · ' +
        data.currency +
        ' ' +
        m.total +
        (m.valid ? ' · Pending' : ' · Stale'),
    });
    if (m.review)
      for (const accept of m.valid ? [true, false] : [false])
        out.push({
          label: (accept ? 'Verify receipt ' : 'Reject match ') + m.reference,
          run: () => void run('review', { proposal: m.id, accept }),
        });
  }
  for (const h of data.history)
    out.push({
      label:
        '#' +
        h.id +
        ' · ' +
        h.day +
        ' · ' +
        h.kind +
        ' · ' +
        money(h.value) +
        (h.parent ? ' · links to #' + h.parent : ''),
    });
  return out;
}
