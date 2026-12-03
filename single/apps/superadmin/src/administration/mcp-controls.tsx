import { useState, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ownerApi } from '../api.js';
import { AccessState, AccessNotice, useAccessMutation } from './access-ui.js';
import { STAFF_ACCESS_GROUPS } from '@hotelqr/contracts';
type Client = {
  id: string;
  name: string;
  groups: string[];
  roles: string[];
  outletIds: string[];
  redirects: string[];
};
type State = {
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
          <strong>Find the callback in ChatGPT</strong>
          <p>
            On ChatGPT web, open Plugins, select Add and choose Add custom MCP server. In the older
            workspace interface, open Settings → Apps → Create.
          </p>
          <p>Choose OAuth and enter the MCP server URL shown here.</p>
          <code>{endpoint}</code>
          <p>
            Open <b>Advanced OAuth settings</b> and select <b>User-Defined OAuth Client</b>. Use the
            copy icon beside <b>Callback URL</b>, directly above OAuth client ID. Paste the full
            value into <b>Exact HTTPS callback URL</b> here. Keep ChatGPT open while you register
            the client.
          </p>
        </li>
        <li>
          <strong>Choose who can connect</strong>
          <p>
            Name the client <b>ChatGPT</b>. Start with <b>identity</b> and <b>orders</b> to check
            access. Select each staff role taking part. Select outlets to narrow access, or leave
            them empty to use each staff member’s assigned outlets.
          </p>
          <p>
            Choose Register client and complete owner verification. Check that Connector access is
            enabled.
          </p>
        </li>
        <li>
          <strong>Finish pairing</strong>
          <p>
            After registration, copy the issued ID into <b>OAuth client ID</b> in ChatGPT. You can
            find it again under Approved clients → ChatGPT. Leave <b>OAuth client secret</b> empty
            and set <b>Token endpoint auth method</b> to <b>none</b>. Under Scopes, request only the
            groups you selected here. For the initial check, use identity and orders. Choose{' '}
            <b>Create as a plugin</b> and sign in with your HotelQR staff account.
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
          get_my_scope to show my role and outlet, then use list_orders to show my queue.” Compare
          the result with that person’s staff portal for the same outlet.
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
          For a callback mismatch, copy the exact URI again from this ChatGPT connection. For denied
          access, check the connector, selected role, outlet and requested tool groups. After
          editing a client, reconnect each staff account. Review Recent activity below.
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
          to the selected client, tool groups and staff roles.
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
      <section className="staff-panel ops-plan">
        <h2>Approved clients</h2>
        {data.clients.length ? (
          data.clients.map((c) => (
            <details key={c.id}>
              <summary>{c.name}</summary>
              <p>
                Client ID <code>{c.id}</code>
              </p>
              <p>
                {c.groups.join(', ')} ·{' '}
                {c.outletIds.length ? c.outletIds.map(outlet).join(', ') : 'All permitted outlets'}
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
          <p>Register an assistant to allow staff connections.</p>
        )}
        <details ref={formPanel}>
          <summary>{editing ? 'Edit client' : 'Register client'}</summary>
          {editing && (
            <p>
              Saving these permissions revokes existing connections for this client. Staff will sign
              in again.
            </p>
          )}
          <div className="mcp-registration-layout">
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
                    placeholder="ChatGPT"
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
                options={data.groups.map((id) => ({ id, name: id }))}
                value={groups}
                change={setGroups}
              />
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
                  <small>Copy this ID into ChatGPT to finish setup.</small>
                </label>
              )}
            </form>
            <RegistrationGuide endpoint={data.endpoint} />
          </div>
        </details>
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
      <AccessNotice notice={notice} error={save.error?.message} />
    </>
  );
}
