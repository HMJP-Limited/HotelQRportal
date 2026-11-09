import { AdminDialog } from './dialog.js';
import { StaffCardManager } from './staff-cards.js';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ownerApi as api } from '../api.js';
import { ownerIdentity as currentUser } from '../auth.js';

const roles = [
  'front_desk',
  'waiter',
  'kitchen',
  'bar',
  'runner',
  'manager',
  'property_admin',
  'group_admin',
] as const;
const statuses = ['invited', 'active', 'suspended', 'inactive'] as const;

interface Property {
  id: string;
  name: string;
  outlets: Array<{ id: string; nameI18n: Record<string, string> }>;
}

interface RoleAssignment {
  id: string;
  role: string;
  propertyId: string;
  outletId: string | null;
  property: { id: string; name: string };
}

interface StaffRecord {
  id: string;
  propertyId: string | null;
  email: string;
  name: string;
  employeeNumber: string | null;
  jobTitle: string | null;
  department: string | null;
  employmentType: string;
  photoDataUrl: string | null;
  ssoIssuer: string | null;
  status: string;
  invitedAt: string | null;
  activatedAt: string | null;
  suspendedAt: string | null;
  deactivatedAt: string | null;
  lastAuthenticatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  property: { id: string; name: string } | null;
  roleAssignments: RoleAssignment[];
  _count: { passkeys: number; badges: number };
}

interface DirectoryResponse {
  items: StaffRecord[];
  nextCursor: string | null;
  totals: Record<string, number>;
}

interface SecureLink {
  kind: 'invitation' | 'password reset';
  url: string;
  expiresAt: string;
}

interface StaffSession {
  id: string;
  familyId: string;
  createdAt: string;
  expiresAt: string;
  mfaAt: string | null;
}

export function TeamPage({ initialPropertyId = '' }: { initialPropertyId?: string } = {}) {
  const client = useQueryClient();
  const signedIn = currentUser();
  const canGrantGroup = signedIn?.roles.some((role) => role.role === 'group_admin') ?? false;
  const [propertyId, setPropertyId] = useState(initialPropertyId);
  const [rolePropertyId, setRolePropertyId] = useState(initialPropertyId);
  const [status, setStatus] = useState('');
  const [role, setRole] = useState('');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [showInvite, setShowInvite] = useState(false);
  const [secureLink, setSecureLink] = useState<SecureLink | null>(null);
  const [notice, setNotice] = useState('');
  const [photo, setPhoto] = useState<string | null | undefined>();
  useEffect(() => setPhoto(undefined), [selectedId]);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('Identity verified by the property administrator.');

  const properties = useQuery({
    queryKey: ['team-properties'],
    queryFn: () => api<Property[]>('/api/v1/admin/properties'),
  });
  useEffect(() => {
    if (!propertyId && properties.data?.[0]) setPropertyId(properties.data[0].id);
    if (!rolePropertyId && properties.data?.[0]) setRolePropertyId(properties.data[0].id);
  }, [properties.data, propertyId, rolePropertyId]);

  const directoryUrl = useMemo(() => {
    const params = new URLSearchParams({ limit: '50' });
    if (propertyId) params.set('propertyId', propertyId);
    if (status) params.set('status', status);
    if (role) params.set('role', role);
    if (search.trim()) params.set('search', search.trim());
    return `/api/v1/admin/staff?${params}`;
  }, [propertyId, role, search, status]);
  const directory = useInfiniteQuery({
    queryKey: ['staff-directory-management', directoryUrl],
    queryFn: ({ pageParam }) =>
      api<DirectoryResponse>(`${directoryUrl}${pageParam ? `&cursor=${pageParam}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: Boolean(propertyId),
  });
  const directoryItems = useMemo(
    () => directory.data?.pages.flatMap((page) => page.items) ?? [],
    [directory.data],
  );
  const directoryTotals = directory.data?.pages[0]?.totals ?? {};
  useEffect(() => {
    if (!directoryItems.some((item) => item.id === selectedId)) {
      setSelectedId(directoryItems[0]?.id ?? '');
    }
  }, [directoryItems, selectedId]);
  const selected = directoryItems.find((item) => item.id === selectedId) ?? null;
  const selectedProperty = properties.data?.find((property) => property.id === propertyId);
  const roleProperty = properties.data?.find((property) => property.id === rolePropertyId);

  const sessions = useQuery({
    queryKey: ['managed-staff-sessions', selectedId],
    queryFn: () => api<StaffSession[]>(`/api/v1/admin/staff/${selectedId}/sessions`),
    enabled: Boolean(selectedId),
  });

  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['staff-directory-management'] }),
      client.invalidateQueries({ queryKey: ['managed-staff-sessions'] }),
      client.invalidateQueries({ queryKey: ['admin-users-for-badges'] }),
    ]);
  };
  const mutation = useMutation({
    mutationFn: async (operation: () => Promise<{ message: string; link?: SecureLink }>) =>
      operation(),
    onSuccess: async (result) => {
      setError('');
      setNotice(result.message);
      if (result.link) setSecureLink(result.link);
      await refresh();
    },
    onError: (cause) => setError(cause instanceof Error ? cause.message : 'The action failed.'),
  });

  const invite = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    mutation.mutate(async () => {
      const response = await api<{ activationUrl: string; expiresAt: string }>(
        '/api/v1/admin/staff/invitations',
        {
          method: 'POST',
          body: JSON.stringify({
            email: String(form.get('email') ?? ''),
            name: String(form.get('name') ?? ''),
            employeeNumber: nullable(form.get('employeeNumber')),
            jobTitle: nullable(form.get('jobTitle')),
            department: nullable(form.get('department')),
            employmentType: String(form.get('employmentType') ?? 'employee'),
            propertyId: String(form.get('propertyId') ?? ''),
            role: String(form.get('role') ?? ''),
            outletId: nullable(form.get('outletId')),
            expiresInHours: 48,
          }),
        },
      );
      setShowInvite(false);
      return {
        message: 'Invitation created. Transfer the one-time link through an approved channel.',
        link: { kind: 'invitation', url: response.activationUrl, expiresAt: response.expiresAt },
      };
    });
  };

  const updateProfile = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected) return;
    const form = new FormData(event.currentTarget);
    mutation.mutate(async () => {
      await api(`/api/v1/admin/staff/${selected.id}/profile`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: String(form.get('name') ?? ''),
          employeeNumber: nullable(form.get('employeeNumber')),
          jobTitle: nullable(form.get('jobTitle')),
          department: nullable(form.get('department')),
          employmentType: String(form.get('employmentType') ?? 'employee'),
          ...(photo !== undefined ? { photoDataUrl: photo } : {}),
        }),
      });
      return { message: 'Staff profile updated.' };
    });
  };

  const addRole = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected) return;
    const form = new FormData(event.currentTarget);
    mutation.mutate(async () => {
      await api(`/api/v1/admin/users/${selected.id}/roles`, {
        method: 'POST',
        body: JSON.stringify({
          propertyId: String(form.get('propertyId') ?? ''),
          role: String(form.get('role') ?? ''),
          outletId: nullable(form.get('outletId')),
          scope: form.get('outletId') ? 'outlet' : 'property',
        }),
      });
      return { message: 'Role assignment added.' };
    });
  };

  const changeStatus = (next: 'active' | 'suspended' | 'inactive') => {
    if (!selected || reason.trim().length < 8) {
      setError('Record a reason of at least eight characters.');
      return;
    }
    mutation.mutate(async () => {
      await api(`/api/v1/admin/staff/${selected.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next, reason: reason.trim() }),
      });
      return { message: `Staff access changed to ${next}.` };
    });
  };

  const issueReset = () => {
    if (!selected || reason.trim().length < 8) return;
    mutation.mutate(async () => {
      const response = await api<{ resetUrl: string; expiresAt: string }>(
        `/api/v1/admin/staff/${selected.id}/password-reset`,
        {
          method: 'POST',
          body: JSON.stringify({ expiresInHours: 2, reason: reason.trim() }),
        },
      );
      return {
        message: 'Password reset issued and all existing sessions revoked.',
        link: { kind: 'password reset', url: response.resetUrl, expiresAt: response.expiresAt },
      };
    });
  };

  return (
    <div className="owner-page staff-page team-page">
      <header className="staff-page__header team-header">
        <div>
          <span className="staff-eyebrow">People & access</span>
          <h1>Staff team</h1>
          <p>Onboard, assign, secure, suspend, and offboard every hotel staff identity.</p>
        </div>
        <button className="team-primary" onClick={() => setShowInvite((value) => !value)}>
          {showInvite ? 'Close invitation' : 'Invite staff member'}
        </button>
      </header>

      {notice ? (
        <p className="form-success" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {secureLink ? (
        <SecureLinkNotice value={secureLink} dismiss={() => setSecureLink(null)} />
      ) : null}

      {showInvite ? (
        <AdminDialog
          title="Invite staff member"
          drawer
          busy={mutation.isPending}
          close={() => setShowInvite(false)}
        >
          <div className="panel-heading">
            <div>
              <h2>New staff invitation</h2>
              <p>The recipient chooses their own password. The link is displayed once.</p>
            </div>
          </div>
          <form className="team-form-grid" onSubmit={invite}>
            <label>
              Full name
              <input name="name" required maxLength={160} />
            </label>
            <label>
              Work email
              <input name="email" type="email" required maxLength={320} />
            </label>
            <label>
              Employee number
              <input name="employeeNumber" maxLength={80} />
            </label>
            <label>
              Job title
              <input name="jobTitle" maxLength={120} />
            </label>
            <label>
              Department
              <input name="department" maxLength={120} />
            </label>
            <label>
              Employment type
              <select name="employmentType" defaultValue="employee">
                <option value="employee">Employee</option>
                <option value="contractor">Contractor</option>
                <option value="temporary">Temporary</option>
                <option value="agency">Agency</option>
              </select>
            </label>
            <label>
              Property
              <select
                name="propertyId"
                value={propertyId}
                onChange={(event) => setPropertyId(event.target.value)}
              >
                {(properties.data ?? []).map((property) => (
                  <option key={property.id} value={property.id}>
                    {property.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Initial role
              <select name="role" defaultValue="front_desk">
                {roles
                  .filter((item) => item !== 'group_admin' || canGrantGroup)
                  .map((item) => (
                    <option key={item} value={item}>
                      {roleLabel(item)}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Outlet scope
              <select name="outletId">
                <option value="">Entire property</option>
                {(selectedProperty?.outlets ?? []).map((outlet) => (
                  <option key={outlet.id} value={outlet.id}>
                    {localName(outlet.nameI18n)}
                  </option>
                ))}
              </select>
            </label>
            <button className="team-primary" disabled={mutation.isPending}>
              Create secure invitation
            </button>
          </form>
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
        </AdminDialog>
      ) : null}

      <section className="team-summary" aria-label="Staff access summary">
        {statuses.map((item) => (
          <button
            key={item}
            className={status === item ? 'is-active' : ''}
            onClick={() => setStatus(status === item ? '' : item)}
          >
            <strong>{directoryTotals[item] ?? 0}</strong>
            <span>{item}</span>
          </button>
        ))}
      </section>

      <section className="staff-panel team-filters">
        <label>
          Property
          <select value={propertyId} onChange={(event) => setPropertyId(event.target.value)}>
            {(properties.data ?? []).map((property) => (
              <option key={property.id} value={property.id}>
                {property.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Role
          <select value={role} onChange={(event) => setRole(event.target.value)}>
            <option value="">All roles</option>
            {roles.map((item) => (
              <option key={item} value={item}>
                {roleLabel(item)}
              </option>
            ))}
          </select>
        </label>
        <label className="team-search">
          Search
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Name, email, employee no., title"
          />
        </label>
      </section>

      <div className="team-workspace">
        <section className="staff-panel team-list" aria-label="Staff directory">
          <div className="panel-heading">
            <div>
              <h2>Directory</h2>
              <p>{directoryItems.length} visible staff records</p>
            </div>
          </div>
          {directory.isLoading ? <p>Loading staff…</p> : null}
          {directoryItems.map((member) => (
            <button
              key={member.id}
              className={selectedId === member.id ? 'is-selected' : ''}
              onClick={() => setSelectedId(member.id)}
            >
              <span className="team-avatar" aria-hidden="true">
                {initials(member.name)}
              </span>
              <span>
                <strong>{member.name}</strong>
                <small>{member.jobTitle || member.email}</small>
                <em>{member.department || member.property?.name}</em>
              </span>
              <span className={`team-status team-status--${member.status}`}>{member.status}</span>
            </button>
          ))}
          {!directory.isLoading && !directoryItems.length ? (
            <p className="empty-state">No staff match these filters.</p>
          ) : null}
          {directory.hasNextPage ? (
            <button
              className="team-load-more"
              disabled={directory.isFetchingNextPage}
              onClick={() => void directory.fetchNextPage()}
            >
              {directory.isFetchingNextPage ? 'Loading…' : 'Load more staff'}
            </button>
          ) : null}
        </section>

        <section className="staff-panel team-detail">
          {selected ? (
            <>
              <header className="team-detail__header">
                <span className="team-avatar team-avatar--large" aria-hidden="true">
                  {initials(selected.name)}
                </span>
                <div>
                  <h2>{selected.name}</h2>
                  <p>{selected.email}</p>
                  <span className={`team-status team-status--${selected.status}`}>
                    {selected.status}
                  </span>
                </div>
              </header>
              <div className="team-security-facts">
                <span>
                  <strong>{selected._count.passkeys}</strong> passkeys
                </span>
                <span>
                  <strong>{selected._count.badges}</strong> badges
                </span>
                <span>
                  <strong>{sessions.data?.length ?? 0}</strong> sessions
                </span>
                <span>
                  <strong>
                    {selected.lastAuthenticatedAt
                      ? formatDate(selected.lastAuthenticatedAt)
                      : 'Never'}
                  </strong>{' '}
                  last sign-in
                </span>
              </div>

              <StaffCardManager
                userId={selected.id}
                propertyId={selected.propertyId ?? propertyId}
                name={selected.name}
                status={selected.status}
              />
              <details open>
                <summary>Profile</summary>
                <form className="team-form-grid" onSubmit={updateProfile}>
                  <label>
                    Full name
                    <input name="name" defaultValue={selected.name} required />
                  </label>
                  <label>
                    Employee number
                    <input name="employeeNumber" defaultValue={selected.employeeNumber ?? ''} />
                  </label>
                  <label>
                    Job title
                    <input name="jobTitle" defaultValue={selected.jobTitle ?? ''} />
                  </label>
                  <label>
                    Department
                    <input name="department" defaultValue={selected.department ?? ''} />
                  </label>
                  <label>
                    Employment type
                    <select name="employmentType" defaultValue={selected.employmentType}>
                      <option value="employee">Employee</option>
                      <option value="contractor">Contractor</option>
                      <option value="temporary">Temporary</option>
                      <option value="agency">Agency</option>
                    </select>
                  </label>
                  <label>
                    Staff portrait
                    <input
                      type="file"
                      accept="image/jpeg,image/png"
                      onChange={async (event) => {
                        const file = event.target.files?.[0];
                        if (!file) return;
                        if (file.size > 8_000_000) {
                          setError('Choose a photo smaller than 8 MB');
                          return;
                        }
                        try {
                          const bitmap = await createImageBitmap(file);
                          const canvas = document.createElement('canvas');
                          canvas.width = 384;
                          canvas.height = 480;
                          const ctx = canvas.getContext('2d')!;
                          const scale = Math.max(384 / bitmap.width, 480 / bitmap.height);
                          ctx.drawImage(
                            bitmap,
                            (384 - bitmap.width * scale) / 2,
                            (480 - bitmap.height * scale) / 2,
                            bitmap.width * scale,
                            bitmap.height * scale,
                          );
                          bitmap.close();
                          setPhoto(canvas.toDataURL('image/jpeg', 0.8));
                          setError('');
                        } catch {
                          setError('Choose a valid JPEG or PNG photo');
                        }
                      }}
                    />
                  </label>
                  {(photo ?? selected.photoDataUrl) && (
                    <img
                      className="staff-portrait"
                      src={photo ?? selected.photoDataUrl!}
                      alt={`${selected.name} portrait`}
                    />
                  )}
                  <button type="button" onClick={() => setPhoto(null)}>
                    Remove portrait
                  </button>
                  <button className="team-secondary" disabled={mutation.isPending}>
                    Save profile
                  </button>
                </form>
              </details>

              <details open>
                <summary>Roles and scope</summary>
                {selected.ssoIssuer && (
                  <div>
                    <p>Company identity: {selected.ssoIssuer}</p>
                    <button
                      type="button"
                      disabled={mutation.isPending || reason.trim().length < 8}
                      onClick={() => {
                        if (
                          !window.confirm(
                            'Unlink this company identity and sign out all sessions? The next approved company sign-in can link it again.',
                          )
                        )
                          return;
                        mutation.mutate(async () => {
                          await api(`/api/v1/superadmin/staff-access/staff/${selected.id}/sso`, {
                            method: 'DELETE',
                            body: JSON.stringify({ reason }),
                          });
                          return {
                            message: 'Company identity unlinked. All staff sessions were revoked.',
                          };
                        });
                      }}
                    >
                      Unlink company identity
                    </button>
                  </div>
                )}
                <ul className="team-role-list">
                  {selected.roleAssignments.map((assignment) => (
                    <li key={assignment.id}>
                      <span>
                        <strong>{roleLabel(assignment.role)}</strong>
                        <small>
                          {assignment.property.name}
                          {assignment.outletId ? ' · Outlet scoped' : ' · Entire property'}
                        </small>
                      </span>
                      <button
                        className="danger-link"
                        disabled={
                          mutation.isPending ||
                          (assignment.role === 'group_admin' && !canGrantGroup)
                        }
                        onClick={() =>
                          mutation.mutate(async () => {
                            await api(`/api/v1/admin/users/${selected.id}/roles/${assignment.id}`, {
                              method: 'DELETE',
                            });
                            return { message: 'Role assignment removed.' };
                          })
                        }
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
                <form className="team-form-grid team-role-form" onSubmit={addRole}>
                  <label>
                    Property
                    <select
                      name="propertyId"
                      value={rolePropertyId}
                      onChange={(event) => setRolePropertyId(event.currentTarget.value)}
                    >
                      {(properties.data ?? []).map((property) => (
                        <option key={property.id} value={property.id}>
                          {property.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Role
                    <select name="role">
                      {roles
                        .filter((item) => item !== 'group_admin' || canGrantGroup)
                        .map((item) => (
                          <option key={item} value={item}>
                            {roleLabel(item)}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Outlet scope
                    <select name="outletId">
                      <option value="">Entire property</option>
                      {(roleProperty?.outlets ?? []).map((outlet) => (
                        <option key={outlet.id} value={outlet.id}>
                          {localName(outlet.nameI18n)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button className="team-secondary">Add role</button>
                </form>
              </details>

              <details>
                <summary>Security operations</summary>
                <label className="team-reason">
                  Required operational reason
                  <textarea
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    minLength={8}
                    maxLength={500}
                  />
                </label>
                <div className="team-action-grid">
                  <button
                    onClick={issueReset}
                    disabled={selected.status !== 'active' || mutation.isPending}
                  >
                    Issue password reset
                  </button>
                  <button
                    onClick={() =>
                      mutation.mutate(async () => {
                        await api(`/api/v1/admin/staff/${selected.id}/mfa-reset`, {
                          method: 'POST',
                          body: JSON.stringify({ reason }),
                        });
                        return { message: 'Authenticator reset. Existing sessions were revoked.' };
                      })
                    }
                    disabled={mutation.isPending}
                  >
                    Reset authenticator
                  </button>
                  <button
                    onClick={() =>
                      mutation.mutate(async () => {
                        await api(`/api/v1/admin/staff/${selected.id}/sessions`, {
                          method: 'DELETE',
                          body: JSON.stringify({ reason }),
                        });
                        return { message: 'All staff sessions revoked.' };
                      })
                    }
                    disabled={mutation.isPending}
                  >
                    Revoke sessions
                  </button>
                  {selected.status !== 'active' ? (
                    <button onClick={() => changeStatus('active')}>Restore active access</button>
                  ) : (
                    <button onClick={() => changeStatus('suspended')}>Suspend access</button>
                  )}
                  <button
                    className="danger-link"
                    onClick={() => changeStatus('inactive')}
                    disabled={selected.id === signedIn?.id || selected.status === 'inactive'}
                  >
                    Deactivate staff
                  </button>
                </div>
                <p className="team-operation-note">
                  Suspension revokes sessions immediately. Deactivation also revokes badges and
                  unused credential links. Last-administrator protection is enforced by the API.
                </p>
              </details>
            </>
          ) : (
            <p className="empty-state">Select a staff member to manage their access.</p>
          )}
        </section>
      </div>
    </div>
  );
}

function SecureLinkNotice({ value, dismiss }: { value: SecureLink; dismiss: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <section className="staff-panel secure-link-notice" role="status">
      <div>
        <span className="staff-eyebrow">Shown once · {value.kind}</span>
        <h2>Transfer this secure link now</h2>
        <code>{value.url}</code>
        <p>
          Expires {formatDate(value.expiresAt)}. Do not send it in the same message as any other
          credential.
        </p>
      </div>
      <div>
        <button
          className="team-primary"
          onClick={() => {
            void navigator.clipboard.writeText(value.url).then(() => setCopied(true));
          }}
        >
          {copied ? 'Copied' : 'Copy link'}
        </button>
        <button className="team-secondary" onClick={dismiss}>
          I have transferred it
        </button>
      </div>
    </section>
  );
}

function nullable(value: FormDataEntryValue | null) {
  const text = String(value ?? '').trim();
  return text || null;
}
function localName(value: Record<string, string>) {
  return value.en ?? Object.values(value)[0] ?? 'Outlet';
}
function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}
function roleLabel(value: string) {
  if (value === 'group_admin') return 'Hotel Super Admin';
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}
function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
}
