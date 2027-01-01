import { useState } from 'react';
import { sheetDownload } from './spreadsheet';
type Data = Record<string, string>;
export function MigrationDesk({
  rows,
  open,
}: {
  rows: Data[];
  open: (k: string, f: Data) => void;
}) {
  const [filter, set] = useState(''),
    [q, search] = useState('');
  const visible = rows.filter(
    (r) =>
      (!filter || filter === r.status) &&
      Object.values(r).join(' ').toLowerCase().includes(q.toLowerCase()),
  );
  if (!rows.length) return null;
  return (
    <details className="pp-batch">
      <summary>
        Staff migration centre · {rows.filter((r) => r.status === 'Linked').length} of {rows.length}{' '}
        linked
      </summary>
      <p>
        Confirm staff identity against the register before inviting a login. Use the employee
        workbook for batch entry. Confirm missing numbers after file approval. Shift windows are for
        review only.
      </p>
      <input
        aria-label="Filter staff migration"
        placeholder="Name, role or number"
        value={q}
        onChange={(e) => search(e.target.value)}
      />
      <select aria-label="File status" value={filter} onChange={(e) => set(e.target.value)}>
        <option value="">All stages</option>
        {[...new Set(rows.map((r) => r.status))].map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      <button
        disabled={!visible.length}
        onClick={() => sheetDownload('Onboarding follow-up', visible, 'xlsx')}
      >
        Download follow-up list ({visible.length})
      </button>
      <table className="pp-migration">
        <thead>
          <tr>
            {[
              'Account',
              'Role and shift windows',
              'Directory number',
              'Staff file',
              'HR invitation expires',
              'Next step',
            ].map((x) => (
              <th key={x}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visible.map((r) => (
            <tr key={r.login}>
              <td data-label="Account">
                {r.name} · {r.login?.slice(-6)}
                {r.check}
              </td>
              <td data-label="Role and shifts">
                {r.role} · {r.windows || '0'} in 30 days
              </td>
              <td data-label="Directory no.">{r.directoryNumber || 'Missing'}</td>
              <td data-label="Staff file">
                {r.number} {r.status}
              </td>
              <td data-label="HR invite expires">{r.expiry || '—'}</td>
              <td data-label="Action">
                {r.login && r.status && ['Unlinked', 'Expired'].includes(r.status) && (
                  <button onClick={() => open('StaffInvite', { login: r.login! })}>
                    Prepare invitation
                  </button>
                )}
                {r.fileId && !r.directoryNumber && r.number && !r.pendingNumber && (
                  <button
                    onClick={() =>
                      open('DirectoryNumber', { employee: r.fileId!, number: r.number! })
                    }
                  >
                    Confirm directory number
                  </button>
                )}
                {r.pendingNumber && <span>Number awaiting approval</span>}
                {r.fileId && r.directoryNumber && (
                  <span>
                    {r.directoryNumber.trim().toUpperCase() === r.number
                      ? 'Matched'
                      : 'Check numbers'}
                  </span>
                )}
                {r.login && !r.number && r.status !== 'Pending review' && (
                  <button
                    onClick={() =>
                      open('Employee', {
                        login: r.login!,
                        legalName: r.name || '',
                        number: r.directoryNumber || '',
                        department: r.department || '',
                        position: r.position || '',
                      })
                    }
                  >
                    Prepare file
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
export function controlTotals(rows: Data[], group: string, pass: string): Data[] {
  return [...new Set(rows.map((x) => x[group]))].sort().map((value) => {
    const lines = rows.filter((x) => x[group] === value);
    const pending = lines.filter((x) => x.status !== pass);
    const sums =
      group === 'period'
        ? Object.fromEntries(
            ['gross', 'paye', 'employeePension', 'net', 'employerCost'].map((k) => [
              k,
              (lines.reduce((s, x) => s + Math.round(Number(x[k]) * 100), 0) / 100).toFixed(2),
            ]),
          )
        : {};
    return {
      [group]: value,
      records: String(lines.length),
      exceptions: String(pending.length),
      ...sums,
      ...(group === 'serviceTeam'
        ? { readiness: Math.floor(((lines.length - pending.length) * 100) / lines.length) + '%' }
        : {}),
      conclusion: pending.length ? 'Review required' : 'Ready for independent review',
    };
  });
}
export function Certification({
  rows,
  department = false,
}: {
  rows: Data[];
  department?: boolean;
}) {
  const key = department ? 'serviceTeam' : 'period',
    title = department ? 'Department readiness' : 'Parallel payroll comparison · NGN';
  const summary = controlTotals(rows, key, department ? 'Verified' : 'Agrees');
  if (!summary.length) return null;
  function print(r: Data) {
    const win = window.open('', '_blank');
    if (!win) return;
    win.opener = null;
    const doc = win.document;
    function add(tag: string, text: string) {
      const node = doc.createElement(tag);
      node.textContent = text;
      doc.body.append(node);
      return node;
    }
    doc.title = title;
    doc.body.style.cssText = 'font:14px system-ui;margin:6%;line-height:1.6';
    add('h2', 'LadyLynx POS');
    add('h1', title);
    add('p', new Date().toISOString());
    add('h3', r[key] + ' · ' + r.conclusion);
    add(
      'p',
      Object.entries(r)
        .map(([k, v]) => k + ' ' + v)
        .join('  ·  '),
    );
    for (const x of rows.filter((x) => x[key] === r[key]))
      add(
        'p',
        Object.entries(x)
          .map(([k, v]) => k + ' ' + v)
          .join('  ·  '),
      ).style.breakInside = 'avoid';
    add(
      'p',
      'I independently checked the evidence and recorded all exceptions. This review does not authorise payment or activation.',
    );
    add('p', 'Reviewer __________________ Signature __________________ Date __________');
    win.print();
  }
  return (
    <details className="pp-batch">
      <summary>{title} · review certificates</summary>
      {!department && (
        <p>
          Calculated less historical amounts. Opposing differences still need individual review.
          Missing records count as exceptions.
        </p>
      )}
      <button onClick={() => sheetDownload(title.split(' · ')[0] ?? title, summary, 'xlsx')}>
        Export totals
      </button>
      <table>
        <thead>
          <tr>
            {Object.keys(summary[0] ?? {}).map((k) => (
              <th key={k}>{k}</th>
            ))}
            <th>Evidence</th>
          </tr>
        </thead>
        <tbody>
          {summary.map((r) => (
            <tr key={r[key]}>
              {Object.entries(r).map(([k, v]) => (
                <td key={k}>{v}</td>
              ))}
              <td>
                <button onClick={() => print(r)}>Print review</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
