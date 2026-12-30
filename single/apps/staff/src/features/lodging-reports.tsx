import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api } from '../lib/api.js';
import type { State } from '../lib/hotel-fields.js';

type Row = { title: string; note: string };
type Report = {
  title: string;
  summary: Row[];
  sections: { title: string; rows: Row[] }[];
  csv?: string;
};
export function LodgingReports({
  url,
  today,
  rights,
}: {
  url: string;
  today: string;
  rights: NonNullable<State['reporting']>;
}) {
  const [mode, setMode] = useState(rights.view ? 'management' : 'previous');
  const report = useMutation({
    mutationFn: (body: string) =>
      api<Report>(url + '/lodging-reports', {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'application/json' },
      }),
    gcTime: 0,
    retry: false,
    onSuccess: (r) => {
      if (!r.csv) return;
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([r.csv], { type: 'text/csv;charset=utf-8' }));
      link.download = 'lodging-summary.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    },
  });
  const data = report.data;
  return (
    <section aria-label="Lodging reports">
      <h2>Management reports</h2>
      <p>
        Review posted room nights and current exceptions. Guest register drafts exclude names,
        documents and attachments.
      </p>
      <form
        onChange={() => report.reset()}
        onSubmit={(e) => {
          e.preventDefault();
          const fields = new FormData(e.currentTarget);
          const download =
            (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'download';
          report.mutate(JSON.stringify({ ...Object.fromEntries(fields), mode, download }));
        }}
      >
        <fieldset disabled={report.isPending}>
          <label>
            Report
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              {rights.view && <option value="management">Lodging performance</option>}
              {rights.register && <option value="previous">Register · previous 24 hours</option>}
              {rights.register && rights.notice && (
                <option value="notice">Register · written notice</option>
              )}
            </select>
          </label>
          {mode === 'management' && (
            <>
              <label>
                First service date
                <input type="date" name="from" max={today} defaultValue={today} required />
              </label>
              <label>
                Last service date
                <input type="date" name="to" max={today} defaultValue={today} required />
              </label>
              <p>Select up to 366 days. Current queues reflect the time of review.</p>
            </>
          )}
          {mode === 'notice' && (
            <>
              <label>
                Notice reference
                <input required name="reference" maxLength={64} />
              </label>
              <label>
                Start · Lagos
                <input name="start" type="datetime-local" required />
              </label>
              <label>
                End · Lagos (exclusive)
                <input name="end" type="datetime-local" required />
              </label>
            </>
          )}
          <button type="submit">Review report</button>
          {mode === 'management' && rights.download && (
            <button type="submit" value="download">
              Download audited CSV summary
            </button>
          )}
        </fieldset>
      </form>
      {report.isPending && <p role="status">Preparing report…</p>}
      {report.error && <p role="alert">{report.error.message}</p>}
      {data && (
        <>
          <h3>{data.title}</h3>
          <div className="hc-days">
            {data.summary.map((r) => (
              <div key={r.title}>
                <small>{r.title}</small>
                <b>{r.note}</b>
              </div>
            ))}
          </div>
          {data.sections.map((s) => (
            <details key={s.title}>
              <summary>
                {s.title} · {s.rows.length}
              </summary>
              {s.rows.length ? (
                s.rows.map((r, i) => (
                  <p key={i}>
                    <strong>{r.title}</strong> · {r.note}
                  </p>
                ))
              ) : (
                <p>No matching records.</p>
              )}
            </details>
          ))}
        </>
      )}
    </section>
  );
}
