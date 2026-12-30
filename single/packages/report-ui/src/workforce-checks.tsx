import { useState } from 'react';
import { ArrowRight, ClipboardCheck } from 'lucide-react';
type Check = { area: string; title: string; total: number; pending: number };
export function WorkforceChecks({
  checks,
  open,
}: {
  checks: Check[];
  open: (area: string, title: string) => void;
}) {
  const [only, filter] = useState(false);
  const pending = checks.filter((c) => c.pending);
  if (!checks.length) return null;
  return (
    <section className="workforce-checks" aria-label="Daily controls">
      <header>
        <strong>
          <ClipboardCheck size={19} /> Daily controls
        </strong>
        <button type="button" aria-pressed={only} onClick={() => filter(!only)}>
          Needs review ({pending.length})
        </button>
      </header>
      <p>
        Approved records in your areas. A clear list does not certify a payroll or bank transfer.
      </p>
      <div>
        {(only ? pending : checks).map((c) => (
          <button
            type="button"
            key={c.title}
            disabled={!c.total}
            onClick={() => open(c.area, c.title)}
          >
            <small>
              {c.area} · {c.total} records
            </small>
            <strong>{c.title.split(' · ')[0]}</strong>
            <span data-warning={c.pending > 0}>
              {!c.total ? 'No records' : c.pending ? c.pending + ' to review' : 'No flags'}
              {c.total > 0 && <ArrowRight size={16} />}
            </span>
          </button>
        ))}
      </div>
      {only && !pending.length && <p role="status">No flagged records in these checks.</p>}
    </section>
  );
}
