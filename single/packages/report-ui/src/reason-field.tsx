import { useEffect, useId, useRef, useState, type InputHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import './reason-field.css';

const reasons = {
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
  value?: string;
  onValueChange?: (reason: string) => void;
};
export function ReasonField({
  category,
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
  const choices = [
    ...new Set([...reasons[category], ...reasons.review, ...Object.values(reasons).flat()]),
  ];
  const options = [
    ...choices.filter(
      (r) =>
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
              choose(options[active]!);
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
