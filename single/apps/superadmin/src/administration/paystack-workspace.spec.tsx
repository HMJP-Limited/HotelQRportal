import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Collections } from './collections.js';
import { Distribution } from './distribution.js';
import { adminPages } from './navigation-data.js';

vi.mock('../api.js', () => ({ ownerApi: vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

describe('Paystack workspaces', () => {
  it('distinguishes guest wallets, assigned and available pool accounts', () => {
    vi.stubGlobal('location', { origin: 'https://admin.example' });
    const client = new QueryClient();
    const active = { status: 'active', availableAt: '2020-01-01T00:00:00Z' };
    client.setQueryData(['collections', 'hotel'], {
      configured: false,
      outlets: [],
      history: [],
      credits: [],
      exceptions: [{ amount: 12500 }],
      accounts: [
        { ...active, id: 'ready' },
        { ...active, id: 'busy' },
        { ...active, id: 'wallet', memberId: 'member' },
      ],
      allocations: [{ accountId: 'busy' }],
      policy: { target: 100, enabled: false, mode: 'pool' },
    });
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <Collections propertyId="hotel" navigate={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(html).toContain('Gateway key required');
    expect(html).toContain('Guest Check and Sales Receipt');
    expect(html).toContain('<option value="barcode" selected="">Barcode (Code 128)');
    expect(html).toContain('<option value="qr">QR code</option>');
    expect(html).toContain('2 <em>/ 100</em>');
    expect(html).toContain('<strong>1</strong><small>Ready to assign</small>');
    expect(html).toContain('₦125.00');
    expect(html).toContain('https://admin.example/api/v1/payments/paystack/hotel/webhook');
  });

  it.each(Object.entries(adminPages).filter(([key]) => key.startsWith('distribution/')))(
    'renders %s before a split profile exists',
    (key, title) => {
      const client = new QueryClient();
      client.setQueryData(['distribution', 'hotel', '', '', 0], {
        outlets: [],
        users: [],
        banks: [],
        versions: [],
        rows: [],
        report: [],
        history: [],
        timeZone: 'Africa/Lagos',
      });
      const html = renderToStaticMarkup(
        <QueryClientProvider client={client}>
          <Distribution
            page={key.slice('distribution/'.length)}
            property="hotel"
            navigate={vi.fn()}
          />
        </QueryClientProvider>,
      );
      expect(html).toContain('<h1>' + title.replaceAll('&', '&amp;') + '</h1>');
      expect(html).toContain('data-active="false"');
      expect(html).not.toContain('Emergency pause');
    },
  );
});
