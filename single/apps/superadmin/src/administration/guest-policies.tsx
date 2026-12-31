import { useState, useEffect } from 'react';
import { guestPages, extras, guestLabels, type GuestPage } from '@hotelqr/contracts';
import { ownerApi } from '../api.js';
import './booking-inventory.css';
const labels: Record<string, string> = {
  partnerCode: 'Partner identifier',
  partnerHotel: 'External property identifier',
  channelMap: 'Room and rate mappings',
  reviewOwner: 'Exception reviewer',
  refreshMinutes: 'Inventory refresh and maximum age in minutes (1–60)',
  feedDays: 'Published nights starting today (1–31)',
  maxAttempts: 'Maximum delivery attempts per snapshot (1–8)',
  publicPlans: 'Approved public rate codes, separated by commas',
  publicRooms: 'Verified room numbers, separated by commas',
  webMinutes: 'Payment hold in minutes (5–60)',
  poolLimit: 'Maximum simultaneous unpaid website holds (1–100)',
  webDeposit: 'Deposit percentage (0 for payment at the hotel)',
  cancellationText: 'Approved cancellation and refund terms',
  privacyText: 'Approved privacy notice and contact',
  emailNotices: 'Send transactional booking emails through the tested hotel channel',
  allowTransfer: 'Permit independently approved pending bank transfers',
  transferLimit: 'Maximum per transfer in naira',
  resolveHours: 'Resolution deadline in hours (1–72)',
  approvedOnly: 'Only include approved room inventory within sale dates',
  excludeBlocked: 'Exclude blocked room nights from available inventory',
  countFree: 'Count complimentary stays as sold',
  countDayUse: 'Count same-day stays and their room revenue',
  includeTax: 'Include room tax in revenue',
  includeFees: 'Include room fees in revenue',
  cancelByArrival: 'Group cancellations by planned arrival instead of cancellation date',
  holdMinutes: 'Expiring hold warning in minutes',
  inspectionMinutes: 'Overdue inspection threshold in minutes',
  hotelView: 'Show masked totals in Hotel View under Rooms',
  downloads: 'Allow audited summary downloads for authorised staff',
  template: 'Approved register template reference',
  allowNotice: 'Allow a written notice period with a reference',
  includeVisitors: 'Include registered visitors in drafts',
  reconciliation: 'Reconciliation or pause evidence reference',
  cutoff: 'Lagos cutoff time (24-hour HH:mm)',
  autoStart: 'Open the audit for preparation at cutoff',
  separateGrants: 'Require separate preparation and approval grants for finance staff',
  drawers: 'Station and reception till pairs',
  floatLimit: 'Maximum opening float in naira',
  rosterRequired: 'Require an active hotel shift to open and collect',
  dropLimit: 'Maximum safe drop or payout in naira',
  varianceLimit: 'Flag differences above this amount in naira as urgent',
  dueMinutes: 'Minutes allowed for incoming acknowledgement and follow-up',
  mappings: 'Approved stock mappings',
  urgentAll:
    'Mark every repair handover urgent (safety, occupancy and booking conflicts are always urgent)',
  requirePartsReference: 'Require a stock or parts reference on completion',
  requireVerificationReference: 'Require an evidence reference for independent verification',
  checklist:
    'Required checklist items (up to 16 unique items, 60 characters each). Leave blank to use the existing workflow',
  separateRelease: 'Require a second inspector to approve release after a passed inspection',
  requireStart: 'Require a recorded cleaning start before completion',
  priority: 'Prioritise confirmed arrivals in check-in time order',
  showPreparation:
    'Allow reception to share room preparation options with assigned cleaners and inspectors',
  taskGrants:
    'Require individual or group task rights in addition to housekeeping duties for non-admin staff',
  minutes: 'Turnaround target in minutes (0 uses reception timing, maximum 10080)',
  prepaidOnly:
    'Require verified receipts or approved credit before review, even when reception payment controls are off',
  restricted:
    'Require checkout and review task grants in addition to existing duties for non-admins',
  invoice: 'Allow guest invoices for fully settled personal stays after fiscal review',
  prefix: 'Company invoice and credit note prefix (2–8 uppercase letters)',
  evidence: 'Approved fiscal policy reference',
  track: 'Require fiscal acknowledgement tracking',
  cash: 'Cash with independent supervisor approval and collection',
  pos: 'External POS including Moniepoint with accounts verification',
  transfer: 'Bank transfers with accounts verification',
  paystack: 'Paystack standalone online card receipts with live server verification',
  merchant: 'Approved beneficiary or merchant identifier (never enter credentials)',
  limit: 'Maximum per receipt in whole naira',
  remindMinutes: 'Escalate pending claims on the reception board after (minutes)',
  importMatch: 'Allow independent matching of carried balances',
  nightRun: 'Post completed nights during night reconciliation',
  byAmount: 'Allow split by amount',
  byLine: 'Allow split by charge line',
  dates: 'Allow departure changes',
  moves: 'Allow room transfers and category changes',
  occupants: 'Allow party size changes',
  requests: 'Allow special request references',
  consent: 'Require guest acceptance evidence for every change',
  threshold: 'Independent approval from absolute price change (₦, zero means every request)',
  approveMoves: 'Require independent approval for every transfer',
  reprints: 'Maximum additional copies per stay (0–20)',
  requiresCard: 'Require a registration card before key instructions',
  depositPercent: 'Minimum verified deposit (% of agreed stay, 1–100)',
  creditLimit: 'Maximum unpaid balance on approved credit (₦, zero disables credit)',
  allowEarly: 'Permit independently approved early arrivals',
  alternatives: 'Offer inspected equivalent rooms with approval and consent',
  validMinutes: 'Approval validity in minutes (1–1440)',
  inspectionHours: 'Maximum hours since release (1–168)',
  active: 'Activate registration checks at check-in',
  effective: 'Effective date',
  jurisdiction: 'Applicable jurisdiction',
  form: 'Approved register form and revision',
  idTypes: 'Approved ID types',
  enabled: 'Enable this feature',
  max: 'Maximum concurrent visitors per stay',
  overnight: 'Allow authorised overnight conversion',
  days: 'Retention in days',
  purpose: 'Approved purpose and lawful basis',
  strict: 'Require accepted scans for each occupant before check-in',
  independent: 'Require a different reviewer',
  copies: 'Allow approved disclosures',
  recipients: 'Approved recipients',
};
type Profile = {
  code: string;
  name: string;
  agreement: string;
  ceiling: number;
  extraLimit: number;
  term: number;
  travellers: string[];
  approvers: string[];
  services: string[];
};
type Policy = {
  channel?: {
    keyVersion: number;
    staff: { id: string; name: string }[];
    feeds: {
      seq: string;
      provider: string;
      state: string;
      attempts: number;
      created: string;
      acknowledged: string | null;
    }[];
    events: {
      provider: string;
      event: string;
      external: string;
      revision: number;
      state: string;
      reference: string | null;
    }[];
    issues: {
      id: string;
      provider: string;
      reason: string;
      subject: string;
      owner: string;
      opened: string;
    }[];
  };

  web?: {
    reference: string;
    gateway: string;
    payment: string;
    due: number;
    received: number | null;
    state: string;
    delivery: string | null;
  }[];
  pilot?: { mode: string; changes: number; issues: number; canExport: boolean; canChange: boolean };
  staff?: { name: string; id: string }[];
  revision: number;
  value: Record<string, string | boolean | number | string[] | Profile[]>;
  history: { actorId: string; reason: string; createdAt: string }[];
};
export function GuestPolicies({ property, page }: { property: string; page: GuestPage }) {
  const [data, set] = useState<Policy>(),
    [reason, note] = useState(''),
    [busy, wait] = useState(false),
    [message, say] = useState('');
  const propertySegment = encodeURIComponent(property);
  const path = '/api/v1/admin/reception-register/' + propertySegment + '/' + page;
  useEffect(() => {
    let live = true;
    ownerApi<Policy>(path)
      .then((r) => {
        if (live) set(r);
      })
      .catch((e) => {
        if (live) say(String(e));
      });
    return () => {
      live = false;
    };
  }, [path]);
  const [assignee, assign] = useState('');
  const [oneTime, reveal] = useState('');
  async function review(action: 'rotate' | 'assign' | 'close', id?: string) {
    if (!data?.channel || busy) return;
    if (reason.trim().length < 4) {
      say('Enter an approval or reconciliation reference first.');
      return;
    }
    wait(true);
    reveal('');
    try {
      const result = await ownerApi<{ secret?: string }>(
        '/api/v1/admin/channel-review/' + propertySegment,
        {
          method: 'POST',
          body: JSON.stringify({
            action,
            id,
            reason,
            version: data.channel.keyVersion,
            owner: action === 'assign' ? assignee : undefined,
          }),
        },
      );
      reveal(result.secret || '');
      set(await ownerApi<Policy>(path));
      note('');
      say('Recorded. Review the current policy before any further edits.');
    } catch (e) {
      say(e instanceof Error ? e.message : 'Check your rights and try again.');
    } finally {
      wait(false);
    }
  }
  if (!data) return <p>{message || 'Loading rules…'}</p>;
  const change = (k: string, v: Policy['value'][string]) =>
    set({ ...data, value: { ...data.value, [k]: v } });
  const profiles = (data.value.profiles ?? []) as Profile[];
  return (
    <section className="booking-register">
      <h2>{guestPages[page]}</h2>
      {page === 'external-bookings' && data.channel && (
        <>
          <p>
            Save the partner identifiers with sales disabled. Generate a signing key and share it
            through a secure channel. Enable only after partner acceptance, inventory approval and
            reconciliation.
          </p>
          <p>
            Partner endpoint ·{' '}
            <code style={{ overflowWrap: 'anywhere' }}>/api/v1/channels/{propertySegment}</code>
          </p>
          <p>
            One mapping per line. Use external category | external rate | local category | local
            rate | inclusive or exclusive | comma-separated room numbers. Example{' '}
            <code style={{ overflowWrap: 'anywhere' }}>DOUBLE|BAR|DLX|FLEX|exclusive|21,22</code>
          </p>
          <p>
            The partner must stop selling when the snapshot expires. Issue closure never changes
            money or room claims. Review actions reload saved settings.
          </p>
          <label>
            Approval or reconciliation reference
            <input value={reason} onChange={(e) => note(e.target.value)} />
          </label>
          <button
            type="button"
            disabled={busy || Boolean(data.value.enabled)}
            onClick={() => review('rotate')}
          >
            Replace signing key · current version {data.channel.keyVersion}
          </button>
          {oneTime && (
            <section>
              <p>Save this key securely now. It cannot be retrieved later.</p>
              <code style={{ overflowWrap: 'anywhere' }}>{oneTime}</code>
              <button type="button" onClick={() => reveal('')}>
                Hide key
              </button>
            </section>
          )}
          <h3>Open exceptions</h3>
          {!data.channel.issues.length && <p>No open exceptions.</p>}
          <label>
            Reassign to
            <select value={assignee} onChange={(e) => assign(e.target.value)}>
              <option value="">Select reviewer</option>
              {data.channel.staff.map((x, i) => (
                <option key={i} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          {data.channel.issues.map((x) => (
            <article key={x.id}>
              <strong>{x.reason}</strong>
              <p>
                {x.provider} · {x.subject} · {x.opened} ·{' '}
                {data.channel?.staff.find((s) => s.id === x.owner)?.name || 'Reassign reviewer'}
              </p>
              <button
                type="button"
                disabled={busy || !assignee}
                onClick={() => review('assign', x.id)}
              >
                Reassign
              </button>
              <button type="button" disabled={busy} onClick={() => review('close', x.id)}>
                Record reconciliation
              </button>
            </article>
          ))}
          <h3>Recent inventory deliveries</h3>
          {data.channel.feeds.map((f) => (
            <p key={f.seq}>
              {f.provider} · {f.seq} · {f.state} · {f.attempts} attempts · {f.created} ·{' '}
              {f.acknowledged || 'Awaiting confirmation'}
            </p>
          ))}
          <h3>Recent booking events</h3>
          {data.channel.events.map((e) => (
            <p key={e.provider + '/' + e.event}>
              {e.provider} · {e.event} · {e.external} · Revision {e.revision} · {e.state} ·{' '}
              {e.reference || 'Unlinked'}
            </p>
          ))}
        </>
      )}
      {page === 'direct-booking' && (
        <>
          <p>
            Share this{' '}
            <a href={'/api/v1/direct/' + propertySegment} target="_blank" rel="noreferrer">
              booking page
            </a>{' '}
            only after approval. Use a verified Paystack merchant for deposits. Disabling sales
            keeps existing references available.
          </p>
          <h3>Payment and email activity</h3>
          <p>
            Review items first, then recent bookings (up to 100). Reconcile late or mismatched funds
            against the gateway reference before any refund or rebooking. Never restore an expired
            claim automatically.
          </p>
          {data.web?.map((w) => (
            <p key={w.reference}>
              <strong>
                {w.reference} · {w.state} · {w.payment}
              </strong>{' '}
              · ₦{(w.due / 100).toFixed(2)} due ·{' '}
              {w.received == null
                ? 'No verified receipt'
                : '₦' + (w.received / 100).toFixed(2) + ' verified'}{' '}
              · {w.gateway} · {w.delivery || 'No email events'}{' '}
              <button
                type="button"
                onClick={async () => {
                  try {
                    const person = await ownerApi<{ name: string; email: string }>(
                      '/api/v1/admin/direct-contact/' + propertySegment,
                      { method: 'POST', body: JSON.stringify({ reference: w.reference }) },
                    );
                    window.alert(person.name + ' · ' + person.email);
                  } catch {
                    say('Contact unavailable. Check your inspection rights and authentication.');
                  }
                }}
              >
                View contact
              </button>
            </p>
          ))}
        </>
      )}
      {page === 'debtors' && (
        <p>
          Use the account code already used by Accounts. Copy registered lead guest IDs from the
          occupied guest folio. Choose independent finance approvers with company approval rights.
          Release open credit before changing terms.
        </p>
      )}
      {page === 'fiscal' && (
        <p>
          Publish the approved policy before reserving credit. Accepted rate plans determine each
          night’s tax and fixed service fee. Outlet tax stays on the original bill. Record external
          acknowledgements and exceptions through Accounts.
        </p>
      )}
      {page === 'receipts' && (
        <p>
          Enable only after matching carried balances and resolving old deposits. Choose a method
          and a positive limit. Each payment reduces the balance separately. Checkout requires zero
          due. For electronic payments, check the approved merchant against the bank or provider
          statement. Screenshots do not confirm settlement.
        </p>
      )}
      {page === 'advances' && (
        <p>
          Activation requires carried balances to be matched before check-in, refunds or checkout.
          Enable matching and resolve outstanding receipts first. A match never collects cash.
        </p>
      )}
      {(page === 'cleaning' || page === 'inspection') && (
        <p>
          Staff must record a pass or fault for every item. A fault returns the room to its assigned
          cleaner. Use the reason to describe the issue without guest details. Safety problems also
          require a maintenance block.
        </p>
      )}
      {page === 'business-date' && (
        <p>
          On activation, lodging starts on the Lagos calendar date, or the previous date before
          cutoff. The date stays open until independent approval advances it one day. Existing
          service dates, outlet business days and staff shifts stay separate. Review open postings
          before activation.
        </p>
      )}
      {page === 'night-audit-exceptions' && (
        <p>
          Unresolved items block closure by default. Only a documented pending bank transfer within
          the limit may be carried for one close. The requester owns follow-up. Approval never
          credits funds. Overdue claims block the next close. A different reviewer must sign the
          night.
        </p>
      )}
      {page === 'reports' && (
        <p>
          Confirm definitions before enabling. Occupancy counts distinct room nights. ADR and RevPAR
          use posted lodging revenue. Assign report.view and report.export separately. Hotel View
          access remains restricted to authorised owners.
        </p>
      )}
      {page === 'register-reports' && (
        <p>
          Prepare masked drafts only. Grant report.prepare separately. Written notices require a
          reference and an explicit time window. No identity documents or attachments are included.
          Use the existing controlled register disclosure process for any release.
        </p>
      )}
      {page === 'continuity' && data.pilot && (
        <section>
          <h3>Current writer · {data.pilot.mode}</h3>
          <p>
            {data.pilot.changes} recorded changes · {data.pilot.issues} items to review
          </p>
          <p>
            Existing keeps the current workflow. Pause lodging writes before switching. Export the
            change register while paused, reconcile the totals and record management approval.
            Reception blocks legacy stay changes. Fallback blocks reception booking and stay
            changes. Neither option restores data or activates rooms.
          </p>
          {data.pilot.canExport && data.pilot.mode === 'paused' && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                wait(true);
                try {
                  const record = await ownerApi<unknown>(
                    '/api/v1/admin/reception-continuity/' + propertySegment + '/export',
                    { method: 'POST', body: JSON.stringify({ revision: data.revision }) },
                  );
                  const link = document.createElement('a');
                  link.download = 'hotelqr-continuity-' + data.revision + '.json';
                  link.href = URL.createObjectURL(
                    new Blob([JSON.stringify(record)], { type: 'application/json' }),
                  );
                  link.click();
                  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
                  say('Restricted file prepared. Reconcile before switching writers.');
                } catch (error) {
                  say(error instanceof Error ? error.message : 'Export failed');
                } finally {
                  wait(false);
                }
              }}
            >
              Download reconciliation and changes
            </button>
          )}
        </section>
      )}
      {page === 'night-audit' && (
        <p>
          Use Hotel controls → Reservations → Reconcile reception night. Select the open lodging
          date and compare independent totals. Automatic start creates a review record only. A
          different authorised reviewer must approve. Resolve outstanding arrivals, departures and
          unverified claims before closing. Hotel management retains the operating decisions.
        </p>
      )}
      {page === 'shifts' && (
        <p>
          Enter one station | till per line with a unique till name. Reserve separate physical
          drawers for reception and outlet tills. Use the existing staff schedule for roster checks.
          Enabling this requires every reception claimant and collector, including cash supervisors,
          to open a named shift under Hotel controls → Reservations. Closing requires independent
          counts by method. Every difference requires review.
        </p>
      )}
      {page === 'handover' && (
        <p>
          Outgoing staff nominate an incoming operator. The operator accepts the handover and owns
          outstanding items until independent review. Overdue items remain visible. Deadlines apply
          to new handovers.
        </p>
      )}
      {page === 'supplies' && (
        <p>
          Enter one mapping per line using SKU | stock location key | category | department cost
          centre. Use shared for central stock or the stock location ID. Categories are Linen,
          Amenity, Cleaning, Complimentary and Minibar. Use Stores to issue supplies or reference
          the original ST number for returns, damage or a full minibar void. Publishing mappings
          restricts minibar sales to listed Minibar stock. An empty list keeps existing minibar
          rules and disables new room issues.
        </p>
      )}
      {page === 'maintenance' && (
        <p>
          Use Hotel controls → Reservations to open a work order, assign an engineer and route a
          handover to the duty manager. Safety faults block immediately until cleared. Other blocks
          cover the scheduled dates including the expected return day. Overdue work remains blocked.
          Repair verification, fresh cleaning and independent inspection are required before
          clearance. Assign repair rights in staff access settings.
        </p>
      )}
      {page === 'folios' && (
        <p>
          Post completed service dates using the hotel calendar. Checkout includes the remaining
          agreed charges. Splits allocate the current balance without collecting payment.
        </p>
      )}
      {(page === 'room-keys' || page === 'stay-cards') && (
        <p>
          Only active registered stays qualify. Each issue and reprint is logged. A print
          cancellation still counts as an issue. Key instructions require staff verification and
          never unlock a door.
        </p>
      )}
      {page === 'arrival' && (
        <p>
          Activate guest registration first. Check-in uses the approved room arrival time and the
          accepted booking price. Pending finance reviews block admission. An exception needs a
          different authorised reviewer. Key custody remains a separate procedure.
        </p>
      )}
      <p>
        Revision {data.revision} · Confirm local requirements and management approval before
        publishing.
      </p>
      {page === 'registration' && (
        <p>
          Configure privacy first. Name, address, occupation and ID check are mandatory. Passport
          and nationality are required for immigration particulars. Assisted entry requires a
          responsible person. Publishing a revision requires rechecking pending arrivals.
        </p>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          reveal('');
          wait(true);
          try {
            const value = { ...data.value };
            for (const k of ['idTypes', 'recipients', 'checklist'])
              if (typeof value[k] === 'string')
                value[k] = value[k]
                  .split(',')
                  .map((v) => v.trim())
                  .filter(Boolean);
            await ownerApi(path, {
              method: 'POST',
              body: JSON.stringify({ revision: data.revision, value, reason }),
            });
            set(await ownerApi<Policy>(path));
            note('');
            say('Approved rules published.');
          } catch (error) {
            say(String(error));
          } finally {
            wait(false);
          }
        }}
      >
        {'checklist' in data.value && (
          <button
            type="button"
            disabled={busy || !!String(data.value.checklist).trim()}
            onClick={() =>
              change('checklist', [
                'Linen',
                'Amenities',
                'Bathroom',
                'Equipment',
                'Safety',
                'Reported faults resolved',
              ])
            }
          >
            Fill empty checklist with six suggested checks
          </button>
        )}
        {Object.entries(data.value).map(([k, v]) =>
          k === 'writer' ? (
            <label key={k}>
              Lodging writer
              <select
                value={String(v)}
                disabled={!data.pilot?.canChange}
                onChange={(e) => change(k, e.target.value)}
              >
                <option value="existing" disabled>
                  Existing workflow
                </option>
                <option value="paused">Pause lodging changes</option>
                <option value="reception">Reception only</option>
                <option value="fallback">Legacy fallback only</option>
              </select>
            </label>
          ) : k === 'fallbackOwner' ? (
            <label key={k}>
              Fallback owner
              <select required value={String(v)} onChange={(e) => change(k, e.target.value)}>
                <option value="">Select authorised staff</option>
                {data.staff?.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
          ) : k === 'profiles' ? (
            <div key={k}>
              {profiles.map((row, i) => {
                const patch = (part: Partial<Profile>) =>
                  change(
                    k,
                    profiles.map((t, j) => (i === j ? { ...t, ...part } : t)),
                  );
                const toggle = (field: 'services' | 'approvers', id: string, label: string) => (
                  <label key={id}>
                    <input
                      type="checkbox"
                      checked={row[field].includes(id)}
                      onChange={(e) =>
                        patch({
                          [field]: e.target.checked
                            ? [...row[field], id]
                            : row[field].filter((a) => a !== id),
                        })
                      }
                    />
                    {label}
                  </label>
                );
                return (
                  <fieldset key={i}>
                    <legend>Company {i + 1}</legend>
                    {(
                      [
                        ['code', 'Company code'],
                        ['name', 'Legal name'],
                        ['agreement', 'Signed agreement reference'],
                        ['ceiling', 'Credit limit (₦)'],
                        ['extraLimit', 'Maximum additional credit by exception (₦)'],
                        ['term', 'Days to pay'],
                      ] as const
                    ).map(([field, title]) => (
                      <label key={field}>
                        {title}
                        <input
                          required
                          type={typeof row[field] === 'number' ? 'number' : 'text'}
                          value={row[field]}
                          onChange={(e) =>
                            patch({
                              [field]:
                                typeof row[field] === 'number'
                                  ? Number(e.target.value)
                                  : e.target.value,
                            })
                          }
                        />
                      </label>
                    ))}
                    <label>
                      Eligible guest IDs, separated by commas
                      <textarea
                        value={row.travellers.join(',')}
                        onChange={(e) =>
                          patch({ travellers: e.target.value.split(',').map((a) => a.trim()) })
                        }
                      />
                    </label>
                    <p>Covered services</p>
                    {['lodging', 'extras', 'outlets'].map((t) => toggle('services', t, t))}
                    <p>Authorised approvers</p>
                    {data.staff
                      ?.filter((a, i, all) => all.findIndex((b) => a.id === b.id) === i)
                      .map((t) => toggle('approvers', t.id, t.name + ' · ' + t.id.slice(0, 8)))}
                    <button
                      type="button"
                      onClick={() =>
                        change(
                          k,
                          profiles.filter((_, j) => i !== j),
                        )
                      }
                    >
                      Remove company
                    </button>
                  </fieldset>
                );
              })}
              <button
                type="button"
                onClick={() =>
                  change(k, [
                    ...profiles,
                    {
                      code: '',
                      name: '',
                      agreement: '',
                      ceiling: 0,
                      extraLimit: 0,
                      term: 0,
                      travellers: [],
                      approvers: [],
                      services: [],
                    },
                  ])
                }
              >
                Add company
              </button>
            </div>
          ) : k === 'required' && Array.isArray(v) ? (
            <fieldset key={k}>
              <legend>Additional required fields</legend>
              {extras.map((key) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={(v as string[]).includes(key)}
                    onChange={(e) =>
                      change(
                        k,
                        e.target.checked
                          ? [...(v as string[]), key]
                          : (v as string[]).filter((i) => i !== key),
                      )
                    }
                  />
                  {guestLabels[key]}
                </label>
              ))}
            </fieldset>
          ) : (
            <label key={k}>
              {page === 'documents' && k === 'copies'
                ? 'Permit marked copies with identity verification'
                : labels[k]}
              {['idTypes', 'recipients', 'checklist'].includes(k) ? ' · separate with commas' : ''}
              {k === 'reviewOwner' && data.channel ? (
                <select value={String(v)} onChange={(e) => change(k, e.target.value)}>
                  <option value="">Select reviewer</option>
                  {data.channel.staff.map((x, i) => (
                    <option key={i} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              ) : [
                  'channelMap',
                  'publicPlans',
                  'publicRooms',
                  'privacyText',
                  'cancellationText',
                  'mappings',
                  'drawers',
                ].includes(k) ? (
                <textarea rows={8} value={String(v)} onChange={(e) => change(k, e.target.value)} />
              ) : typeof v === 'boolean' ? (
                <input type="checkbox" checked={v} onChange={(e) => change(k, e.target.checked)} />
              ) : (
                <input
                  type={typeof v === 'number' ? 'number' : k === 'effective' ? 'date' : 'text'}
                  value={Array.isArray(v) ? v.join(', ') : v}
                  onChange={(e) =>
                    change(k, typeof v === 'number' ? Number(e.target.value) : e.target.value)
                  }
                />
              )}
            </label>
          ),
        )}
        <label>
          Management approval reference · start with a letter, no spaces
          <input required value={reason} onChange={(e) => note(e.target.value)} />
        </label>
        <button disabled={busy}>Publish approved rules</button>
      </form>
      <p role="status">{message}</p>
      {data.history.map((h, i) => (
        <p key={i}>
          {h.createdAt} · {h.actorId} · {h.reason}
        </p>
      ))}
    </section>
  );
}
