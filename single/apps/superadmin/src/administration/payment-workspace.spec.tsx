import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PosOperations } from './pos-operations.js';
import { PaymentLinks } from './payment-settings.js';
import { adminPages } from './navigation-data.js';

vi.mock('../api.js', () => ({ ownerApi: vi.fn() }));

describe('Payment administration', () => {
  it('links the eight workspaces and marks only the active destination', () => {
    const html = renderToStaticMarkup(<PaymentLinks current="payments/providers" />);
    const links = [...html.matchAll(/href="\/([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(links).size).toBe(8);
    for (const key of links) expect(adminPages).toHaveProperty(key);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toContain('href="/payments/providers" aria-current="page"');
  });

  it.each(['off', 'manual', 'simulation'])(
    'renders saved Moniepoint mode %s with scoped records',
    (mode) => {
      const client = new QueryClient();
      const created = '2026-01-01T12:00:00Z';
      client.setQueryData(['/api/v1/admin/properties/hotel/pos-operations'], {
        routing: { settings: { enabled: false, rules: [] } },
        moniepoint: {
          revision: 1,
          settings: { mode, terminals: [{ terminal: 'MP-1', name: 'Main', outlet: 'bar' }] },
        },
        outlets: [{ id: 'bar', name: 'Bar' }],
        activity: [
          { action: 'updated.moniepoint', reason: 'New terminal', createdAt: created },
          { action: 'updated.routing', reason: 'New split', createdAt: created },
        ],
        recent: [
          {
            id: 'sample',
            created,
            terminal: 'MP-1',
            channel: 'POS',
            simulation: true,
            reference: 'PRIVATE-234567',
            suffix: '234567',
            amount: 320025,
            state: 'matched',
          },
        ],
      });
      const html = renderToStaticMarkup(
        <QueryClientProvider client={client}>
          <PosOperations bank propertyId="hotel" navigate={vi.fn()} />
        </QueryClientProvider>,
      );
      expect(html.includes('Test reference matching')).toBe(mode === 'simulation');
      expect(html).toContain('New terminal');
      expect(html).not.toContain('New split');
      expect(html).toContain('…234567');
      expect(html).not.toContain('PRIVATE');
      expect(html).toContain('Test · matched');
      expect(html).toContain('₦3,200.25');
    },
  );
});
