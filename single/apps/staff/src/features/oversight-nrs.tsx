import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api.js';
import { Table } from './oversight.js';
export type Queue = {
  mode: string;
  provider: string;
  tin: boolean;
  configured: boolean;
  orders: {
    id: string;
    number: string;
    invoiceType: string;
    financialRevision: number;
    firsRecords: {
      id: string;
      invoiceRevision: number;
      invoiceNumber: string;
      status: string;
      sandbox: boolean;
      firsReference?: string;
      attempts: number;
      errorCode?: string;
      nextAttemptAt?: string;
      transmittedAt?: string;
    }[];
  }[];
};
export function Nrs({ base, x, operate }: { base: string; x: Queue; operate: boolean }) {
  const client = useQueryClient(),
    [msg, say] = useState(''),
    [busy, wait] = useState(false),
    [filter, set] = useState('');
  async function process(order?: Queue['orders'][number]) {
    if (
      order &&
      !window.confirm(
        'Process ' +
          order.number +
          ' in ' +
          x.mode.toUpperCase() +
          '? This may transmit the invoice. Confirm the tax basis, buyer and provider status.',
      )
    )
      return;
    wait(true);
    try {
      const result = await api<{ reference?: string; status?: string }>(
        base + '/nrs/' + (order ? 'process' : 'test'),
        {
          method: 'POST',
          body: JSON.stringify(
            order
              ? {
                  mode: x.mode,
                  order: order.id,
                  revision: order.financialRevision,
                  record: order.firsRecords.find(
                    (f) => f.invoiceRevision === order.financialRevision,
                  )?.id,
                }
              : {},
          ),
        },
      );
      say(
        order
          ? 'Invoice state · ' + result.status
          : 'Local simulation · ' + result.reference + ' · No external submission.',
      );
      await client.invalidateQueries({
        predicate: (q) => String(q.queryKey[1]).startsWith(base + '/report'),
      });
    } catch (e) {
      say(String(e));
    } finally {
      wait(false);
    }
  }
  const rows = x.orders.flatMap((o) => {
    const current = o.firsRecords.some((f) => f.invoiceRevision === o.financialRevision);
    return [...(current ? [] : [undefined]), ...o.firsRecords].map((f) => {
      const status = f?.status ?? 'Missing';
      const ready =
        x.configured &&
        operate &&
        (!f ||
          (['failed', 'pending'].includes(status) &&
            f.invoiceRevision === o.financialRevision &&
            f.sandbox === (x.mode === 'sandbox')));
      return [
        o.number,
        o.invoiceType,
        f?.invoiceNumber ?? '—',
        f ? (f.sandbox ? 'Sandbox' : 'Live') : '—',
        status,
        f?.firsReference,
        f?.attempts,
        f?.errorCode,
        f?.nextAttemptAt ?? f?.transmittedAt,
        ready ? (
          <button disabled={busy} onClick={() => void process(o)}>
            {!f ? 'Prepare' : status === 'failed' ? 'Retry' : 'Transmit'}
          </button>
        ) : null,
      ];
    });
  });
  return (
    <details className="ov-box">
      <summary>NRS e-invoicing</summary>
      <h3>
        {x.provider} · {x.mode.toUpperCase()}
      </h3>
      <p>
        Merchant TIN {x.tin ? 'present' : 'missing'} ·{' '}
        {x.configured ? 'Adapter configured' : 'Transmission unavailable'} ·{' '}
        {rows.filter((r) => r[4] === 'Missing').length} missing documents
      </p>
      <p>
        Confirm onboarding and provider acceptance separately. Local simulation uses sample data and
        never contacts NRS.
      </p>
      <div className="ov-row">
        {operate && (
          <button disabled={busy} onClick={() => void process()}>
            Run local simulation
          </button>
        )}
        <input
          type="search"
          placeholder="Invoice, status or IRN"
          value={filter}
          onChange={(e) => set(e.target.value)}
        />
      </div>
      <p role="status">{msg}</p>
      <Table
        columns={[
          'Order',
          'Type',
          'Invoice',
          'Mode',
          'State',
          'IRN',
          'Attempts',
          'Exception',
          'Next attempt / sent UTC',
          'Action',
        ]}
        rows={rows.filter((v) =>
          v.slice(0, 9).join(' ').toLowerCase().includes(filter.toLowerCase()),
        )}
      />
    </details>
  );
}
