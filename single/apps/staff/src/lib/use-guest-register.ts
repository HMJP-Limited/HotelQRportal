import { useState } from 'react';
import {
  guestLabels,
  guestRights,
  type RegisterSummary,
  type GuestRight,
} from '../../../../packages/contracts/src/guest-register';
export type Scan = { pages: string[]; mime: string[]; form?: string; location?: string };
export type ResponseData = RegisterSummary & {
  matches?: { guest: string; label: string; confirmed: boolean }[];
  details?: unknown;
  file?: Scan;
};
export type RegisterProps = {
  booking: string;
  send: (body: unknown) => Promise<ResponseData>;
  deliver: (name: string, content: string, mime: string) => Promise<void>;
};
type Control = {
  label: string;
  run?: () => void;
  value?: string;
  set?: (s: string) => void;
  upload?: (s: string[]) => void;
  src?: string;
};
export function useGuestRegister({ booking, send, deliver }: RegisterProps) {
  const [data, set] = useState<RegisterSummary>(),
    [busy, wait] = useState(false),
    [note, say] = useState(''),
    [mode, show] = useState(''),
    [id, pick] = useState(''),
    [paper, choose] = useState(0);
  const [form, edit] = useState<Record<string, string>>({}),
    [pages, attach] = useState<string[]>([]),
    [result, display] = useState<ResponseData>();
  const row = data?.rows.find((v) => v.id === id);
  const controls: Control[] = [];
  function button(label: string, run: () => void) {
    controls.push({ label, run });
  }
  function field(k: string, label: string) {
    controls.push({ label, value: form[k] || '', set: (s) => edit({ ...form, [k]: s }) });
  }
  function toggle(k: string, label: string) {
    button((form[k] ? '✓ ' : '○ ') + label, () => edit({ ...form, [k]: form[k] ? '' : 'yes' }));
  }
  function reset(to = '', selected = id, version = paper) {
    show(to);
    pick(selected);
    choose(version);
    edit({});
    attach([]);
    display(undefined);
    say('');
  }
  async function execute(op: string, args: object = {}) {
    if (busy) return;
    wait(true);
    say('');
    display(undefined);
    try {
      const r = await send({ booking, op, ...args });
      if (op === 'list') {
        set(r);
        reset('', '', 0);
      } else if (op === 'search' || op === 'read' || op === 'inspect' || op === 'release') {
        display(r);
      } else if (op === 'export') {
        await deliver('register.json', JSON.stringify(r.details, null, 2), 'application/json');
        say('Extract prepared.');
      } else {
        reset('', '', 0);
        set(undefined);
        say('Saved. Refreshing…');
        set(await send({ booking, op: 'list' }));
        say('Saved to guest register.');
      }
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : 'Unable to complete this action. Refresh and verify your access.',
      );
    } finally {
      wait(false);
    }
  }
  if (note) controls.push({ label: note });
  if (busy) return [...controls, { label: 'Checking register…' }] as Control[];
  if (!data) {
    button('Open guest register', () => void execute('list'));
    return controls;
  }
  button('Close register', () => {
    reset('', '', 0);
    set(undefined);
  });
  button('Refresh register', () => void execute('list'));
  const can = (k: GuestRight) => data.rights.includes(k);
  const action = (k: GuestRight, to: string = k, label = guestRights[k]) => {
    if (can(k)) button(label, () => reset(to));
  };
  controls.push({
    label: data.active
      ? 'Registered occupants · ' + data.count + ' / ' + data.expected
      : 'Registration inactive · Awaiting QR Admin approval',
  });
  if (!mode) {
    if (data.active) {
      action('write', 'add', 'Register occupant');
      action('visitor', 'visit', 'Record visitor');
    }
    if (!row)
      for (const a of data.rows)
        button(
          [
            a.role,
            a.label,
            'v' + a.version,
            a.held ? 'On hold' : '',
            a.pending ? 'Review required' : '',
            a.departed ? 'Departed' : a.arrived ? 'Present' : 'Expected',
          ]
            .filter(Boolean)
            .join(' · '),
          () => reset('', a.id, 0),
        );
    if (row) {
      button('Back to occupants', () => reset('', '', 0));
      controls.push({ label: row.role + ' · ' + row.label + ' · v' + row.version });
      if (row.role === 'Visitor') {
        action('visitor', 'exit', 'Record visitor exit');
        if (can('write')) action('overnight');
      }
      if (['Lead', 'Companion'].includes(row.role)) action('correct');
      if (row.pending) action('resolve');
      action('inspect');
      action('export');
      action('hold', 'hold', row.held ? 'Lift legal hold' : 'Apply legal hold');
      action('erase');
      if (data.uploads) action('upload');
      for (const f of row.papers)
        button(
          'Form ' +
            f.version +
            ' · ' +
            (f.accepted === null ? 'Pending' : f.accepted ? 'Accepted' : 'Rejected'),
          () => reset('', id, f.version),
        );
      if (paper) {
        controls.push({ label: 'Selected form ' + paper });
        action('read');
        action('review');
        action('release');
        action('erase', 'dispose', 'Dispose of selected form');
      }
    }
    return controls;
  }
  button('Cancel action', () => reset());
  const fields = Object.fromEntries(
    Object.keys(guestLabels)
      .filter((k) => form[k])
      .map((k) => [k, form[k]]),
  );
  const submit = (label: string, args: object) =>
    button(
      label,
      () =>
        void execute(mode === 'dispose' ? 'erase' : mode, {
          ...(row && !['visit', 'add'].includes(mode) ? { entry: id, version: row.version } : {}),
          evidence: form.evidence,
          ...args,
        }),
    );
  field('evidence', 'Evidence reference · start with a letter, no spaces');
  if (['add', 'visit', 'overnight', 'correct', 'resolve'].includes(mode)) {
    controls.push({ label: 'Approved ID types · ' + data.idTypes.join(', ') });
    if (mode === 'visit') {
      field('name', 'Visitor name');
      field('idType', 'ID type checked');
      field('consent', 'Resident consent reference');
      toggle('verified', 'Identity and consent checked');
      submit('Save visitor', {
        name: form.name,
        idType: form.idType,
        consent: form.consent,
        verified: !!form.verified,
      });
    } else {
      if (mode === 'add') toggle('companion', 'Companion instead of lead guest');
      for (const [k, label] of Object.entries(guestLabels))
        field(
          k,
          label +
            ([
              'name',
              'address',
              'occupation',
              'idType',
              ...data.required,
              ...(form.immigrant ? ['passport', 'nationality'] : []),
              ...(form.assisted ? ['assistant'] : []),
            ].includes(k)
              ? ' *'
              : ''),
        );
      if (can('search') && mode !== 'correct') {
        button('Find returning guest', () => void execute('search', { fields }));
        if (result?.matches && !result.matches.length) controls.push({ label: 'No exact matches' });
        for (const m of result?.matches || []) {
          const label = m.label + ' · ' + m.guest.slice(0, 8);
          if (m.confirmed)
            button((form.link === m.guest ? '✓ Linked ' : 'Link ') + label, () =>
              edit({ ...form, link: form.link === m.guest ? '' : m.guest }),
            );
          else controls.push({ label: label + ' · Verify another detail or refer for review' });
        }
      }
      const link = form.link || undefined;
      if (mode === 'resolve') {
        submit('Confirm distinct guest', { fields, distinct: true });
        if (link) submit('Confirm returning guest', { fields, distinct: false, link });
      } else {
        toggle('immigrant', 'Immigration particulars required');
        toggle('assisted', 'Assisted registration');
        toggle('verified', 'I checked the ID and required particulars');
        if (mode === 'overnight') field('chargeApproval', 'Overnight charge approval reference');
        submit(
          mode === 'correct'
            ? 'Save corrected record'
            : mode === 'overnight'
              ? 'Convert to overnight guest'
              : 'Save occupant',
          {
            fields,
            link,
            immigrant: !!form.immigrant,
            assisted: !!form.assisted,
            verified: !!form.verified,
            ...(mode === 'add'
              ? { role: form.companion ? 'Companion' : 'Lead' }
              : mode === 'overnight'
                ? { chargeApproval: form.chargeApproval }
                : {}),
          },
        );
      }
    }
  } else if (['inspect', 'export', 'release'].includes(mode)) {
    field('recipient', 'Authorised recipient');
    field('officer', 'Officer reference');
    field('basis', 'Authority or lawful basis reference');
    field('from', 'Arrival from · YYYY-MM-DD');
    field('to', 'Arrival through · YYYY-MM-DD');
    toggle('verified', 'Authority and scope verified');
    const request = {
      recipient: form.recipient,
      officer: form.officer,
      basis: form.basis,
      from: form.from,
      to: form.to,
      verified: !!form.verified,
    };
    if (mode === 'inspect') submit('Inspect record', request);
    else {
      field('approval', 'Release approval reference');
      toggle('written', 'Written list');
      if (mode === 'export')
        for (const [k, label] of Object.entries(guestLabels)) toggle(k, 'Include ' + label);
      submit('Prepare approved copy', {
        ...request,
        approval: form.approval,
        mode: form.written ? 'Written list' : 'Other disclosure',
        ...(mode === 'release' ? { paper } : { columns: Object.keys(fields) }),
      });
    }
  } else if (mode === 'upload') {
    field('form', 'Form reference');
    field('location', 'Original custody location');
    controls.push({ label: pages.length + ' files · 4 MiB total', upload: attach });
    submit('Submit scan for review', {
      form: form.form,
      location: form.location,
      pages,
      previous: row?.papers[0]?.version || 0,
    });
  } else if (mode === 'review') {
    toggle('legible', 'Legible');
    toggle('signed', 'Signed');
    toggle('matched', 'Matches guest');
    for (const accepted of [false, true])
      submit(accepted ? 'Accept form' : 'Reject form', {
        paper,
        accepted,
        legible: !!form.legible,
        signed: !!form.signed,
        matched: !!form.matched,
      });
  } else
    submit(
      'Confirm ' + mode,
      mode === 'hold' ? { held: !row?.held } : ['read', 'dispose'].includes(mode) ? { paper } : {},
    );
  if (result?.details) controls.push({ label: JSON.stringify(result.details, null, 2) });
  const file = result?.file;
  if (file) {
    if (file.location) controls.push({ label: file.form + ' · ' + file.location });
    file.pages.forEach((page, i) => {
      const mime = file.mime[i]!,
        src = 'data:' + mime + ';base64,' + page;
      if (mode === 'read') controls.push({ label: 'Page ' + (i + 1), src });
      else
        button(
          'Save approved copy ' + (i + 1),
          () =>
            void deliver('scan-' + (i + 1) + '.' + mime.split('/')[1], page, mime).catch(() =>
              say('Could not save copy.'),
            ),
        );
    });
  }
  return controls;
}
