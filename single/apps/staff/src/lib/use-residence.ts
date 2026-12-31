import { useState } from 'react';
type Reply = {
  edit: boolean;
  companions: { id: string }[];
  history: { state: string; id: string; summary: string; token: string; review: boolean }[];
  token: string;
  summary: string;
  approval: boolean;
  consent: boolean;
  state: string;
};
export type ResidenceProps = {
  booking: string;
  reference: string;
  send: (x: unknown) => Promise<Reply>;
  uuid: () => string;
  refresh: () => void;
};
type Control = { label: string; run?: () => void; value?: string; set?: (s: string) => void };
export function useResidence(p: ResidenceProps) {
  const [data, set] = useState<Reply>(),
    [form, edit] = useState<Record<string, string>>({}),
    [preview, show] = useState<Reply>(),
    [busy, wait] = useState(false),
    [msg, say] = useState(''),
    [key, retry] = useState('');
  async function act(op: string, extra: object = {}) {
    if (busy) return;
    wait(true);
    say('');
    try {
      const response = await p.send({ op, booking: p.booking, ...extra });
      if (op === 'list') {
        set(response);
        show(undefined);
      } else if (op === 'preview') {
        show(response);
        retry(p.uuid());
      } else {
        say(
          response.state === 'Applied'
            ? 'Applied. Check the register for any new companions and confirm the folio.'
            : response.state,
        );
        show(undefined);
        edit({});
        set(undefined);
        p.refresh();
      }
    } catch (e) {
      say(e instanceof Error ? e.message : 'Check history before retrying.');
    } finally {
      wait(false);
    }
  }
  const controls: Control[] = [
    { label: 'Change stay · ' + p.reference, run: () => void act('list') },
  ];
  if (busy) return [{ label: 'Checking stay…' }] as Control[];
  if (msg) controls.push({ label: msg });
  if (!data) return controls;
  controls.push({
    label: 'Close changes',
    run: () => {
      set(undefined);
      show(undefined);
      edit({});
      say('');
    },
  });
  if (data.edit) {
    controls.push({
      label: 'Leave unchanged fields blank. Use references only, without personal details.',
    });
    for (const [k, label] of Object.entries({
      departure: 'New departure (YYYY-MM-DD)',
      room: 'Destination room number',
      plan: 'Destination rate code',
      party: 'New party size',
      request: 'Special request reference',
      consent: 'Guest acceptance reference',
    })) {
      controls.push({
        label,
        value: form[k] ?? '',
        set: (v) => {
          edit({ ...form, [k]: v });
          show(undefined);
        },
      });
    }
    for (const a of data.companions)
      controls.push({
        label: (form.release === a.id ? 'Undo release ' : 'Release companion ') + a.id,
        run: () => {
          edit({ ...form, release: form.release === a.id ? '' : a.id });
          show(undefined);
        },
      });
    const fields = Object.fromEntries(
      Object.entries(form)
        .filter(([, v]) => v.trim())
        .map(([k, v]) => [k, k === 'party' ? Number(v) : v.trim()]),
    );
    controls.push({ label: 'Preview stay change', run: () => void act('preview', fields) });
    if (preview) {
      controls.push({ label: preview.summary });
      if (preview.consent && !fields.consent)
        controls.push({ label: 'Record guest acceptance and preview again.' });
      else
        controls.push({
          label: preview.approval ? 'Send for independent approval' : 'Apply stay change',
          run: () => void act('submit', { ...fields, token: preview.token, id: key }),
        });
    }
  }
  for (const a of data.history) {
    controls.push({ label: a.state + ' · ' + a.summary });
    if (a.review)
      for (const accept of [true, false])
        controls.push({
          label: (accept ? 'Approve and apply ' : 'Reject ') + a.id.slice(0, 8),
          run: () => void act('review', { accept, id: a.id, token: a.token }),
        });
  }
  return controls;
}
