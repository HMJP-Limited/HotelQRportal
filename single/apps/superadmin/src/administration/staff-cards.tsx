import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { BadgeCheck, Palette, Printer } from 'lucide-react';
import {
  AccessPage,
  AccessMetric,
  AccessState,
  useAccessMutation,
  type AccessNavigation,
} from './access-ui.js';
import { useEffect, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { STAFF_ID_DESIGNS, type StaffIdIssue } from '@hotelqr/contracts';
import { ownerApi, ownerBlob } from '../api.js';
import { AdminDialog } from './dialog.js';
interface Card {
  id: string;
  userId: string;
  label: string;
  design: string;
  orientation: string;
  expiresAt: string | null;
  revokedAt: string | null;
  revokedReason: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  user?: { id: string; name: string; employeeNumber: string | null; status: string };
}
interface AccessConfig {
  badgeEnabled: boolean;
}
const base = '/api/v1/superadmin/staff-access';
const statusOf = (c: Card) =>
  c.revokedAt
    ? 'Revoked'
    : c.expiresAt && new Date(c.expiresAt) <= new Date()
      ? 'Expired'
      : 'Active';
const date = (s: string | null) => (s ? new Date(s).toLocaleDateString() : '—');
async function download(ids: string[], format: string, side: string) {
  const blob = await ownerBlob(`${base}/cards/export`, {
    method: 'POST',
    body: JSON.stringify({ badgeIds: ids, format, side }),
  });
  const url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.download = `hotelqr-staff-cards.${blob.type === 'application/zip' ? 'zip' : blob.type === 'application/pdf' ? 'pdf' : blob.type === 'image/svg+xml' ? 'svg' : blob.type === 'image/jpeg' ? 'jpg' : 'png'}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function CardPreview({
  design,
  orientation,
  side,
}: {
  design: string;
  orientation: string;
  side: 'front' | 'back';
}) {
  const result = useQuery({
    queryKey: ['staff-card-preview', design, orientation, side],
    queryFn: () =>
      ownerBlob(`${base}/cards/preview?${new URLSearchParams({ design, orientation, side })}`),
    staleTime: 300_000,
  });
  const [preview, setPreview] = useState<{ blob: Blob; url: string } | null>(null);
  useEffect(() => {
    if (!result.data) return;
    const value = URL.createObjectURL(result.data);
    setPreview({ blob: result.data, url: value });
    return () => URL.revokeObjectURL(value);
  }, [result.data]);
  return (
    <figure>
      {preview?.blob === result.data && !result.isError && preview ? (
        <img
          src={preview.url}
          alt={`Sample ${side} of the ${STAFF_ID_DESIGNS.find((d) => d.id === design)?.name} staff ID card`}
        />
      ) : (
        <p role={result.isError ? 'alert' : 'status'}>
          {result.isError ? 'Preview could not load' : 'Loading card preview…'}
        </p>
      )}
      {result.isError && (
        <button type="button" className="policy-secondary" onClick={() => void result.refetch()}>
          Retry preview
        </button>
      )}
      <figcaption>
        {side === 'front' ? 'Front · staff identity' : 'Back · QR and barcode'} · Sample only
      </figcaption>
    </figure>
  );
}
export function StaffCardManager({
  email,
  userId,
  propertyId,
  name,
  status,
}: {
  userId: string;
  propertyId: string;
  name: string;
  email: string;
  status: string;
}) {
  const client = useQueryClient();
  const [dialog, setDialog] = useState<'issue' | 'pin' | 'revoke' | null>(null),
    [target, setTarget] = useState<Card | null>(null),
    [design, setDesign] = useState<StaffIdIssue['design']>('signature_evergreen'),
    [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait'),
    [notice, setNotice] = useState('');
  const cards = useQuery({
    queryKey: ['staff-id-cards', userId],
    queryFn: () => ownerApi<Card[]>(`${base}/staff/${userId}/cards`),
  });
  const setup = useQuery({
    queryKey: ['staff-badge-pin', userId],
    queryFn: () =>
      ownerApi<{ status: 'ready' | 'pending' | 'unset' }>(`${base}/staff/${userId}/badge-pin`),
    enabled: status === 'active',
    refetchInterval: (query) => (query.state.data?.status === 'pending' ? 15000 : false),
  });
  const ready = setup.data?.status === 'ready';
  const policy = useQuery({
    queryKey: ['staff-access-config', propertyId],
    queryFn: () => ownerApi<AccessConfig>(`${base}/properties/${propertyId}`),
    enabled: !!propertyId,
  });
  const mutation = useAccessMutation(
    async (input: { kind: string; body?: unknown; id?: string }) => {
      if (input.kind === 'export') {
        await download([input.id!], 'pdf', 'both');
        return;
      }
      if (input.kind === 'email') {
        const result = await ownerApi<{ delivery: string }>(`${base}/cards/${input.id}/email`, {
          method: 'POST',
          body: '{}',
        });
        if (result.delivery !== 'email_accepted')
          throw new Error('Badge email was not confirmed. Check Notifications → Delivery History.');
        return result;
      }
      if (input.kind === 'pin') {
        const result = await ownerApi<{ delivery: string }>(`${base}/staff/${userId}/badge-pin`, {
          method: 'POST',
          body: '{}',
        });
        if (result.delivery !== 'email_accepted')
          throw new Error(
            'Email delivery was not confirmed. Check Delivery History and send a fresh link. The previous badge PIN status is unchanged.',
          );
        return;
      }
      return ownerApi<{ delivery?: string }>(
        input.kind === 'issue' ? `${base}/staff/${userId}/cards` : `${base}/cards/${input.id}`,
        {
          method: input.kind === 'revoke' ? 'DELETE' : 'POST',
          body: JSON.stringify(input.body),
        },
      );
    },
    async (result, input) => {
      if (input.kind !== 'export') setDialog(null);
      setNotice(
        input.kind === 'issue'
          ? result?.delivery === 'email_accepted'
            ? 'Card issued and badge email accepted by the provider.'
            : 'Card issued. Email delivery was not confirmed. Check Delivery History and use Email badge to resend.'
          : input.kind === 'email'
            ? 'Badge email accepted by the provider.'
            : input.kind === 'pin'
              ? 'Email accepted. The staff member has one hour to set a new badge PIN.'
              : input.kind === 'revoke'
                ? 'Card revoked. Existing staff sessions have been signed out.'
                : 'Card downloaded. Print at 100% actual size.',
      );
      await client.invalidateQueries({ queryKey: ['staff-badge-pin'] });
      await client.invalidateQueries({ queryKey: ['staff-id-cards'] });
      await client.invalidateQueries({ queryKey: ['property-staff-cards'] });
    },
  );
  useEffect(() => {
    setDialog(null);
    setNotice('');
    mutation.reset();
  }, [userId]);
  function open(kind: typeof dialog, card: Card | null = null) {
    mutation.reset();
    setTarget(card);
    if (card) {
      setDesign(card.design as StaffIdIssue['design']);
      setOrientation(card.orientation as 'portrait' | 'landscape');
    }
    setDialog(kind);
  }
  return (
    <section className="staff-card-manager">
      <div className="panel-heading">
        <div>
          <h2>Staff ID cards & PIN</h2>
          <p>Scan either the QR code or barcode, then enter your private six-digit badge PIN.</p>
        </div>
        <button
          type="button"
          disabled={
            !ready || status !== 'active' || !policy.data?.badgeEnabled || mutation.isPending
          }
          onClick={() => open('issue')}
        >
          Issue ID card
        </button>
      </div>
      <AccessState error={policy.error} retry={() => void policy.refetch()} />
      {policy.data && !policy.data.badgeEnabled && (
        <p>Badge sign-in is disabled. Enable it in Access & Audit → Badge & PIN.</p>
      )}
      {status === 'active' && policy.data?.badgeEnabled && (
        <>
          <AccessState error={setup.error} retry={() => void setup.refetch()} />
          <div className="panel-heading">
            <div>
              <strong>
                {ready
                  ? 'Badge PIN set'
                  : setup.data?.status === 'pending'
                    ? 'Waiting for PIN setup'
                    : setup.data
                      ? 'Badge PIN not set'
                      : 'Checking badge PIN…'}
              </strong>
              <p>
                {ready
                  ? 'You can issue an ID card.'
                  : 'The staff member must choose a PIN before you issue a card.'}
              </p>
            </div>
            <button
              type="button"
              className="policy-secondary"
              disabled={mutation.isPending || !setup.data}
              onClick={() => open('pin')}
            >
              {ready
                ? 'Email badge PIN reset'
                : setup.data?.status === 'pending'
                  ? 'Resend badge PIN email'
                  : 'Email badge PIN setup'}
            </button>
          </div>
        </>
      )}
      {notice && (
        <p role="status" className="form-success">
          {notice}
        </p>
      )}
      {!dialog && mutation.error && (
        <p role="alert" className="form-error">
          {mutation.error.message}
        </p>
      )}
      {cards.isError ? (
        <AccessState error={cards.error} retry={() => void cards.refetch()} />
      ) : cards.isLoading ? (
        <LoadingSkeleton label="Loading cards…" />
      ) : (
        <ul className="staff-card-list">
          {cards.data?.map((card) => (
            <li key={card.id}>
              <div>
                <strong>{card.label}</strong>
                <span>
                  {statusOf(card)} · {card.id.slice(0, 8).toUpperCase()} · Expires{' '}
                  {date(card.expiresAt)} · Last used {date(card.lastUsedAt)}
                </span>
                {card.revokedReason && <span>{card.revokedReason}</span>}
              </div>
              {statusOf(card) === 'Active' && (
                <div className="admin-actions">
                  <button
                    disabled={mutation.isPending || status !== 'active'}
                    onClick={() => mutation.run({ kind: 'export', id: card.id })}
                  >
                    Download ID
                  </button>
                  <button
                    type="button"
                    disabled={
                      mutation.isPending || status !== 'active' || !policy.data?.badgeEnabled
                    }
                    onClick={() => mutation.run({ kind: 'email', id: card.id })}
                  >
                    Email badge
                  </button>
                  <button
                    disabled={!ready || mutation.isPending || status !== 'active'}
                    onClick={() => open('issue', card)}
                  >
                    Replace
                  </button>
                  <button disabled={mutation.isPending} onClick={() => open('revoke', card)}>
                    Revoke
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {!cards.isLoading && !cards.isError && !cards.data?.length && (
        <p>No staff ID cards have been issued.</p>
      )}
      {dialog && (
        <AdminDialog
          title={
            dialog === 'issue'
              ? `${target ? 'Replace' : 'Issue'} ID card · ${name}`
              : dialog === 'pin'
                ? 'Email badge PIN setup'
                : 'Revoke staff card'
          }
          busy={mutation.isPending}
          drawer={dialog === 'issue'}
          close={() => setDialog(null)}
        >
          {mutation.error && (
            <p role="alert" className="form-error">
              {mutation.error.message}
            </p>
          )}
          <form
            className="admin-form-grid"
            style={dialog === 'pin' ? { padding: 24, overflowWrap: 'anywhere' } : undefined}
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              mutation.run({
                kind: dialog,
                id: target?.id,
                body:
                  dialog === 'issue'
                    ? {
                        label: f.get('label'),
                        expiresAt: new Date(`${f.get('expiresAt')}T23:59:59Z`).toISOString(),
                        design,
                        orientation,
                        ...(target ? { replaceBadgeId: target.id } : {}),
                      }
                    : dialog === 'pin'
                      ? {}
                      : { reason: f.get('reason') },
              });
            }}
          >
            {dialog === 'issue' ? (
              <>
                <p className="span-2">
                  {target
                    ? 'Replacing revokes both codes on the old card and signs out existing sessions.'
                    : 'A staff card grants access only with its private six-digit PIN.'}
                </p>
                <label>
                  Card label
                  <input
                    name="label"
                    maxLength={80}
                    defaultValue={target?.label ?? 'Staff ID card'}
                    required
                  />
                </label>
                <label>
                  Expiry date
                  <input
                    type="date"
                    name="expiresAt"
                    min={new Date(Date.now() + 86400000).toISOString().slice(0, 10)}
                    defaultValue={new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10)}
                    required
                  />
                </label>
                <label>
                  Card orientation
                  <select
                    value={orientation}
                    onChange={(e) => setOrientation(e.target.value as typeof orientation)}
                  >
                    <option value="portrait">Portrait · 54 × 85.6 mm</option>
                    <option value="landscape">Landscape · 85.6 × 54 mm</option>
                  </select>
                </label>
                <label>
                  Design
                  <select
                    value={design}
                    onChange={(e) => setDesign(e.target.value as typeof design)}
                  >
                    {STAFF_ID_DESIGNS.map((d, i) => (
                      <option key={d.id} value={d.id}>
                        {i + 1}. {d.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className={`id-preview-pair span-2 ${orientation}`}>
                  <CardPreview design={design} orientation={orientation} side="front" />
                  <CardPreview design={design} orientation={orientation} side="back" />
                </div>
              </>
            ) : dialog === 'pin' ? (
              <div className="span-2">
                <strong>{name}</strong>
                <p>{email}</p>
                <p>
                  The link works once and expires in one hour. After the mail service accepts the
                  email, badge sign-in pauses on all this person’s cards until they set a new PIN.
                </p>
                <p>Their password and POS profile PIN stay the same.</p>
              </div>
            ) : (
              <label className="span-2">
                Reason
                <textarea
                  name="reason"
                  minLength={8}
                  maxLength={500}
                  placeholder="Record why this action is necessary"
                  required
                />
              </label>
            )}
            <button className="span-2" disabled={mutation.isPending}>
              {mutation.isPending
                ? 'Saving…'
                : dialog === 'issue'
                  ? target
                    ? 'Replace card'
                    : 'Issue card'
                  : dialog === 'pin'
                    ? 'Send badge PIN email'
                    : 'Revoke and sign out sessions'}
            </button>
          </form>
        </AdminDialog>
      )}
    </section>
  );
}
export function StaffCardsPage({
  propertyId,
  navigate,
}: {
  propertyId: string;
  navigate?: AccessNavigation;
}) {
  const client = useQueryClient(),
    [selected, setSelected] = useState<string[]>([]),
    [search, setSearch] = useState(''),
    [format, setFormat] = useState('pdf'),
    [side, setSide] = useState('both'),
    [design, setDesign] = useState('signature_evergreen'),
    [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const policy = useQuery({
    queryKey: ['staff-access-config', propertyId],
    queryFn: () => ownerApi<AccessConfig>(`${base}/properties/${propertyId}`),
  });
  const cards = useInfiniteQuery({
    queryKey: ['property-staff-cards', propertyId, search],
    queryFn: ({ pageParam }) =>
      ownerApi<{ items: Card[]; nextCursor: string | null }>(
        `${base}/properties/${propertyId}/cards?${new URLSearchParams({ limit: '50', ...(search ? { search } : {}), ...(pageParam ? { cursor: pageParam } : {}) })}`,
      ),
    initialPageParam: '',
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const [policyTarget, setPolicyTarget] = useState<boolean | null>(null);
  const toggle = useAccessMutation(
    (enabled: boolean) =>
      ownerApi(`${base}/properties/${propertyId}/badges`, {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
      }),
    async () => {
      setPolicyTarget(null);
      await client.invalidateQueries({ queryKey: ['staff-access-config', propertyId] });
    },
  );
  const exporter = useAccessMutation(() => download(selected, format, side));
  useEffect(() => {
    setSelected([]);
  }, [propertyId]);
  const items = cards.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <AccessPage
      title="Badge & PIN · Staff ID cards"
      description="Manage badge sign-in, preview print-ready designs and export issued staff ID cards."
      section="access/cards"
      navigate={navigate}
    >
      <div className="access-metrics access-metrics--three">
        <AccessMetric
          icon={BadgeCheck}
          label="SAVED BADGE POLICY"
          value={
            policy.data
              ? policy.data.badgeEnabled
                ? 'Enabled'
                : 'Disabled'
              : policy.isError
                ? 'Unavailable'
                : '…'
          }
          detail="Badge and PIN sign-in for this property"
        />
        <AccessMetric
          icon={Palette}
          label="DESIGN LIBRARY"
          value="15 designs"
          detail="Portrait and landscape · front and back"
        />
        <AccessMetric
          icon={Printer}
          label="LOADED CARDS"
          value={cards.data ? items.length : cards.isError ? 'Unavailable' : '…'}
          detail="Records loaded for the current search"
        />
      </div>
      <section className="staff-panel">
        <h2>Badge sign-in policy</h2>
        {policy.isLoading ? (
          <LoadingSkeleton label="Loading policy…" />
        ) : policy.error ? (
          <AccessState error={policy.error} retry={() => void policy.refetch()} />
        ) : (
          <>
            <p>
              Badge and PIN sign-in is{' '}
              <strong>{policy.data?.badgeEnabled ? 'enabled' : 'disabled'}</strong>. Privileged
              staff must also complete MFA.
            </p>
            <button
              disabled={toggle.isPending}
              onClick={() => setPolicyTarget(!policy.data?.badgeEnabled)}
            >
              {policy.data?.badgeEnabled ? 'Disable badge sign-in' : 'Enable badge sign-in'}
            </button>
          </>
        )}
        {toggle.error && <p role="alert">{toggle.error.message}</p>}
      </section>
      <section className="staff-panel access-card-designs">
        <h2>ID card design library</h2>
        <p>
          15 designs · front and back · exact CR80 dimensions · A4 crop-mark sheets · PDF, PNG,
          JPEG, SVG and ZIP.
        </p>
        <div className="admin-form-grid">
          <label>
            Design
            <select value={design} onChange={(e) => setDesign(e.target.value)}>
              {STAFF_ID_DESIGNS.map((d, i) => (
                <option key={d.id} value={d.id}>
                  {i + 1}. {d.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Orientation
            <select
              value={orientation}
              onChange={(e) => setOrientation(e.target.value as typeof orientation)}
            >
              <option value="portrait">Portrait</option>
              <option value="landscape">Landscape</option>
            </select>
          </label>
        </div>
        <details className="staff-id-design-browser">
          <summary>Browse all 15 ID card designs</summary>
          <div className="staff-id-design-grid" role="group" aria-label="Staff ID design options">
            {STAFF_ID_DESIGNS.map((d, i) => (
              <label key={d.id} className={design === d.id ? 'is-selected' : ''}>
                <input
                  type="radio"
                  name="staff-id-design"
                  checked={design === d.id}
                  onChange={() => setDesign(d.id)}
                />
                <span
                  className="staff-id-swatch"
                  style={{ background: d.colour }}
                  aria-hidden="true"
                >
                  <span>HQ</span>
                  <i />
                  <b />
                </span>
                <strong>
                  {i + 1}. {d.name}
                </strong>
                <small>{d.description}</small>
              </label>
            ))}
          </div>
        </details>
        <div className={`id-preview-pair ${orientation}`}>
          <CardPreview design={design} orientation={orientation} side="front" />
          <CardPreview design={design} orientation={orientation} side="back" />
        </div>
      </section>
      <section className="staff-panel access-issued-cards">
        <h2>Issued cards</h2>
        <label>
          Search by staff name, employee number or card label
          <input
            type="search"
            maxLength={160}
            value={search}
            disabled={exporter.isPending}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <div className="admin-actions">
          <label>
            Export format
            <select
              disabled={exporter.isPending}
              aria-label="Export format"
              value={format}
              onChange={(e) => setFormat(e.target.value)}
            >
              <option value="pdf">CR80 PDF · actual size</option>
              <option value="a4">A4 PDF · crop marks</option>
              <option value="png">PNG · 300 dpi</option>
              <option value="jpeg">JPEG · 300 dpi, maximum quality</option>
              <option value="svg">SVG · vector</option>
              <option value="zip">ZIP · SVG, PNG and JPEG</option>
            </select>
          </label>
          <label>
            Sides
            <select
              disabled={exporter.isPending}
              aria-label="Sides"
              value={side}
              onChange={(e) => setSide(e.target.value)}
            >
              <option value="both">Front and back</option>
              <option value="front">Front only</option>
              <option value="back">Back only</option>
            </select>
          </label>
          <button
            disabled={!selected.length || exporter.isPending}
            onClick={() => exporter.run(undefined)}
          >
            {exporter.isPending ? 'Preparing…' : `Export selected (${selected.length}/30)`}
          </button>
        </div>
        <div className="access-selection-summary">
          <p>
            {selected.length} selected, including any selected in earlier searches. Export at most
            30 cards.
          </p>
          <button
            type="button"
            className="policy-secondary"
            disabled={exporter.isPending || !selected.length}
            onClick={() => setSelected([])}
          >
            Clear selection
          </button>
        </div>
        {exporter.error && <p role="alert">{exporter.error.message}</p>}
        {exporter.isSuccess && (
          <p role="status">
            Download ready. Print at 100% actual size. Use long-edge duplex for A4 front/back
            sheets. Keep badge exports private.
          </p>
        )}
        {cards.isError ? (
          <AccessState error={cards.error} retry={() => void cards.refetch()} />
        ) : cards.isLoading ? (
          <LoadingSkeleton label="Loading issued cards…" />
        ) : (
          <div className="admin-table-scroll" tabIndex={0} aria-label="Issued staff ID cards">
            <table>
              <thead>
                <tr>
                  <th>Select</th>
                  <th>Staff member</th>
                  <th>Card</th>
                  <th>Status</th>
                  <th>Expiry</th>
                  <th>Design</th>
                </tr>
              </thead>
              <tbody>
                {items.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select ${c.label} for ${c.user?.name}`}
                        checked={selected.includes(c.id)}
                        disabled={
                          exporter.isPending ||
                          statusOf(c) !== 'Active' ||
                          c.user?.status !== 'active' ||
                          (!selected.includes(c.id) && selected.length >= 30)
                        }
                        onChange={(e) =>
                          setSelected((v) =>
                            e.target.checked ? [...v, c.id] : v.filter((id) => id !== c.id),
                          )
                        }
                      />
                    </td>
                    <td>
                      {c.user?.name}
                      <small>{c.user?.employeeNumber}</small>
                    </td>
                    <td>
                      {c.label}
                      <small>{c.id.slice(0, 8).toUpperCase()}</small>
                    </td>
                    <td>{statusOf(c)}</td>
                    <td>{date(c.expiresAt)}</td>
                    <td>{STAFF_ID_DESIGNS.find((d) => d.id === c.design)?.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!items.length && <p>No matching cards. Issue a card from Staff Management.</p>}
            {cards.hasNextPage && (
              <button
                disabled={cards.isFetchingNextPage}
                onClick={() => void cards.fetchNextPage()}
              >
                {cards.isFetchingNextPage ? 'Loading…' : 'Load more cards'}
              </button>
            )}
          </div>
        )}
      </section>
      {policyTarget !== null && (
        <AdminDialog
          title={policyTarget ? 'Enable badge sign-in' : 'Disable badge sign-in'}
          busy={toggle.isPending}
          close={() => setPolicyTarget(null)}
        >
          <div className="access-dialog-body">
            <p>
              {policyTarget
                ? 'Allow staff to sign in with their issued badge and private PIN. Privileged staff still need MFA.'
                : 'Disable badge access and sign out staff sessions for this property.'}
            </p>
            {toggle.error && (
              <p className="form-error" role="alert">
                {toggle.error.message}
              </p>
            )}
            <div className="access-dialog-actions">
              <button
                type="button"
                className="policy-secondary"
                disabled={toggle.isPending}
                onClick={() => setPolicyTarget(null)}
              >
                Keep current policy
              </button>
              <button
                type="button"
                disabled={toggle.isPending}
                onClick={() => void toggle.run(policyTarget)}
              >
                Confirm badge policy
              </button>
            </div>
          </div>
        </AdminDialog>
      )}
    </AccessPage>
  );
}
