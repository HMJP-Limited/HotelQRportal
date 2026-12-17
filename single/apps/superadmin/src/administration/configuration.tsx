import { useState, type MouseEvent, type ReactNode } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Building2,
  CheckCheck,
  CircleHelp,
  CreditCard,
  Globe2,
  MapPin,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { SystemOverview } from '@hotelqr/contracts';
import type { OwnerSection } from './navigation-data.js';
import {
  configurationFeatures,
  configurationGroups,
  matchesConfiguration,
  staffConfigurationOrigin,
  type ConfigurationFeature,
} from './configuration-data.js';
import { AdminDialog } from './dialog.js';
import './system-overview.css';
import './configuration.css';

interface HubOutlet {
  id: string;
  nameI18n: Record<string, string>;
  _count: { tables: number; outletMenuItems: number };
}
export interface HubProperty {
  id: string;
  name: string;
  status: string;
  baseCurrency: string;
  locale: string;
  timeZone: string;
  _count: { rooms: number; menuItems: number };
  outlets: HubOutlet[];
}
const number = (value: number | undefined) =>
  value === undefined ? '—' : value.toLocaleString('en-GB');
const human = (value: string) => value.replaceAll('_', ' ');
const total = (outlets: HubOutlet[], field: 'tables' | 'outletMenuItems') =>
  outlets.every((o) => typeof o._count?.[field] === 'number')
    ? outlets.reduce((n, o) => n + o._count[field], 0)
    : undefined;

export function HotelConfigurationPage({
  properties,
  propertyId,
  integrations,
  generatedAt,
  staffOrigin,
  navigate,
  refresh,
  refreshing,
  stale,
}: {
  properties: HubProperty[];
  propertyId: string;
  integrations?: SystemOverview['integrations'];
  generatedAt?: string;
  staffOrigin: string;
  navigate: (section: OwnerSection) => void;
  refresh: () => void;
  refreshing: boolean;
  stale: boolean;
}) {
  const [query, setQuery] = useState(''),
    [area, setArea] = useState('all'),
    [guide, setGuide] = useState(false);
  const property = properties.find((p) => p.id === propertyId);
  const origin = staffConfigurationOrigin(staffOrigin);
  if (!property)
    return (
      <div className="owner-page">
        <h1>Hotel configuration</h1>
        <p role="status">
          No accessible property is available. Refresh the hotel view to try again.
        </p>
      </div>
    );
  const tables = total(property.outlets, 'tables'),
    entries = total(property.outlets, 'outletMenuItems');
  const connection = integrations?.find((row) => row.propertyId === property.id);
  const groups = configurationGroups
    .filter((group) => area === 'all' || area === group.id)
    .map((group) => ({
      ...group,
      items: group.items.filter((feature) => matchesConfiguration(feature, group.title, query)),
    }))
    .filter((group) => group.items.length);
  const resultCount = groups.reduce((n, g) => n + g.items.length, 0);
  const reset = () => {
    setQuery('');
    setArea('all');
  };
  const find = (id: string) => configurationFeatures.find((f) => f.id === id)!;
  const recorded = (value: string | null | undefined) =>
    value === undefined
      ? 'Unavailable'
      : !value || value === 'none'
        ? 'Not selected'
        : human(value);
  const basics = Boolean(
    property.name?.trim() && property.locale && property.timeZone && property.baseCurrency,
  );
  const essentials: Array<{
    title: string;
    detail: string;
    value: string;
    recorded: boolean;
    feature: ConfigurationFeature;
  }> = [
    {
      title: 'Hotel details',
      detail: 'Hotel identity, contacts and invoice details.',
      value: basics ? 'Saved' : 'Review details',
      recorded: basics,
      feature: find('settings/hotel-information'),
    },
    {
      title: 'Service outlets',
      detail: 'The places guests can order from.',
      value: `${number(property.outlets.length)} created`,
      recorded: property.outlets.length > 0,
      feature: find('outlets'),
    },
    {
      title: 'Guest destinations',
      detail: 'Registered rooms and outlet tables.',
      value: `${number(property._count.rooms)} rooms · ${number(tables)} tables`,
      recorded: property._count.rooms > 0 || (tables ?? 0) > 0,
      feature: find('destinations'),
    },
    {
      title: 'Catalog & outlet menus',
      detail: 'Shared products and their outlet menu entries.',
      value: `${number(property._count.menuItems)} items · ${number(entries)} entries`,
      recorded: property._count.menuItems > 0 && (entries ?? 0) > 0,
      feature: find('menus'),
    },
  ];
  const connections: Array<{
    icon: LucideIcon;
    title: string;
    value: string;
    feature: ConfigurationFeature;
  }> = [
    {
      icon: CreditCard,
      title: 'Payment provider',
      value: recorded(connection?.payments),
      feature: find('payments/providers'),
    },
    {
      icon: MapPin,
      title: 'Room charges & PMS',
      value: recorded(connection?.roomCharges),
      feature: find('payments/room-charges'),
    },
    {
      icon: Printer,
      title: 'Kitchen printing',
      value: recorded(connection?.printing),
      feature: find('settings/printers'),
    },
    {
      icon: QrCode,
      title: 'FIRS invoice mode',
      value: connection ? human(connection.invoicing) : 'Unavailable',
      feature: find('payments/firs'),
    },
    {
      icon: ShieldCheck,
      title: 'Corporate SSO',
      value: connection ? (connection.sso ? 'Enabled' : 'Disabled') : 'Unavailable',
      feature: find('access/sso'),
    },
  ];
  const context: LinkContext = { propertyId, origin, navigate };
  return (
    <div className="owner-page system-overview configuration-hub">
      <header className="sys-heading">
        <div>
          <span className="sys-eyebrow">
            <span /> HOTEL ADMINISTRATION
          </span>
          <h1>Hotel configuration</h1>
          <p>
            Everything you need to set up, manage and refine your hotel, organized in one place.
          </p>
        </div>
        <div className="config-heading-actions">
          <button type="button" onClick={() => setGuide(true)}>
            <CircleHelp />
            Setup guide
          </button>
          <button
            type="button"
            aria-label="Refresh configuration snapshot"
            disabled={refreshing}
            onClick={refresh}
          >
            <RefreshCw />
          </button>
          <FeatureLink feature={find('print-qr')} context={context} className="config-primary-link">
            Print QR cards <ArrowUpRight />
          </FeatureLink>
        </div>
      </header>
      <section className="config-property" aria-label="Selected property">
        <div className="config-property-icon">
          <Building2 />
        </div>
        <div className="config-property-name">
          <span>CONFIGURING THIS PROPERTY</span>
          <h2>{property.name}</h2>
          <p>
            <Globe2 />
            {property.locale} <i />
            {property.timeZone}
            <i />
            {property.baseCurrency} base currency
          </p>
        </div>
        <span
          className={`config-property-status ${property.status === 'active' ? 'is-active' : ''}`}
        >
          <i />
          {human(property.status)}
        </span>
      </section>
      <section className="config-stats" aria-label="Saved property records">
        <RecordCount
          icon={Building2}
          label="Outlets"
          value={property.outlets.length}
          detail="Service locations"
        />
        <RecordCount
          icon={MapPin}
          label="Rooms & tables"
          value={tables === undefined ? undefined : property._count.rooms + tables}
          detail={`${number(property._count.rooms)} rooms · ${number(tables)} tables`}
        />
        <RecordCount
          icon={BookOpen}
          label="Catalog items"
          value={property._count.menuItems}
          detail="Shared product records"
        />
        <RecordCount
          icon={QrCode}
          label="Menu entries"
          value={entries}
          detail="Products assigned to outlets"
        />
      </section>
      <section className="config-quick" aria-label="Frequent administration tasks">
        <div>
          <h2>Quick actions</h2>
          <p>Common tasks, one click away.</p>
        </div>
        <div>
          {[
            ['settings/hotel-information', 'Edit hotel details', Settings2],
            ['outlets', 'Manage outlets', Building2],
            ['access/staff', 'Manage staff', Users],
            ['settings/appearance', 'Change portal themes', Globe2],
          ].map(([id, label, Icon]) => {
            const Glyph = Icon as LucideIcon;
            return (
              <FeatureLink key={String(id)} feature={find(String(id))} context={context}>
                <Glyph />
                <span>{String(label)}</span>
                <ArrowRight />
              </FeatureLink>
            );
          })}
        </div>
      </section>
      <section className="config-discovery" aria-label="Find a configuration feature">
        <div className="config-search-row">
          <label className="config-search">
            <Search />
            <input
              type="search"
              aria-label="Search configuration features"
              placeholder="Find a setting, payment option or staff tool…"
              maxLength={100}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {query && (
              <button
                type="button"
                aria-label="Clear configuration search"
                onClick={() => setQuery('')}
              >
                <X />
              </button>
            )}
          </label>
          <span role="status">
            {resultCount} {resultCount === 1 ? 'feature' : 'features'} · {groups.length}{' '}
            {groups.length === 1 ? 'area' : 'areas'}
          </span>
        </div>
        <div className="config-area-tabs" role="group" aria-label="Configuration areas">
          <button type="button" aria-pressed={area === 'all'} onClick={() => setArea('all')}>
            All areas
          </button>
          {configurationGroups.map((group) => (
            <button
              type="button"
              key={group.id}
              aria-pressed={area === group.id}
              onClick={() => setArea(group.id)}
            >
              {
                (
                  {
                    hotel: 'Hotel & guest',
                    service: 'Service & catalog',
                    appearance: 'Appearance',
                    payments: 'Payments',
                    people: 'People & access',
                    policies: 'Policies & audit',
                  } as Record<string, string>
                )[group.id]
              }
            </button>
          ))}
        </div>
      </section>
      <div className="config-feature-groups" aria-label="Configuration features">
        {groups.map((group) => (
          <section
            key={group.id}
            className="config-group"
            aria-labelledby={`configuration-group-${group.id}`}
          >
            <header>
              <span className="config-group-icon">
                <group.icon />
              </span>
              <div>
                <h2 id={`configuration-group-${group.id}`}>{group.title}</h2>
                <p>{group.description}</p>
              </div>
              <span>{group.items.length}</span>
            </header>
            <div className="config-group-links">
              {group.items.map((feature) => (
                <FeatureLink key={feature.id} feature={feature} context={context}>
                  <span className="config-feature-icon">
                    <feature.icon />
                  </span>
                  <span className="config-feature-copy">
                    <span>
                      <strong>{feature.label}</strong>
                      {feature.scope !== 'Property' && (
                        <small className="config-scope-tag">{feature.scope}</small>
                      )}
                    </span>
                    <span>{feature.description}</span>
                  </span>
                  {feature.staffPath ? <ArrowUpRight /> : <ArrowRight />}
                </FeatureLink>
              ))}
            </div>
          </section>
        ))}
      </div>
      {!groups.length && (
        <section className="config-no-results">
          <Search />
          <h2>No matching configuration features</h2>
          <p>
            Try a feature name such as “currency”, “SSO”, “QR” or “staff”, or choose another area.
          </p>
          <button type="button" onClick={reset}>
            Clear search and show all areas
          </button>
        </section>
      )}
      <div className="config-support-grid">
        <section className="sys-card">
          <header>
            <div>
              <div className="sys-card-title">
                <h2>Setup essentials</h2>
              </div>
              <p>
                Saved records for {property.name}. These counts do not verify service readiness.
              </p>
            </div>
          </header>
          <ul className="config-essentials">
            {essentials.map((item) => (
              <li key={item.title}>
                <span className={`config-essential-mark ${item.recorded ? 'is-recorded' : ''}`}>
                  {item.recorded ? <CheckCheck /> : <Settings2 />}
                </span>
                <div>
                  <strong>{item.title}</strong>
                  <span>{item.detail}</span>
                  <small>{item.value}</small>
                </div>
                <FeatureLink
                  feature={item.feature}
                  context={context}
                  ariaLabel={`Open ${item.title.toLowerCase()} setup`}
                >
                  <ArrowRight />
                </FeatureLink>
              </li>
            ))}
          </ul>
        </section>
        <section className="sys-card">
          <header>
            <div>
              <div className="sys-card-title">
                <h2>Connections & services</h2>
              </div>
              <p>Saved provider selections and enabled options for this property.</p>
            </div>
          </header>
          <ul className="config-connections">
            {connections.map((item) => (
              <li key={item.title}>
                <item.icon />
                <div>
                  <strong>{item.title}</strong>
                  <span>{item.value}</span>
                </div>
                <FeatureLink
                  feature={item.feature}
                  context={context}
                  ariaLabel={`Configure ${item.title.toLowerCase()}`}
                >
                  <ArrowRight />
                </FeatureLink>
              </li>
            ))}
          </ul>
          <p className="sys-fine-print config-connection-note">
            Provider selections are shown here. Check credentials and test connections in the
            relevant settings; optional services can stay disabled.
          </p>
        </section>
      </div>
      <footer className="config-footer">
        <span role="status">
          {stale
            ? 'The last snapshot could not refresh; saved values may be out of date.'
            : refreshing
              ? 'Refreshing saved configuration…'
              : generatedAt
                ? `Snapshot ${new Date(generatedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
                : 'Snapshot time unavailable'}
        </span>
        <p>
          Property settings use the selection in the header. Hotel-wide themes apply across the
          hotel. Links marked Staff Portal open its management workspace, which has its own property
          selector.
        </p>
      </footer>
      {guide && (
        <AdminDialog title="Hotel configuration guide" drawer close={() => setGuide(false)}>
          <div className="config-guide">
            <p>
              Use this hub to find the right workspace. Changes are saved on the dedicated feature
              pages.
            </p>
            <ol>
              {[
                [
                  'Start with your hotel details',
                  'Check the hotel name, language, time zone, currency and guest identity.',
                  'settings/general',
                ],
                [
                  'Create your service footprint',
                  'Add outlets, then register rooms and tables for guest destinations.',
                  'outlets',
                ],
                [
                  'Build guest-ready menus',
                  'Maintain the dish library and assign products, prices and availability to outlets.',
                  'menus',
                ],
                [
                  'Review payment and service connections',
                  'Choose payment providers, room-charge options, invoice mode and printing as needed.',
                  'payments/providers',
                ],
                [
                  'Give your team the right access',
                  'Invite staff, assign roles and configure badges or corporate SSO.',
                  'access/staff',
                ],
                [
                  'Finish the guest and staff experience',
                  'Choose portal themes, guest presentation and QR card designs before printing.',
                  'settings/appearance',
                ],
              ].map(([title, detail, id], index) => (
                <li key={id}>
                  <span>{index + 1}</span>
                  <div>
                    <h3>{title}</h3>
                    <p>{detail}</p>
                    <FeatureLink
                      feature={find(id!)}
                      context={context}
                      onFollow={() => setGuide(false)}
                    >
                      Open workspace <ArrowRight />
                    </FeatureLink>
                  </div>
                </li>
              ))}
            </ol>
            <section>
              <h3>Keep the right scope</h3>
              <p>
                The header selects a property for its settings. Portal themes are hotel-wide,
                account security belongs to your own sign-in, and Finance Overview has system-wide
                reporting controls. Staff Portal links use that portal’s own property selector.
              </p>
            </section>
            <section>
              <h3>Understand the snapshot</h3>
              <p>
                Record counts show what has been created. Provider names and enabled options are
                saved settings, not evidence of a successful connection test.
              </p>
            </section>
          </div>
        </AdminDialog>
      )}
    </div>
  );
}
interface LinkContext {
  propertyId: string;
  origin: string | null;
  navigate: (section: OwnerSection) => void;
}
function FeatureLink({
  feature,
  context,
  children,
  className,
  ariaLabel,
  onFollow,
}: {
  feature: ConfigurationFeature;
  context: LinkContext;
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
  onFollow?: () => void;
}) {
  const href = feature.section
    ? `${feature.section === 'overview' ? '/' : `/${feature.section}`}?propertyId=${encodeURIComponent(context.propertyId)}`
    : context.origin && feature.staffPath
      ? `${context.origin}${feature.staffPath}`
      : undefined;
  const follow = (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      !feature.section ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    context.navigate(feature.section);
    onFollow?.();
  };
  return href ? (
    <a href={href} className={className} aria-label={ariaLabel} onClick={follow}>
      {children}
    </a>
  ) : (
    <span className={className} aria-disabled="true" title="Staff Portal address is unavailable">
      {children}
    </span>
  );
}
function RecordCount({
  icon: Icon,
  label,
  value,
  detail,
}: {
  icon: LucideIcon;
  label: string;
  value: number | undefined;
  detail: string;
}) {
  return (
    <article>
      <span className="config-stat-icon">
        <Icon />
      </span>
      <div>
        <span>{label}</span>
        <strong>{number(value)}</strong>
        <small>{detail}</small>
      </div>
    </article>
  );
}
