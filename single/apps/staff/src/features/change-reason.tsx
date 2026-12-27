import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  auditReason,
  decodeReason,
  matchingReasons,
  maxDetail,
  other,
  type ChangeKind,
} from './change-reasons.js';
import './change-reason.css';

type Props = {
  kind: ChangeKind;
  disabled: boolean;
  initial?: string;
  onChange?: (value: string) => void;
};

export function ChangeReason({ kind, disabled, initial = '', onChange }: Props) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const details = useRef<HTMLInputElement>(null);
  const [selection, select] = useState(() => decodeReason(initial));
  const { choice, detail } = selection;
  const [query, search] = useState('');
  const [open, expand] = useState(false);
  const [active, highlight] = useState(0);
  const matches = matchingReasons(kind, query);
  const options = matches.includes(other) ? matches : [...matches, other];
  const value = auditReason(choice, detail);
  const listId = id + '-options';
  const optionId = (index: number) => listId + '-' + index;

  useEffect(() => {
    if (open) document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' });
  }, [open, active, query]);
  useEffect(() => {
    field.current?.setCustomValidity(query ? 'Choose a reason from the list.' : '');
    details.current?.setCustomValidity(value ? '' : 'Enter at least five characters.');
  }, [query, choice, value]);

  function update(next: string, note = '') {
    select({ choice: next, detail: note });
    onChange?.(auditReason(next, note));
  }
  function show() {
    highlight(Math.max(0, options.indexOf(choice)));
    expand(true);
    field.current?.select();
  }
  function pick(label: string) {
    update(label, label === choice ? detail : '');
    search('');
    expand(false);
    if (label === other) requestAnimationFrame(() => details.current?.focus());
  }
  return (
    <div className="change-reason">
      <label htmlFor={id}>
        {kind === 'recorded' ? 'Reason for correction' : 'Reason for change'}
      </label>
      <input type="hidden" name="reason" value={value} />
      <div className="reason-control">
        <input
          id={id}
          ref={field}
          type="text"
          role="combobox"
          required
          autoComplete="off"
          placeholder="Search or choose a reason"
          maxLength={100}
          disabled={disabled}
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open ? optionId(active) : undefined}
          value={choice || query}
          onFocus={show}
          onClick={() => {
            if (!open) show();
            else if (choice) field.current?.select();
          }}
          onBlur={() => expand(false)}
          onChange={(e) => {
            update('');
            search(e.target.value);
            highlight(0);
            expand(true);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              if (!open) show();
              else
                highlight(
                  (active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length,
                );
            } else if (open && (e.key === 'Enter' || e.key === 'Escape')) {
              e.preventDefault();
              e.stopPropagation();
              if (e.key === 'Escape') expand(false);
              else if (options[active]) pick(options[active]);
            }
          }}
        />
        <ChevronDown aria-hidden size={18} />
        {open && (
          <div
            id={listId}
            className="reason-options"
            role="listbox"
            aria-label="Reasons"
            onMouseDown={(e) => e.preventDefault()}
          >
            {options.map((label, i) => (
              <div
                key={label}
                id={optionId(i)}
                role="option"
                aria-selected={choice === label}
                data-active={active === i}
                onClick={() => pick(label)}
              >
                {label === other ? 'Others — explain your reason' : label}
              </div>
            ))}
          </div>
        )}
      </div>
      {choice === other && (
        <label>
          Explain the reason
          <input
            type="text"
            autoComplete="off"
            ref={details}
            required
            disabled={disabled}
            minLength={5}
            maxLength={maxDetail}
            value={detail}
            placeholder="At least 5 characters"
            onChange={(e) => update(other, e.target.value)}
          />
        </label>
      )}
    </div>
  );
}
