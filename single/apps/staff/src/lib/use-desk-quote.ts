import { useRef, useState } from 'react';
import {
  quoteFields,
  quotePath,
  shiftDay,
  type DeskOffer,
  type DeskQuote,
  type QuoteTarget,
} from '../../../../packages/contracts/src/reception';
export type QuoteProps = {
  property: string;
  today: string;
  target?: QuoteTarget;
  walk: boolean;
  get: (path: string) => Promise<DeskQuote>;
  save: (path: string, body: unknown) => Promise<unknown>;
  uuid: () => string;
  done: (id: string) => void;
  close: () => void;
};
export function useDeskQuote(p: QuoteProps) {
  const target = p.target,
    start = target && target.arrival >= p.today ? target.arrival : p.today,
    end = target && target.departure > start ? target.departure : shiftDay(start, 1);
  const [dates, setDates] = useState([
    { start, end },
    { start: shiftDay(start, 1), end: shiftDay(end, 1) },
  ]);
  const [guests, count] = useState(String(target?.partySize ?? 1)),
    [compare, toggle] = useState(false),
    [busy, wait] = useState(false),
    [error, say] = useState('');
  const [results, load] = useState<DeskQuote[]>([]),
    [selection, pick] = useState<{ index: number; offer: DeskOffer }>();
  const [form, update] = useState<Record<string, string>>({
    source: p.walk ? 'Walk-in' : 'Phone',
    minutes: '30',
  });
  const attempt = useRef({ data: '', id: '' });
  const reset = () => {
    load([]);
    pick(undefined);
    say('');
  };
  const field = (key: string, value: string) => update((f) => ({ ...f, [key]: value }));
  async function preview() {
    if (busy) return;
    reset();
    wait(true);
    try {
      const paths = dates
        .slice(0, compare ? 2 : 1)
        .map((d) => quotePath(p.property, { ...d, guests }, target));
      load(await Promise.all(paths.map((path) => p.get(path))));
    } catch (e) {
      say(e instanceof Error ? e.message : 'Unable to check availability.');
    } finally {
      wait(false);
    }
  }
  async function submit(kind: 'Enquiry' | 'Hold' | 'Amend') {
    if (!selection || busy) return;
    wait(true);
    say('');
    try {
      const details = { ...form, minutes: kind === 'Hold' ? form.minutes! : '' };
      const fields = quoteFields(
        { ...dates[selection.index]!, guests },
        selection.offer,
        details,
        target,
      );
      const reason = form.reason?.trim() || '';
      if (reason.length < 5 || reason.length > 300)
        throw Error('Enter a reason between 5 and 300 characters.');
      if (Object.values(fields).some((x) => !x?.trim()))
        throw Error('Complete all required references before continuing.');
      const body = { kind, fields, reason },
        data = JSON.stringify(body);
      if (attempt.current.data !== data) attempt.current = { data, id: p.uuid() };
      const id = attempt.current.id;
      await p.save('/staff/hotel-controls/' + p.property, { ...body, id });
      p.done(target?.id ?? id);
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : 'Could not save. Refresh the comparison and verify the booking.',
      );
    } finally {
      wait(false);
    }
  }
  return {
    dates,
    guests,
    compare,
    busy,
    error,
    results,
    selection,
    form,
    field,
    pick,
    preview,
    submit,
    change: (i: number, key: string, value: string) => {
      reset();
      setDates(dates.map((d, n) => (n === i ? { ...d, [key]: value } : d)));
    },
    setGuests: (v: string) => {
      reset();
      count(v);
    },
    setCompare: (v: boolean) => {
      reset();
      toggle(v);
    },
  };
}
