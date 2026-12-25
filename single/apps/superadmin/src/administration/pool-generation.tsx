import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Building2, Landmark, Plus, Save, ShieldCheck } from 'lucide-react';
import { ownerApi } from '../api.js';
import { PanelTitle, WorkspaceHeader, type Navigate } from './paystack-workspace.js';
import { useSettingsGuard } from './settings-studio.js';

type Status = {
  profile: {
    first_name: string;
    last_name: string;
    domain: string;
    phone: string;
    revision: number;
  } | null;
  provider: string;
  issues: {
    reference: string;
    created: string;
    state: string;
    account_name: string | null;
    last_four: string | null;
    bank: string | null;
    identified: boolean | null;
    imported: string | null;
    provider_id: string | null;
  }[];
};
export function PoolGeneration({
  propertyId,
  navigate,
}: {
  propertyId: string;
  navigate: Navigate;
}) {
  const path = '/api/v1/admin/properties/' + propertyId + '/collections/generation';
  const q = useQuery({
    queryKey: ['pool-generation', propertyId],
    queryFn: () => ownerApi<Status>(path),
  });
  const [draft, edit] = useState<{ phone: string; revision: number }>();
  const [busy, lock] = useState(false),
    [notice, tell] = useState('');
  useSettingsGuard(!!draft, busy);
  const d = q.data;
  if (!d)
    return (
      <p role="status">
        {q.isError ? 'Unable to load the generation profile.' : 'Loading generation settings…'}
      </p>
    );
  const profile = d.profile;
  const bank = d.provider === 'titan-paystack' ? 'Paystack-Titan' : 'Wema Bank';
  async function submit(body: object) {
    if (busy) return;
    lock(true);
    tell('');
    try {
      const result = await ownerApi<{ message: string }>(path, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      edit(undefined);
      tell(result.message);
    } catch (e) {
      tell(
        e instanceof Error ? e.message : 'Refresh and review the account history before retrying.',
      );
    } finally {
      await q.refetch();
      lock(false);
    }
  }
  return (
    <div className="collections-page ps-ops">
      <WorkspaceHeader
        area="Paystack · Account pool"
        title="DVA generation"
        status="Live accounts"
        enabled={false}
        description="Manage the company details sent to Paystack for new collection accounts."
        refresh={() => void q.refetch()}
        fetching={q.isFetching}
      >
        <button onClick={() => navigate('paystack/pool')}>
          <Landmark size={16} />
          Account pool
        </button>
      </WorkspaceHeader>
      {notice && (
        <p role="status" className="ps-callout">
          {notice}
        </p>
      )}
      {!profile ? (
        <section>No corporate profile has been set up for this property.</section>
      ) : (
        <>
          <section>
            <PanelTitle icon={Building2}>Company profile</PanelTitle>
            <div className="ops-plan">
              <div>
                <small>COMPANY</small>
                <p>
                  <strong>
                    {profile.first_name} {profile.last_name}
                  </strong>
                </p>
              </div>
              <div>
                <small>CUSTOMER EMAIL</small>
                <p>
                  <strong>{'XXXXXXXX@' + profile.domain}</strong>
                </p>
              </div>
              <div>
                <small>ISSUING BANK</small>
                <p>
                  <strong>{bank}</strong>
                </p>
              </div>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (draft) void submit({ type: 'phone', ...draft });
              }}
            >
              <label>
                Company phone
                <input
                  type="tel"
                  required
                  pattern="(0|[+]234)[789][0-9]{9}"
                  title="Use 08123456789 or +2348123456789"
                  disabled={busy}
                  value={draft?.phone ?? profile.phone}
                  onChange={(e) =>
                    edit({ phone: e.target.value, revision: draft?.revision ?? profile.revision })
                  }
                />
              </label>
              <button
                type="submit"
                disabled={!draft || busy || draft.phone === profile.phone}
                className="apply"
              >
                <Save size={16} />
                Save phone
              </button>
              {draft && (
                <button type="button" disabled={busy} onClick={() => edit(undefined)}>
                  Discard
                </button>
              )}
            </form>
            <p>
              Changes apply only to future customers. Each new account gets a permanent eight-digit
              reference in its email and customer record.
            </p>
          </section>
          <section>
            <header>
              <PanelTitle icon={ShieldCheck}>Issue one account</PanelTitle>
              <button
                className="apply"
                disabled={
                  !!draft || busy || q.isFetching || d.issues.some((i) => i.state === 'creating')
                }
                onClick={() => {
                  if (
                    confirm(
                      'Create one live ' +
                        bank +
                        ' customer and account for ' +
                        profile.first_name +
                        ' ' +
                        profile.last_name +
                        ' using ' +
                        profile.phone +
                        '? This will not enable collections.',
                    )
                  )
                    void submit({
                      type: 'generate',
                      revision: profile.revision,
                      provider: d.provider,
                    });
                }}
              >
                <Plus size={16} />
                Create one DVA
              </button>
            </header>
            <p>
              Paystack determines the beneficiary name. Review the returned name and bank before
              importing. Creating an account leaves checkout settings unchanged.
            </p>
          </section>
          <section>
            <header>
              <h2>Recent requests</h2>
              <button onClick={() => navigate('paystack/inventory')}>Review and import</button>
            </header>
            {!d.issues.length ? (
              <p>No requests yet.</p>
            ) : (
              <div className="ps-table">
                <table>
                  <thead>
                    <tr>
                      <th>Reference / email</th>
                      <th>Bank beneficiary</th>
                      <th>Customer identity</th>
                      <th>Pool status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.issues.map((i) => (
                      <tr key={i.reference}>
                        <td>
                          <strong>{i.reference}</strong>
                          <br />
                          {i.reference}@{profile.domain}
                          <br />
                          <small>{new Date(i.created).toLocaleString()}</small>
                        </td>
                        <td>
                          {i.account_name ?? 'Awaiting confirmation'}
                          <br />
                          {i.last_four && (
                            <small>
                              {i.bank} · •••• {i.last_four}
                            </small>
                          )}
                        </td>
                        <td>
                          {i.identified === null
                            ? 'Unknown'
                            : i.identified
                              ? 'Verified'
                              : 'Not verified'}
                        </td>
                        <td>
                          <span className="ps-state" data-active={i.imported === 'active'}>
                            {i.imported ??
                              (i.state === 'verified'
                                ? 'Awaiting import'
                                : i.state === 'review'
                                  ? 'Needs review'
                                  : 'Creating')}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
