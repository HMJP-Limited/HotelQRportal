import { useEffect, useId, useRef, useState, type InputHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import './reason-field.css';

const reasons = {
  delivery: [
    'Room delivery requested',
    'Guest unavailable for restaurant service',
    'Room delivery completed',
    'Additional delivery requested',
    'Missed delivery entry',
  ],
  dining: [
    'Breakfast service',
    'Morning service log',
    'Restaurant attendance confirmed',
    'Missed register entry',
  ],
  registration: [
    'Guest occupancy confirmed',
    'Room changed',
    'Additional guest registered',
    'Correct room occupancy',
  ],
  noShow: ['Guest did not respond', 'Guest absent during service', 'Early departure'],
  decline: [
    'Guest declined service',
    'Guest left before breakfast',
    'Guest made other dining arrangements',
  ],
  breakfastDate: [
    'Missed register entry',
    'Service recorded on the wrong date',
    'Delayed service entry',
    'Register unavailable during service',
  ],
  correction: [
    'Correct service outcome',
    'Correct room occupancy',
    'Duplicate breakfast entry',
    'Incorrect quantity recorded',
    'Wrong room selected',
    'Missed register entry',
  ],
  afterHours: [
    'Guest requested late breakfast',
    'Early departure',
    'Delayed kitchen service',
    'Approved service outside breakfast hours',
  ],
  outlet: [
    'Incorrect outlet selected',
    'Order fulfilled by another outlet',
    'Guest changed service location',
  ],
  reassignment: [
    'Order assigned to wrong staff',
    'Shift handover',
    'Staff covering another outlet',
    'Service transferred to another staff member',
  ],
  reprint: [
    'Reprint damaged slip',
    'Printer failed',
    'Paper ran out',
    'Guest requested another copy',
  ],
  discount: [
    'Approved guest discount',
    'Service recovery',
    'Agreed promotional rate',
    'Incorrect price charged',
    'Approved complimentary service',
  ],
  split: [
    'Guest requested separate bills',
    'Incorrect split portion',
    'Shared items',
    'Incorrect staff allocation',
    'Guest changed payment arrangement',
  ],
  voidOrder: [
    'Guest requested cancellation',
    'Duplicate order',
    'Wrong order entered',
    'Incorrect item entered',
    'Incorrect quantity recorded',
    'Item unavailable',
    'Preparation error',
    'Guest left before service',
  ],
  deletion: ['Duplicate order', 'Order entered in error', 'Training order recorded as live'],
  waiver: [
    'Approved service charge waiver',
    'No delivery service provided',
    'Duplicate charge',
    'Service recovery',
  ],
  link: [
    'Same guest and table',
    'Shared payer',
    'Additional order for this room',
    'Correct a previous link',
  ],
  preparation: [
    'Item unavailable',
    'Equipment failure',
    'Preparation error',
    'Incorrect preparation instructions',
    'Preparation issue resolved',
    'Printer failed',
    'Reprint damaged slip',
  ],
  breakfast: [
    'Morning service log',
    'Guest requested late breakfast',
    'Early departure',
    'Extra breakfast requested',
    'Additional protein requested',
    'Room delivery requested',
    'Room changed',
    'Guest did not respond',
    'Guest declined service',
    'Correct room occupancy',
    'Correct service outcome',
    'Duplicate breakfast entry',
    'Incorrect quantity recorded',
    'Missed register entry',
  ],
  order: [
    'Incorrect executive beneficiary',
    'Payment recorded in error',
    'Wrong split portion',
    'Guest requested cancellation',
    'Duplicate order',
    'Wrong order entered',
    'Wrong room or table',
    'Incorrect quantity recorded',
    'Item unavailable',
    'Guest changed their order',
    'Guest left before service',
    'Service delayed',
    'Preparation error',
    'Quality complaint',
    'Incorrect price charged',
    'Approved complimentary service',
    'Incorrect discount',
    'Order assigned to wrong staff',
    'Incorrect outlet selected',
    'Reprint damaged slip',
    'Printer failed',
    'Incorrect payment method',
    'Duplicate payment',
    'Payment not received',
    'Customer refund requested',
    'Unconfirmed transfer',
  ],
  stock: [
    'Broken during service',
    'Spillage during handling',
    'Spoilage or contamination',
    'Packaging damaged',
    'Damaged during delivery',
    'Equipment failure',
    'Opening count',
    'Closing count',
    'Supplier delivery',
    'Stock transfer',
    'Breakage or damage',
    'Expired stock',
    'Waste or spoilage',
    'Incorrect unit of measure',
    'Physical count differs',
    'Missing stock',
  ],
  shift: [
    'Shift handover',
    'Relief staff unavailable',
    'Guest service in progress',
    'Outstanding payments',
    'Incorrect start time',
    'Shift extension requested',
    'Staff reassignment',
    'Schedule change',
    'Emergency cover',
  ],
  finance: [
    'Cash count discrepancy',
    'Receipt mismatch',
    'Incorrect payment method',
    'Bank settlement difference',
    'Duplicate payment',
    'Unconfirmed transfer',
    'Outstanding balance',
    'Missing supporting document',
    'Incorrect amount recorded',
    'Incorrect ledger entry',
    'Duplicate expense',
    'Posting date correction',
    'Reconciliation adjustment',
  ],
  access: [
    'New responsibilities',
    'Role change',
    'Temporary cover',
    'Access no longer required',
    'Employee departure',
    'Account recovery',
    'Security concern',
    'Scheduled access review',
    'Incorrect profile details',
  ],
  review: [
    'Incorrect entry',
    'Duplicate record',
    'Missing information',
    'Supporting evidence verified',
    'Insufficient evidence',
    'Incorrect assignment',
    'Outside approved policy',
    'Service interruption',
    'System unavailable',
    'Manager requested correction',
  ],
};
type Kind = keyof typeof reasons;
type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & {
  category: Kind;
  suggestions?: readonly string[];
  value?: string;
  onValueChange?: (reason: string) => void;
};
export function ReasonField({
  category,
  suggestions,
  value,
  onValueChange,
  name,
  minLength = 3,
  maxLength = 300,
  required,
  disabled,
  placeholder,
  id,
  ...props
}: Props) {
  const key = useId(),
    list = key + '-reasons';
  const input = useRef<HTMLInputElement>(null),
    custom = useRef<HTMLInputElement>(null);
  const [saved, save] = useState(''),
    [query, search] = useState(''),
    [open, show] = useState(false),
    [other, write] = useState(false),
    [active, point] = useState(0);
  const selected = value ?? saved;
  const choices = [...new Set(suggestions ?? reasons[category])];
  const options = [
    ...choices.filter(
      (r) =>
        r.length >= minLength &&
        r.length <= maxLength &&
        query
          .trim()
          .toLowerCase()
          .split(/\s+/)
          .every((q) => r.toLowerCase().includes(q)),
    ),
    'Others',
  ];
  const text = other || (!!selected && !choices.includes(selected));
  const update = (s: string) => {
    save(s);
    onValueChange?.(s);
  };
  const previousChoices = useRef(choices);
  useEffect(() => {
    if (!other && previousChoices.current.includes(selected) && !choices.includes(selected))
      update('');
    previousChoices.current = choices;
  });
  const choose = (s: string) => {
    search('');
    show(false);
    write(s === 'Others');
    update(s === 'Others' ? '' : s);
    if (s === 'Others') requestAnimationFrame(() => custom.current?.focus());
  };
  useEffect(() => {
    const form = input.current?.form;
    const reset = () => {
      save('');
      search('');
      write(false);
      show(false);
    };
    form?.addEventListener('reset', reset);
    return () => form?.removeEventListener('reset', reset);
  }, []);
  useEffect(() => {
    input.current?.setCustomValidity(query ? 'Choose a reason or select Others.' : '');
    custom.current?.setCustomValidity(
      text && selected.trim().length < minLength ? 'Enter a specific reason.' : '',
    );
    if (open) document.getElementById(list + active)?.scrollIntoView({ block: 'nearest' });
  }, [selected, query, text, active, open, minLength, list]);
  return (
    <span className="audit-choice">
      {name && <input type="hidden" name={name} disabled={disabled} value={selected} />}
      <span className="audit-query">
        <input
          {...props}
          id={id ?? key}
          ref={input}
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? list : undefined}
          aria-autocomplete="list"
          aria-activedescendant={open ? list + active : undefined}
          disabled={disabled}
          required={required}
          placeholder="Search or choose a reason"
          value={text ? 'Others' : selected || query}
          onFocus={(e) => {
            e.target.select();
            show(true);
            point(0);
          }}
          onClick={(e) => {
            e.currentTarget.select();
            show(true);
          }}
          onBlur={() => show(false)}
          onChange={(e) => {
            write(false);
            update('');
            search(e.target.value);
            point(0);
            show(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              show(true);
              point(
                open
                  ? (active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
                  : 0,
              );
            }
            if (open && e.key === 'Enter') {
              e.preventDefault();
              if (options[active]) choose(options[active]!);
            }
            if (open && e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              show(false);
              search('');
            }
          }}
        />
        <ChevronDown size={16} aria-hidden />
      </span>
      {open && (
        <span id={list} role="listbox" aria-label="Reasons" className="audit-options">
          {options.map((r, i) => (
            <span
              key={r}
              role="option"
              id={list + i}
              aria-selected={active === i}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.preventDefault();
                choose(r);
              }}
            >
              {r}
            </span>
          ))}
        </span>
      )}
      {text && (
        <input
          ref={custom}
          required
          disabled={disabled}
          aria-label="Specific reason"
          placeholder={placeholder || 'Enter a specific reason'}
          minLength={minLength}
          maxLength={maxLength}
          value={selected}
          onChange={(e) => update(e.target.value)}
        />
      )}
    </span>
  );
}
