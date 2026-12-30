import { useState } from 'react';
type Sheet = {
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
    { label: 'Balance ' + money(data.due) + ' · agreed charges ' + money(data.due + data.paid) },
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
