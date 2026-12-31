import { reviewRows } from './import-review';
import { draftNumbers } from './commission-tools';
import { sheetDownload } from './spreadsheet';
import { useState, useEffect, useRef } from 'react';
import { unzipSync, strFromU8 } from 'fflate';
type Fields = Record<string, string>;
type Form = {
  kind: string;
  title: string;
  fields: { key: string; choices?: [string, string][]; options?: string[]; optional: boolean }[];
};
export async function workbook(file: File) {
  if (file.size > 2000000) throw Error('Select a workbook under 2 MB');
  let size = 0;
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (e) => {
      if (!['xl/sharedStrings.xml', 'xl/worksheets/sheet1.xml'].includes(e.name)) return false;
      size += e.originalSize;
      if (size > 8000000) throw Error('Workbook too large');
      return true;
    },
  });
  const xml = (key: string) =>
    new DOMParser().parseFromString(strFromU8(files[key]!), 'application/xml');
  const strings = files['xl/sharedStrings.xml']
    ? [...xml('xl/sharedStrings.xml').querySelectorAll('si')].map((s) => s.textContent)
    : [];
  return [...xml('xl/worksheets/sheet1.xml').querySelectorAll('row')]
    .map((r) => {
      const cells: string[] = [];
      for (const c of r.querySelectorAll('c')) {
        const code = c.getAttribute('r')?.match(/^([A-Z])\d+$/);
        if (!code || c.querySelector('f') || c.getAttribute('t') === 'e')
          throw Error('Use plain values in columns A to Z');
        const v = c.querySelector('v')?.textContent ?? '';
        const text =
          c.getAttribute('t') === 's' ? strings[+v] : (c.querySelector('is')?.textContent ?? v);
        if (text && /[\t\r\n]/.test(text)) throw Error('Use one line per cell');
        cells[code[1]!.charCodeAt(0) - 65] = text ?? '';
      }
      return cells.join('\t');
    })
    .join('\n');
}
export function Batch({
  form,
  post,
  reserved = [],
  linked = [],
}: {
  linked?: string[];
  reserved?: string[];
  form: Form;
  post: (rows: Fields[]) => Promise<void>;
}) {
  const [value, set] = useState(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false);
  const [prefix, setPrefix] = useState('EMP-'),
    [first, setFirst] = useState('0001');
  const logins = form.fields.find((f) => f.key === 'login')?.choices ?? [];
  const [search, filter] = useState('');
  const keys = form.fields.map((f) => f.key);
  const lines = value.split(/\r?\n/).filter((s) => s.trim());
  if (lines[0] === keys.join('\t')) lines.shift();
  const issues = reviewRows(form.fields, lines, reserved, linked);
  function link(line: string) {
    const a = line.split('\t'),
      index = keys.indexOf('login');
    if (form.kind === 'Employee' && index >= 0 && !a[index]?.trim()) {
      const matches = logins.filter(
        ([, n]) => n.trim().toLowerCase() === a[keys.indexOf('legalName')]?.trim().toLowerCase(),
      );
      if (matches.length === 1) a[index] = matches[0]![0];
    }
    return a.join('\t');
  }
  async function submit() {
    wait(true);
    fail('');
    try {
      if (!lines.length || lines.length > 500) throw Error('Select 1 to 500 rows');
      const rows = lines.map((line, i) => {
        const values = line.split('\t').map((v) => v.trim());
        if (values.length !== keys.length) throw Error('Check column count on row ' + (i + 1));
        return Object.fromEntries(
          form.fields.map((f, j) => {
            const v = values[j]!,
              choices = f.choices?.filter(
                ([id, label]) =>
                  id === v || label === v || (f.key === 'employee' && label.startsWith(v + ' · ')),
              );
            if (
              (!v && !f.optional) ||
              (v && f.options && !f.options.includes(v)) ||
              (v && choices && choices.length !== 1)
            )
              throw Error('Check ' + f.key + ' on row ' + (i + 1));
            return [f.key, choices?.[0]?.[0] ?? v];
          }),
        );
      });
      const seen = new Set<string>();
      rows.forEach((r, i) => {
        const key =
          form.kind === 'Employee'
            ? r.number
            : form.kind === 'Salary'
              ? r.employee + '|' + r.start
              : r.reference;
        if (!key || seen.has(key)) throw Error('Duplicate or missing identifier on row ' + (i + 1));
        seen.add(key);
      });
      if (form.kind === 'Employee') {
        const ids = rows.map((r) => r.login).filter(Boolean);
        if (
          new Set(ids).size !== ids.length ||
          rows.some((r) => r.login && r.login === r.supervisor)
        )
          throw Error('Check repeated accounts and self-supervision');
      }
      let sent = 0;
      while (sent < rows.length) {
        let end = Math.min(sent + 25, rows.length);
        while (end > sent && JSON.stringify(rows.slice(sent, end)).length > 11900) end--;
        if (end === sent) throw Error('Row too large');
        try {
          await post(rows.slice(sent, end));
        } catch (e) {
          throw Error(
            sent + ' submitted. Check review history before retrying. ' + (e as Error).message,
            { cause: e },
          );
        }
        sent = end;
        set(lines.slice(sent).join('\n'));
      }
      set('');
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <details className="pp-batch">
      <summary>Import {form.title.toLowerCase()} from Excel</summary>
      <p>
        Use the first sheet or paste tab-separated rows. Format dates as text (YYYY-MM-DD). Enter
        the staff number for employee and exact names for supervisors. Limit 500 rows. Each group of
        up to 25 is submitted separately. Only unsent rows remain after an interruption.
      </p>
      <button
        type="button"
        onClick={() =>
          sheetDownload(
            form.title + ' template',
            [Object.fromEntries(keys.map((k) => [k, '']))],
            'xlsx',
          )
        }
      >
        Excel template
      </button>
      {error && (
        <button
          type="button"
          onClick={() =>
            sheetDownload('Import review', [{ error, remaining: String(lines.length) }], 'csv')
          }
        >
          Download error
        </button>
      )}
      {form.kind === 'Employee' && (
        <section>
          <h3>Link existing staff accounts</h3>
          <label>
            Staff number prefix
            <input value={prefix} maxLength={10} onChange={(e) => setPrefix(e.target.value)} />
          </label>
          <label>
            Start at
            <input value={first} inputMode="numeric" onChange={(e) => setFirst(e.target.value)} />
          </label>
          <button
            type="button"
            disabled={busy || !lines.length}
            onClick={() => {
              try {
                set(
                  draftNumbers(lines, keys.indexOf('number'), prefix, first, reserved).join('\n'),
                );
                fail('');
              } catch (e) {
                fail((e as Error).message);
              }
            }}
          >
            Draft missing numbers
          </button>
          <p>
            Existing numbers stay unchanged. Check the proposed numbers against your staff register
            before submitting for review.
          </p>
          <p>
            Select accounts to add rows, then complete the remaining fields below. Matching only
            fills empty logins with a unique name. Review every match before submitting. Roles stay
            unchanged.
          </p>
          <input
            type="search"
            placeholder="Find unlinked account"
            value={search}
            onChange={(e) => filter(e.target.value)}
          />
          <button
            type="button"
            disabled={busy || lines.length >= 500}
            onClick={() => {
              const used = new Set(lines.map((line) => line.split('\t')[keys.indexOf('login')]));
              const selected = logins
                .filter(
                  ([id, n]) => !used.has(id) && n.toLowerCase().includes(search.toLowerCase()),
                )
                .slice(0, 500 - lines.length);
              if (!selected.length) return fail('No additional matching accounts');
              set(
                [
                  ...lines,
                  ...selected.map(([id, n]) =>
                    keys
                      .map((k) =>
                        k === 'login' ? id : k === 'legalName' ? n.replace(/[\t\r\n]/g, ' ') : '',
                      )
                      .join('\t'),
                  ),
                ].join('\n'),
              );
              fail('');
            }}
          >
            Draft matching accounts · up to 500
          </button>
          <div style={{ maxHeight: 168, overflow: 'auto' }}>
            {logins
              .filter(([, n]) => n.toLowerCase().includes(search.toLowerCase()))
              .map(([id, n]) => (
                <button
                  key={id}
                  type="button"
                  disabled={busy || lines.some((l) => l.split('\t')[keys.indexOf('login')] === id)}
                  onClick={() =>
                    set(
                      [
                        ...lines,
                        keys
                          .map((k) =>
                            k === 'login'
                              ? id
                              : k === 'legalName'
                                ? n.replace(/[\r\n\t]/g, ' ')
                                : '',
                          )
                          .join('\t'),
                      ].join('\n'),
                    )
                  }
                >
                  {n} · {id.slice(-6)}
                </button>
              ))}
          </div>
          <button
            type="button"
            disabled={busy || !lines.length}
            onClick={() => set(lines.map(link).join('\n'))}
          >
            Match names
          </button>
          {lines.length > 0 && (
            <div style={{ maxHeight: 240, overflow: 'auto' }}>
              <table>
                <thead>
                  <tr>
                    <th>Person</th>
                    <th>Account</th>
                    <th>Missing fields</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line, i) => {
                    const cols = line.split('\t');
                    const login = cols[keys.indexOf('login')];
                    return (
                      <tr key={i}>
                        <td>{cols[1]}</td>
                        <td>
                          {logins.find(([id, n]) => id === login || n === login)?.[1] ||
                            'Unmatched'}
                        </td>
                        <td>
                          {form.fields
                            .filter((f, j) => !f.optional && !cols[j]?.trim())
                            .map((f) => f.key)
                            .join(', ') || 'Ready for validation'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      <pre>{keys.join('\t')}</pre>
      <input
        type="file"
        accept=".xlsx"
        disabled={busy}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) {
            set('');
            try {
              set(await workbook(f));
              fail('');
            } catch {
              fail('Check the workbook. Use plain values on sheet 1.');
            }
          }
        }}
      />
      <textarea
        placeholder="Paste tab-separated rows or choose a workbook"
        aria-label="Batch preview"
        disabled={busy}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
      {error && <p role="alert">{error}</p>}
      {!!lines.length && (
        <section aria-live="polite">
          <strong>
            {issues.length} checks to resolve · {lines.length} rows
          </strong>
          {!!issues.length && (
            <>
              <button type="button" onClick={() => sheetDownload('Corrections', issues, 'xlsx')}>
                Download corrections
              </button>
              <ol>
                {issues.slice(0, 8).map((r, i) => (
                  <li key={i}>
                    Row {r.row} · {r.field} · {r.problem}
                  </li>
                ))}
              </ol>
            </>
          )}
        </section>
      )}
      <button type="button" disabled={!lines.length || busy || !!issues.length} onClick={submit}>
        Send {lines.length} for review
      </button>
    </details>
  );
}
export function Planner({
  call,
  post,
}: {
  call: (kind: string, fields: Fields) => Promise<{ pin: string; qr: string; draft: Fields[] }>;
  post: (rows: Fields[]) => Promise<void>;
}) {
  function swap(a: number, b: number) {
    if (!state || busy || !Number.isInteger(a) || !state.draft[a] || !state.draft[b] || a === b)
      return;
    const draft = state.draft.map((d) => ({ ...d }));
    const first = draft[a],
      second = draft[b];
    if (!first?.employee || !second?.employee || !first.reference || !second.reference) return;
    const swapReference = (own: string, other: string) =>
      own.slice(0, 16) + other.slice(16, -6) + own.slice(-6);
    draft[a] = {
      ...first,
      employee: second.employee,
      reference: swapReference(first.reference, second.reference),
    };
    draft[b] = {
      ...second,
      employee: first.employee,
      reference: swapReference(second.reference, first.reference),
    };
    set({ ...state, draft });
  }
  const [state, set] = useState<{ pin: string; qr: string; draft: Fields[] }>(),
    [error, fail] = useState(''),
    [busy, wait] = useState(false);
  const [rotate, toggle] = useState(false),
    [remaining, count] = useState(0);
  const issued = useRef(0),
    point = useRef(''),
    generation = useRef(0);
  const request = useRef(call);
  request.current = call;
  useEffect(() => {
    if (!state?.pin) return;
    let active = true;
    const id = setInterval(async () => {
      const left = Math.max(0, 120 - Math.ceil((Date.now() - issued.current) / 1000));
      count(left);
      if (left > 15 || (!rotate && left)) return;
      clearInterval(id);
      if (!rotate || document.hidden) {
        set(undefined);
        toggle(false);
        return;
      }
      const token = generation.current;
      const start = Date.now();
      set(undefined);
      wait(true);
      try {
        const data = await request.current('Station', { outlet: point.current });
        if (token === generation.current) {
          issued.current = start;
          count(120);
          set(data);
        }
      } catch (e) {
        fail((e as Error).message);
        toggle(false);
      } finally {
        wait(false);
      }
    }, 1000);
    const hide = () => {
      if (document.hidden && active) {
        generation.current++;
        set(undefined);
        toggle(false);
      }
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      active = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [state, rotate]);
  return (
    <details className="pp-batch">
      <summary>Generate a roster or display an attendance code</summary>
      <p>
        Use daily staffing targets and approved contracts. Check coverage and rest periods before
        submitting. Staff can scan the QR with a phone and enter the displayed PIN while signed in.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = Object.fromEntries(new FormData(e.currentTarget)) as Fields;
          wait(true);
          fail('');
          try {
            point.current = f.outlet ?? '';
            issued.current = Date.now();
            count(120);
            set(undefined);
            set(
              await call(((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement).value, f),
            );
          } catch (err) {
            fail((err as Error).message);
          } finally {
            wait(false);
          }
        }}
        onChange={() => {
          generation.current++;
          set(undefined);
          toggle(false);
        }}
      >
        <label>
          Outlet
          <input required name="outlet" />
        </label>
        <button disabled={busy} value="Station">
          New two-minute station PIN
        </button>
        {state?.pin && (
          <figure>
            <img src={state.qr} alt="Attendance PIN" />
            <figcaption>
              {state.pin} · {remaining}s remaining · {point.current}
            </figcaption>
            <button type="button" onClick={() => toggle(!rotate)}>
              {rotate ? 'Stop automatic renewal' : 'Renew every 105 seconds'}
            </button>
            <button
              type="button"
              onClick={() => {
                generation.current++;
                set(undefined);
                toggle(false);
              }}
            >
              Hide code
            </button>
            <p>Keep this tab visible. Hidden codes remain valid until replaced or expired.</p>
          </figure>
        )}
        <div className="pp-actions">
          {['start', 'end', 'open', 'close', 'breakMinutes'].map((k, i) => (
            <label key={k}>
              {k}
              <input
                name={k}
                type={i < 2 ? 'date' : i < 4 ? 'time' : 'number'}
                defaultValue={['', '', '08:00', '16:00', '0'][i]}
              />
            </label>
          ))}
        </div>
        <button disabled={busy} value="GenerateRoster">
          Preview duties
        </button>
      </form>
      {state?.draft && (
        <>
          <p>Drag a duty onto another or select a swap below. All changes need approval.</p>
          <button type="button" onClick={() => window.print()}>
            Print draft
          </button>
          <table>
            <thead>
              <tr>
                <th>Duty</th>
                <th>Swap staff with</th>
                <th>Start</th>
                <th>End</th>
              </tr>
            </thead>
            <tbody>
              {state.draft.map((d, i) => (
                <tr
                  key={i}
                  draggable={!busy}
                  onDragStart={(e) => e.dataTransfer.setData('application/x-duty', String(i))}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const raw = e.dataTransfer.getData('application/x-duty');
                    if (raw) swap(Number(raw), i);
                  }}
                >
                  <td>{d.reference}</td>
                  <td>
                    <select
                      aria-label={'Swap ' + d.reference}
                      disabled={busy}
                      value=""
                      onChange={(e) => swap(i, Number(e.target.value))}
                    >
                      <option value="" disabled>
                        Select duty
                      </option>
                      {state.draft.map(
                        (v, j) =>
                          v.employee !== d.employee && (
                            <option key={j} value={j}>
                              {v.reference}
                            </option>
                          ),
                      )}
                    </select>
                  </td>
                  <td>{d.arrival}</td>
                  <td>{d.departure}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <button
            disabled={busy}
            onClick={async () => {
              wait(true);
              try {
                let remaining = state.draft;
                while (remaining.length) {
                  await post(remaining.slice(0, 25));
                  remaining = remaining.slice(25);
                  set({ ...state, draft: remaining });
                }
                set(undefined);
              } catch (err) {
                fail((err as Error).message);
              } finally {
                wait(false);
              }
            }}
          >
            Submit proposed duties
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
export function Estimate({
  staff,
  run,
}: {
  staff: [string, string][];
  run: (fields: Fields) => Promise<{ estimate: Fields }>;
}) {
  const [answer, set] = useState(''),
    [busy, wait] = useState(false);
  return (
    <details className="pp-batch">
      <summary>Estimate gross or net pay</summary>
      <p>
        Calculate the extra bonus needed to reach a target using approved terms, deductions and
        contribution settings. No pay is recorded.
      </p>
      <form
        onChange={() => set('')}
        onSubmit={async (e) => {
          e.preventDefault();
          wait(true);
          try {
            const r = await run(Object.fromEntries(new FormData(e.currentTarget)) as Fields);
            set(
              Object.entries(r.estimate)
                .map(([k, v]) => k.replace(/[A-Z]/g, (m) => ' ' + m.toLowerCase()) + ' ₦' + v)
                .join(' · '),
            );
          } catch (err) {
            set((err as Error).message);
          } finally {
            wait(false);
          }
        }}
      >
        <label>
          Employee
          <select name="employee" required>
            {staff.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Month
          <input required name="period" type="month" />
        </label>
        <label>
          Target
          <select name="target">
            <option>Net</option>
            <option>Gross</option>
          </select>
        </label>
        <label>
          Amount (NGN)
          <input name="value" type="number" required min="0" step=".01" />
        </label>
        <button disabled={busy}>Calculate</button>
      </form>
      <output>{answer}</output>
    </details>
  );
}
