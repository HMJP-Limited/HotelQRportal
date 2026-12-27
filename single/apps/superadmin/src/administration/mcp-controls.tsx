import { McpFeatureCoverage } from './mcp-feature-coverage.js';
import { McpInvitations } from './mcp-invitations.js';
import { useState, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ownerApi } from '../api.js';
import { AccessState, AccessNotice, useAccessMutation } from './access-ui.js';
import { STAFF_ACCESS_GROUPS } from '@hotelqr/contracts';
type Client = {
  blockedTools?: string[];
  id: string;
  name: string;
  groups: string[];
  roles: string[];
  outletIds: string[];
  redirects: string[];
};
type State = {
  tools?: { name: string; group: string; description: string }[];
  enabled: boolean;
  endpoint: string;
  groups: string[];
  outlets: { id: string; nameI18n: { en?: string } }[];
  clients: Client[];
  grants: {
    id: string;
    name: string;
    clientId: string;
    outletId: string | null;
    lastUsedAt: string | null;
    expiresAt: string;
  }[];
  history: { action: string; createdAt: string; after: { outcome?: string } | null }[];
};
function Choices({
  title,
  options,
  value,
  change,
}: {
  title: string;
  options: { id: string; name: string }[];
  value: string[];
  change: (v: string[]) => void;
}) {
  return (
    <fieldset className="mcp-choices">
      <legend>{title}</legend>
      {options.map((o) => (
        <label key={o.id}>
          <input
            type="checkbox"
            checked={value.includes(o.id)}
            onChange={(e) =>
              change(e.target.checked ? [...value, o.id] : value.filter((v) => v !== o.id))
            }
          />
          {o.name}
        </label>
      ))}
    </fieldset>
  );
}
function RegistrationGuide({ endpoint }: { endpoint: string }) {
  return (
    <aside className="mcp-registration-guide" aria-label="ChatGPT registration guide">
      <h3>Connect ChatGPT</h3>
      <ol>
        <li>
          <strong>Enter the server URL</strong>
          <p>
            In ChatGPT web, open Plugins → Add → Add custom MCP server. Give the plugin a name,
            paste this endpoint and select OAuth.
          </p>
          <code>{endpoint}</code>
        </li>
        <li>
          <strong>Submit the connection</strong>
          <p>
            ChatGPT discovers HotelQR’s OAuth settings. If a setup method is shown, select
            <b> Dynamic Client Registration (DCR)</b>. Choose <b>Create as a plugin</b>. HotelQR
            supplies the client ID automatically.
          </p>
        </li>
        <li>
          <strong>Sign in and return</strong>
          <p>
            On the staff portal, sign in with your own hotel account and complete any MFA prompt.
            Review the requested access, select an assigned outlet and choose{' '}
            <b>Allow connection</b>. The browser returns you to ChatGPT. Select the plugin in a chat
            to use it.
          </p>
        </li>
      </ol>
      <details>
        <summary>Verify access for each role</summary>
        <p>
          Use a separate signed-in staff account for each selected role. In ChatGPT, enable Use
          dynamic tools if available so each connection discovers its own tools.
        </p>
        <p>
          Choose an assigned outlet at consent. In a new chat, select the plugin and ask “Use
          get_my_scope to show my role, outlet and allowed tools.” Try list_orders for service
          staff, get_director_dashboard for directors or get_stores for stock keepers when
          available. Compare the result with that person’s staff portal for the same outlet.
        </p>
        <p>
          Check that an order outside the grant is denied. For kitchen, bar and runner accounts,
          also compare station or delivery assignments. A queue can be empty, so use a known
          in-scope order when available. Check Connected staff for the account and outlet.
        </p>
      </details>
      <details>
        <summary>If the connection fails</summary>
        <p>
          If ChatGPT still asks for a client ID, reopen setup to refresh discovery, then choose
          Dynamic Client Registration in Advanced OAuth settings. For denied access, check Connector
          access and the roles, tool groups and outlets in the approved client. Reconnect after
          permission changes. Connected staff and Recent activity show usage.
        </p>
      </details>
      <div className="mcp-guide-links">
        <a
          href="https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt"
          target="_blank"
          rel="noreferrer"
        >
          ChatGPT setup guide
        </a>
        <a
          href="https://developers.openai.com/plugins/build/auth#redirect-url"
          target="_blank"
          rel="noreferrer"
        >
          OAuth callback reference
        </a>
      </div>
    </aside>
  );
}

export function McpControls({ propertyId }: { propertyId: string }) {
  const [editing, setEditing] = useState<Client | null>(null);
  const [issuedId, setIssuedId] = useState('');
  const formPanel = useRef<HTMLDetailsElement>(null);
  const base = '/api/v1/superadmin/staff-mcp/' + propertyId;
  const query = useQuery({ queryKey: [base], queryFn: () => ownerApi<State>(base) });
  const [name, setName] = useState(''),
    [redirect, setRedirect] = useState(''),
    [groups, setGroups] = useState(['identity', 'orders']),
    [blockedTools, setBlockedTools] = useState<string[]>([]),
    [roles, setRoles] = useState<string[]>([]),
    [outlets, setOutlets] = useState<string[]>([]),
    [notice, info] = useState(''),
    [confirm, setConfirmation] = useState('');
  const save = useAccessMutation(
    async (v: { path?: string; method: string; body?: unknown }) =>
      ownerApi<{ id?: string }>(base + (v.path ?? ''), {
        method: v.method,
        body: v.body === undefined ? undefined : JSON.stringify(v.body),
      }),
    async (result, v) => {
      setIssuedId(v.method === 'POST' && v.path === '/clients' ? (result.id ?? '') : '');
      await query.refetch();
      info('MCP settings saved.');
      setConfirmation('');
      if (v.path === '/clients' || (v.method === 'PUT' && editing)) {
        setName('');
        setRedirect('');
        setEditing(null);
        setRoles([]);
        setBlockedTools([]);
        setGroups(['identity', 'orders']);
        setOutlets([]);
      }
    },
  );
  const data = query.data;
  if (!data || !Array.isArray(data.clients))
    return (
      <AccessState
        loading={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
      />
    );
  const outlet = (id: string) => data.outlets.find((o) => o.id === id)?.nameI18n.en ?? id;
  return (
    <>
      <section className="staff-panel ops-plan">
        <h2>Connector access</h2>
        <p>
          <strong>{data.enabled ? 'Enabled' : 'Disabled'}</strong> · <code>{data.endpoint}</code>
        </p>
        <p>
          Staff sign in with their hotel account and approve an outlet. Each connection is limited
          to the selected client, tool groups and staff roles.{' '}
          <a href="#mcp-coverage-title">View feature tables</a>
        </p>
        {confirm === 'disable' ? (
          <div>
            <p>Disabling the connector revokes every active grant for this property.</p>
            <button
              disabled={save.isPending}
              onClick={() => void save.run({ method: 'PUT', body: { enabled: false } })}
            >
              Disable and revoke grants
            </button>{' '}
            <button onClick={() => setConfirmation('')}>Cancel</button>
          </div>
        ) : (
          <button
            disabled={save.isPending}
            onClick={() =>
              data.enabled
                ? setConfirmation('disable')
                : void save.run({ method: 'PUT', body: { enabled: true } })
            }
          >
            {data.enabled ? 'Disable connector' : 'Enable connector'}
          </button>
        )}
      </section>
      <McpInvitations base={base} />
      <section className="staff-panel ops-plan">
        <h2>Approved clients</h2>
        <div className="mcp-registration-layout">
          <div className="mcp-approved-clients">
            {data.clients.length ? (
              data.clients.map((c) => (
                <details key={c.id}>
                  <summary>{c.name}</summary>
                  <p>
                    Client ID <code>{c.id}</code>
                  </p>
                  <p>
                    {c.groups.join(', ')} ·{' '}
                    {c.outletIds.length
                      ? c.outletIds.map(outlet).join(', ')
                      : 'All permitted outlets'}
                  </p>
                  <p>{c.roles.join(', ')}</p>
                  {c.redirects.map((r) => (
                    <p key={r}>
                      <code>{r}</code>
                    </p>
                  ))}
                  <button
                    disabled={save.isPending}
                    onClick={() => {
                      setIssuedId('');
                      setEditing(c);
                      setName(c.name);
                      setRedirect(c.redirects[0] ?? '');
                      setGroups(c.groups);
                      setRoles(c.roles);
                      setBlockedTools(c.blockedTools ?? []);
                      setOutlets(c.outletIds);
                      if (formPanel.current) {
                        formPanel.current.open = true;
                        formPanel.current.scrollIntoView({ block: 'center' });
                      }
                    }}
                  >
                    Edit client
                  </button>
                  <button
                    disabled={save.isPending}
                    onClick={() =>
                      confirm === c.id
                        ? void save.run({ method: 'DELETE', path: '/clients/' + c.id })
                        : setConfirmation(c.id)
                    }
                  >
                    {confirm === c.id ? 'Confirm client revocation' : 'Revoke client'}
                  </button>
                </details>
              ))
            ) : (
              <p>Enable the connector to start with ChatGPT, or register an approved client.</p>
            )}
            <details ref={formPanel}>
              <summary>{editing ? 'Edit client' : 'Register client'}</summary>
              {editing && (
                <p>
                  Saving these permissions revokes existing connections for this client. Staff will
                  sign in again.
                </p>
              )}
              <form
                className="access-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void save.run({
                    method: editing ? 'PUT' : 'POST',
                    path: editing ? '/clients/' + editing.id : '/clients',
                    body: {
                      name,
                      redirects: [redirect.trim(), ...(editing?.redirects.slice(1) ?? [])],
                      groups,
                      roles,
                      outletIds: outlets,
                      blockedTools,
                    },
                  });
                }}
              >
                <div className="access-field-grid">
                  <label>
                    Client name
                    <input
                      required
                      maxLength={100}
                      minLength={2}
                      placeholder="Client name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                  <label>
                    Exact HTTPS callback URL
                    <input
                      required
                      type="url"
                      pattern="https://.*"
                      value={redirect}
                      onChange={(e) => setRedirect(e.target.value)}
                    />
                  </label>
                </div>
                <Choices
                  title="Tool groups"
                  options={data.groups.map((id) => ({
                    id,
                    name: id === 'staff_invitations' ? 'Staff invitations' : id,
                  }))}
                  value={groups}
                  change={setGroups}
                />
                <details>
                  <summary>Individual tool restrictions ({blockedTools.length} blocked)</summary>
                  <p>
                    Blocked tools are unavailable to everyone on this connection. Role and hotel
                    permissions still apply to all other tools.
                  </p>
                  {data.groups
                    .filter((group) => groups.includes(group))
                    .map((group) => (
                      <details key={group}>
                        <summary>{group}</summary>
                        {(data.tools ?? [])
                          .filter((t) => t.group === group)
                          .map((t) => (
                            <label key={t.name} style={{ display: 'block', padding: '8px' }}>
                              <input
                                type="checkbox"
                                checked={blockedTools.includes(t.name)}
                                onChange={(e) =>
                                  setBlockedTools(
                                    e.target.checked
                                      ? [...blockedTools, t.name]
                                      : blockedTools.filter((k) => k !== t.name),
                                  )
                                }
                              />{' '}
                              Block <code>{t.name}</code>
                              <br />
                              <small>{t.description}</small>
                            </label>
                          ))}
                      </details>
                    ))}
                </details>
                <Choices
                  title="Staff roles"
                  options={STAFF_ACCESS_GROUPS.map((r) => ({ id: r.role, name: r.name }))}
                  value={roles}
                  change={setRoles}
                />
                <Choices
                  title="Restrict outlets (optional)"
                  options={data.outlets.map((o) => ({ id: o.id, name: outlet(o.id) }))}
                  value={outlets}
                  change={setOutlets}
                />
                <button
                  type="submit"
                  className="team-primary"
                  disabled={save.isPending || !roles.length || !groups.length}
                >
                  {editing ? 'Save client settings' : 'Register client'}
                </button>
                {editing && (
                  <button
                    type="button"
                    disabled={save.isPending}
                    onClick={() => {
                      setEditing(null);
                      setName('');
                      setRedirect('');
                      setGroups(['identity', 'orders']);
                      setRoles([]);
                      setBlockedTools([]);
                      setOutlets([]);
                    }}
                  >
                    Cancel edit
                  </button>
                )}
                {issuedId && (
                  <label className="mcp-issued-id">
                    OAuth client ID
                    <input
                      readOnly
                      value={issuedId}
                      onFocus={(event) => event.currentTarget.select()}
                    />
                    <small>Use this ID for clients that require manual OAuth setup.</small>
                  </label>
                )}
              </form>
            </details>
          </div>
          <RegistrationGuide endpoint={data.endpoint} />
        </div>
      </section>
      <section className="staff-panel ops-plan">
        <h2>Connected staff</h2>
        {data.grants.length ? (
          data.grants.map((g) => (
            <div className="ops-plan__row" key={g.id}>
              <strong>{g.name}</strong>
              <span>
                {data.clients.find((c) => c.id === g.clientId)?.name} ·{' '}
                {g.outletId ? outlet(g.outletId) : 'Property scope'}
                <br />
                Last used{' '}
                {g.lastUsedAt ? new Date(g.lastUsedAt).toLocaleString() : 'awaiting first use'} ·
                Expires {new Date(g.expiresAt).toLocaleString()}
              </span>
              <button
                disabled={save.isPending}
                onClick={() => void save.run({ method: 'DELETE', path: '/grants/' + g.id })}
              >
                Revoke access
              </button>
            </div>
          ))
        ) : (
          <p>No active staff connections.</p>
        )}
      </section>
      <section className="staff-panel ops-plan">
        <h2>Recent activity</h2>
        {data.history.length ? (
          data.history.map((h, n) => (
            <div className="ops-plan__row" key={n}>
              <strong>{h.action.replace(/^mcp\./, '').replaceAll('_', ' ')}</strong>
              <span>{h.after?.outcome ?? ''}</span>
              <time>{new Date(h.createdAt).toLocaleString()}</time>
            </div>
          ))
        ) : (
          <p>Connection and tool activity will appear here.</p>
        )}
      </section>
      <McpFeatureCoverage tools={data.tools ?? []} />
      <AccessNotice notice={notice} error={save.error?.message} />
    </>
  );
}
