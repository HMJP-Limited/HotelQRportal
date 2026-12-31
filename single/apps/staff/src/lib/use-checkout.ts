import { useState } from 'react';
type Option = { kind: string; serial: number };
export type CheckoutProps = {
  booking: string;
  reference: string;
  send: (x: unknown) => Promise<{ options?: Option[]; pdf?: string }>;
  save: (pdf: string) => Promise<string>;
};
export function useCheckout(p: CheckoutProps) {
  const [options, set] = useState<Option[]>(),
    [paper, select] = useState('a4'),
    [message, say] = useState(''),
    [busy, wait] = useState(false);
  async function run(o?: Option) {
    if (busy) return;
    wait(true);
    say('');
    set(undefined);
    try {
      const reply = await p.send(
        o ? { booking: p.booking, op: 'issue', paper, ...o } : { booking: p.booking, op: 'list' },
      );
      if (reply.pdf) say(await p.save(reply.pdf));
      else if (reply.options?.length) set(reply.options);
      else say('No documents available with current permissions.');
    } catch (e) {
      say(
        (e instanceof Error ? e.message : 'Document unavailable.') +
          ' Check issue history before retrying.',
      );
    } finally {
      wait(false);
    }
  }
  const buttons: { label: string; run: () => void }[] = [
    { label: 'Checkout documents · ' + p.reference, run: () => void run() },
  ];
  if (options) {
    for (const size of ['a4', '80mm', '58mm'])
      buttons.push({
        label: (size === paper ? '✓ ' : '') + size.toUpperCase(),
        run: () => select(size),
      });
    for (const o of options)
      buttons.push({
        label: (o.serial === 1 ? 'Issue ' : 'Copy ' + (o.serial - 1) + ' · ') + o.kind + ' PDF',
        run: () => void run(o),
      });
  }
  return { buttons, busy, message };
}
