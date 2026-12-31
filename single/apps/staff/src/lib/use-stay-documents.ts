import { useState } from 'react';
type Option = { segment: string; revision: number; copy: number; kind: 'card' | 'key' };
export type IssueProps = {
  booking: string;
  reference: string;
  uuid: () => string;
  send: (body: unknown) => Promise<{ options: Option[]; lines: string[] }>;
  print: (lines: string[]) => Promise<void>;
};
type Control = { label: string; run?: () => void; value?: string; set?: (s: string) => void };
export function useStayDocuments(p: IssueProps) {
  const [busy, wait] = useState(false),
    [options, set] = useState<Option[]>(),
    [reason, edit] = useState(''),
    [message, say] = useState('');
  const controls: Control[] = [];
  async function run(option?: Option) {
    if (busy) return;
    wait(true);
    say('');
    try {
      if (option) {
        const { lines } = await p.send({
          op: 'issue',
          booking: p.booking,
          ...option,
          id: p.uuid(),
          ...(option.copy ? { reason } : {}),
        });
        set(undefined);
        edit('');
        try {
          await p.print(lines);
          say('Issue recorded. Confirm printer output before handover.');
        } catch {
          say('Issue recorded. Check the printer and request an authorised reprint if needed.');
        }
      } else set((await p.send({ booking: p.booking, op: 'list' })).options);
    } catch (e) {
      set(undefined);
      say(
        e instanceof Error
          ? e.message
          : 'Refresh the stay and check the issue log before retrying.',
      );
    } finally {
      wait(false);
    }
  }
  if (busy) return [{ label: 'Checking stay documents…' }] as Control[];
  if (message) controls.push({ label: message });
  controls.push({ label: 'Stay documents · ' + p.reference, run: () => void run() });
  if (options) {
    controls.push({
      label: 'Close documents',
      run: () => {
        set(undefined);
        edit('');
        say('');
      },
    });
    if (!options.length)
      controls.push({
        label: 'No issue available. Check custody rules, room status, permissions and copy limits.',
      });
    else
      controls.push({
        label: 'Confirm printer readiness. Every issue counts, including cancelled print jobs.',
      });
    if (options.some((o) => o.copy))
      controls.push({ label: 'Reprint approval reference', value: reason, set: edit });
    for (const o of options)
      controls.push({
        label:
          (o.copy ? 'Reprint ' + o.copy + ' · ' : 'Issue ') +
          (o.kind === 'card' ? 'registration card' : 'key instruction'),
        run: () => void run(o),
      });
  }
  return controls;
}
