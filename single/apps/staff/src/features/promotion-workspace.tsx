import { Link, redirect } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, BadgePercent, RefreshCw, Tag } from 'lucide-react';
import { useState } from 'react';
import { pos } from '../desktop/bridge.js';
import { api } from '../lib/api.js';
import { assistance } from '../lib/assistance.js';
import { currentUser } from '../lib/auth.js';
import { canSee } from '../lib/portal-policy.js';
import { SupportNotice } from './support-workspace.js';
import { TransactionPanel } from './transactions.js';
import './staff-support.css';
import './promotion-workspace.css';

type Campaign = {
  id: string;
  name: string;
  kind: 'fixed' | 'percent';
  value: number;
  outlets: string[];
  channels: ('guest_qr' | 'guest_app' | 'staff')[];
  code: string | null;
  codeRequired: boolean;
  menuSections: string[];
  restrictedItems: number;
  minimumMinor: number | null;
  startsAt: string | null;
  endsAt: string | null;
  status: 'active' | 'scheduled' | 'limit_reached';
};
type Workspace = {
  baseCurrency: string;
  timeZone: string;
  campaigns: Campaign[];
  discountOutlets: { id: string; name: string; limit: number | null }[];
  canManage: boolean;
};
const channelName = { guest_qr: 'Guest QR', guest_app: 'Guest app', staff: 'Staff orders' };
const campaignStatus = { active: 'Active', scheduled: 'Scheduled', limit_reached: 'Limit reached' };
const money = (amount: number, currency: string) =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(amount / 100);

export function promotionProperty(id: string) {
  const user = currentUser();
  if (!user) throw redirect({ to: '/login' });
  const property = id || user.roles[0]?.propertyId;
  if (
    !property ||
    assistance ||
    pos?.practice ||
    !user.roles.some((role) => role.propertyId === property)
  )
    throw redirect({ to: '/' });
  return property;
}

export function usePromotionWorkspace(property: string, user: string, enabled = true) {
  return useQuery({
    queryKey: ['staff-promotion-workspace', property, user],
    queryFn: () => api<Workspace>('/api/v1/staff/promotions/' + property),
    enabled: enabled && !!property && !!user && !assistance && !pos?.practice,
    retry: false,
    staleTime: 60_000,
  });
}

export function PromotionWorkspace({
  property,
  mode,
}: {
  property: string;
  mode: 'campaigns' | 'discounts';
}) {
  const user = currentUser()!;
  const query = usePromotionWorkspace(property, user.id);
  const hotel = query.data;
  const [outlet, setOutlet] = useState('');
  const [open, setOpen] = useState(false);
  const site = hotel?.discountOutlets.find((item) => item.id === outlet);
  const admin = useQuery({
    queryKey: ['staff-public-capabilities'],
    queryFn: async () => {
      const response = await fetch('/api/v1/auth/sso/status');
      if (!response.ok) throw Error('Portal details unavailable');
      return response.json() as Promise<{ adminOrigin?: string | null }>;
    },
    enabled: mode === 'campaigns' && !!hotel?.canManage,
    staleTime: 300_000,
    retry: false,
  });
  let campaignSettings = '';
  if (admin.data?.adminOrigin) {
    try {
      const url = new URL(admin.data.adminOrigin);
      if (url.protocol === 'https:' || url.protocol === 'http:')
        campaignSettings = url.origin + '/settings/promotions';
    } catch {
      // The ordering and discount workflows can still run without this settings link.
    }
  }
  const title = mode === 'campaigns' ? 'Promotions & codes' : 'Order discounts';
  const Icon = mode === 'campaigns' ? Tag : BadgePercent;
  return (
    <section
      className="staff-support staff-support-page promotion-workspace"
      aria-labelledby="promotion-workspace-title"
    >
      <header className="support-workspace-banner">
        <span className="support-workspace-symbol">
          <Icon size={26} aria-hidden />
        </span>
        <div>
          <h1 id="promotion-workspace-title">{title}</h1>
          <p>
            {mode === 'campaigns'
              ? 'Check available offers, eligible outlets and order channels.'
              : 'Apply a fixed or percentage discount to an eligible unpaid order.'}
          </p>
        </div>
        <button
          className="ops-button support-refresh"
          type="button"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw size={16} aria-hidden /> Refresh
        </button>
      </header>
      {query.isError && (
        <SupportNotice title="Could not load promotion and discount access" error>
          <button className="ops-button" type="button" onClick={() => void query.refetch()}>
            Retry
          </button>
        </SupportNotice>
      )}
      {!hotel && !query.isError && <SupportNotice title="Loading promotion and discount access…" />}
      {hotel && (
        <nav className="support-workspace-nav" aria-label="Promotion & Discount">
          <Link
            to="/promotions"
            search={{ propertyId: property }}
            aria-current={mode === 'campaigns' ? 'page' : undefined}
          >
            <Tag size={16} aria-hidden /> Promotions &amp; codes
          </Link>
          {hotel.discountOutlets.length > 0 && (
            <Link
              to="/order-discounts"
              search={{ propertyId: property }}
              aria-current={mode === 'discounts' ? 'page' : undefined}
            >
              <BadgePercent size={16} aria-hidden /> Order discounts
            </Link>
          )}
        </nav>
      )}
      {hotel && mode === 'campaigns' && (
        <>
          <div className="support-order-actions">
            {canSee(user, '/assisted-orders', property) && (
              <Link className="ops-button" to="/assisted-orders">
                Place an order <ArrowUpRight size={15} aria-hidden />
              </Link>
            )}
            {canSee(user, '/management/outlet-menu', property) && (
              <Link className="ops-button" to="/management/outlet-menu">
                Outlet item promotions <ArrowUpRight size={15} aria-hidden />
              </Link>
            )}
            {hotel.canManage && campaignSettings && (
              <a className="ops-button" href={campaignSettings}>
                Manage campaigns in QR Admin <ArrowUpRight size={15} aria-hidden />
              </a>
            )}
          </div>
          {hotel.campaigns.length ? (
            <div className="promotion-workspace-list">
              {hotel.campaigns.map((campaign) => (
                <article className="staff-support-card promotion-workspace-card" key={campaign.id}>
                  <header>
                    <h2>{campaign.name}</h2>
                    <span
                      className="staff-support-state"
                      data-state={campaign.status === 'active' ? 'completed' : 'open'}
                    >
                      {campaignStatus[campaign.status]}
                    </span>
                  </header>
                  <div className="promotion-workspace-value">
                    {campaign.kind === 'percent'
                      ? `${campaign.value / 100}% off`
                      : `${money(campaign.value, hotel.baseCurrency)} off`}
                  </div>
                  <div>
                    {campaign.code ? (
                      <>
                        Promo code <code>{campaign.code}</code>
                      </>
                    ) : campaign.codeRequired ? (
                      'Guest promo code required'
                    ) : (
                      'Applies automatically'
                    )}
                  </div>
                  <dl>
                    <div>
                      <dt>Outlets</dt>
                      <dd>{campaign.outlets.join(', ')}</dd>
                    </div>
                    <div>
                      <dt>Channels</dt>
                      <dd>
                        {campaign.channels.length
                          ? campaign.channels.map((channel) => channelName[channel]).join(', ')
                          : 'All channels'}
                      </dd>
                    </div>
                    {(campaign.menuSections.length > 0 || campaign.restrictedItems > 0) && (
                      <div>
                        <dt>Eligible items</dt>
                        <dd>
                          {[
                            campaign.menuSections.join(', '),
                            campaign.restrictedItems
                              ? `${campaign.restrictedItems} selected products`
                              : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </dd>
                      </div>
                    )}
                    {campaign.minimumMinor !== null && (
                      <div>
                        <dt>Minimum eligible spend</dt>
                        <dd>{money(campaign.minimumMinor, hotel.baseCurrency)}</dd>
                      </div>
                    )}
                    {(campaign.startsAt || campaign.endsAt) && (
                      <div>
                        <dt>Campaign dates</dt>
                        <dd>
                          {[campaign.startsAt, campaign.endsAt]
                            .flatMap((date) =>
                              date
                                ? [
                                    new Intl.DateTimeFormat('en-NG', {
                                      timeZone: hotel.timeZone,
                                      dateStyle: 'medium',
                                      timeStyle: 'short',
                                    }).format(new Date(date)),
                                  ]
                                : [],
                            )
                            .join(' – ')}
                        </dd>
                      </div>
                    )}
                  </dl>
                </article>
              ))}
            </div>
          ) : (
            <SupportNotice title="No active or upcoming campaigns in your outlets" />
          )}
        </>
      )}
      {hotel &&
        mode === 'discounts' &&
        (hotel.discountOutlets.length ? (
          <>
            <div className="promotion-discount-panel">
              <h2>Choose an outlet</h2>
              <p>
                The order’s current balance and your outlet limit determine the available discount.
              </p>
              <div className="promotion-outlet-list">
                {hotel.discountOutlets.map((item) => (
                  <button
                    className="ops-button"
                    type="button"
                    key={item.id}
                    onClick={() => {
                      setOutlet(item.id);
                      setOpen(true);
                    }}
                  >
                    <BadgePercent size={18} aria-hidden />
                    <span>
                      <strong>{item.name}</strong>
                      {item.limit != null && (
                        <small>Maximum {money(item.limit, hotel.baseCurrency)}</small>
                      )}
                    </span>
                    <ArrowUpRight size={16} aria-hidden />
                  </button>
                ))}
              </div>
            </div>
            {site && open && (
              <TransactionPanel
                property={property}
                operator={user.id}
                sites={[site]}
                onlyAction="discount"
                close={() => setOpen(false)}
              />
            )}
          </>
        ) : (
          <SupportNotice title="Your account has no order discount access for this hotel" />
        ))}
    </section>
  );
}
