import { AccessHealth } from './access-health.js';
import { AccessReview, WorkspaceGrants } from './workspace-grants.js';
import { DirectorAccess } from './director-access.js';
import { OversightAccess } from './oversight.js';
import { StaffAssistance } from './assistance.js';
import { InvitationEditor, type InvitationEdit } from './invitation-editor.js';
import { BreakfastPermissions } from './breakfast-permissions.js';
import { InvitationQueue } from './invitation-queue.js';
import { StaffPhoneNumberSchema } from '@hotelqr/contracts';
import { StaffClassificationFields, useStaffDirectoryOptions } from './staff-directory-options.js';
import { BadgeCheck, ShieldCheck, UserRound, Users } from 'lucide-react';
import {
  AccessPage,
  AccessState,
  AccessNotice,
  canLeaveAccess,
  useAccessMutation,
} from './access-ui.js';
import type { OwnerSection } from './navigation-data.js';
import { AdminDialog } from './dialog.js';
import { StaffCardManager } from './staff-cards.js';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState, useRef, type FormEvent } from 'react';
import { ownerApi as api } from '../api.js';
import { ownerIdentity as currentUser } from '../auth.js';

const roles = [
  'front_desk',
  'accountant',
  'stock_keeper',
  'director',
  'hotel_manager',
  'supervisor',
  'security',
  'ceo',
  'cashier',
  'waiter',
  'kitchen',
  'bar',
  'runner',
  'property_admin',
  'group_admin',
] as const;
const statuses = ['invited', 'active', 'suspended', 'inactive'] as const;

interface Property {
  id: string;
  name: string;
  outlets: Array<{ id: string; nameI18n: Record<string, string>; status?: string }>;
}

interface RoleAssignment {
  id: string;
  role: string;
  propertyId: string;
  outletId: string | null;
  property: { id: string; name: string };
}

interface StaffRecord {
  intendedRole?: string;
  id: string;
  propertyId: string | null;
  email: string;
  name: string;
  employeeNumber: string | null;
  phoneNumber: string | null;
  staffDirectoryPropertyId?: string | null;
  jobTitle: string | null;
  department: string | null;
  employmentType: string;
  photoDataUrl: string | null;
  ssoIssuer: string | null;
  status: string;
  invitedAt: string | null;
  managedEmail?: boolean;
  editableInvitation?: boolean;
  revokedInvitationAt?: string | null;
  pendingInvitationExpiresAt?: string | null;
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

function invitationAction(person: StaffRecord) {
  if (!person.invitedAt || !person.propertyId || person.status !== 'invited' || person.activatedAt)
    return null;
  if (person.revokedInvitationAt) return 'reissue';
  return person.editableInvitation ? 'resend' : null;
}

function pendingLink(person: StaffRecord) {
  return (
    !!person.pendingInvitationExpiresAt &&
    Date.parse(person.pendingInvitationExpiresAt) > Date.now()
  );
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

function ScopeDetails({ property, outletId }: { property?: Property; outletId: string | null }) {
  if (!property)
    return <small>{outletId ? 'Assigned outlet unavailable' : 'Entire property'}</small>;
  const outlets = property.outlets.filter((o) => !outletId || o.id === outletId);
  return (
    <div className="team-scope">
      <strong>
        {outletId ? 'Assigned outlet' : 'Entire property · All outlets (' + outlets.length + ')'}
      </strong>
      <div>
        {outlets.map((o) => (
          <span key={o.id}>
            {localName(o.nameI18n)}
            {o.status && o.status !== 'active' ? ' · ' + o.status : ''}
          </span>
        ))}
        {outlets.length === 0 && (
          <small>{outletId ? 'Outlet unavailable · ' + outletId : 'No outlets configured'}</small>
        )}
      </div>
    </div>
  );
}

export function TeamPage({
  initialPropertyId = '',
  navigate,
}: {
  initialPropertyId?: string;
  navigate?: (section: OwnerSection, propertyId?: string) => void;
} = {}) {
  const client = useQueryClient();
  const [detailTab, setDetailTab] = useState('profile'),
    [showProfile, setShowProfile] = useState(false),
    [roleDraft, setRoleDraft] = useState<{
      userId: string;
      original?: RoleAssignment;
      role: string;
      outletId: string;
    } | null>(null);
  const [confirmation, setConfirmation] = useState<{
    title: string;
    operation: () => Promise<{ message: string; warning?: string; link?: SecureLink }>;
  } | null>(null);
  const [invitationEdit, setInvitationEdit] = useState<InvitationEdit<StaffRecord> | null>(null);
  const [resend, setResend] = useState<StaffRecord | null>(null);
  const photoJob = useRef(0);
  const confirmOperation = (
    title: string,
    operation: () => Promise<{ message: string; warning?: string; link?: SecureLink }>,
  ) => setConfirmation({ title, operation });

  const signedIn = currentUser();
  const canGrantGroup = signedIn?.roles.some((role) => role.role === 'group_admin') ?? false;
  const [propertyId, setPropertyId] = useState(initialPropertyId);
  const [rolePropertyId, setRolePropertyId] = useState(initialPropertyId);
  const [status, setStatus] = useState('');
  const [role, setRole] = useState('');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [inviteRole, setInviteRole] = useState('front_desk');
  const [unassigned, setUnassigned] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [inviteDraft, setInviteDraft] = useState<{
    name: string;
    email: string;
    role: string;
  } | null>(null);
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

  useEffect(() => {
    if (!properties.data || !window.location.hash.startsWith('#invite=')) return;
    const params = new URLSearchParams(window.location.hash.slice(1));
    const requestedProperty = new URLSearchParams(window.location.search).get('property');
    const name = params.get('invite')?.trim(),
      email = params.get('email')?.trim();
    const role = roles.find((value) => value === params.get('role'));
    if (
      !requestedProperty ||
      !properties.data.some((p) => p.id === requestedProperty) ||
      !name ||
      name.length > 160 ||
      !email ||
      email.length > 320 ||
      !role ||
      (role === 'group_admin' && !canGrantGroup)
    )
      return;
    if (initialPropertyId !== requestedProperty) return;
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname + window.location.search,
    );
    setPropertyId(requestedProperty);
    setInviteDraft({ name, email, role });
    setInviteRole(role);
    setUnassigned(false);
    setShowInvite(true);
  }, [properties.data, initialPropertyId, canGrantGroup]);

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
  // Review links only open a dialog. Never send on navigation or follow a later invitation.
  useEffect(() => {
    const url = new URL(window.location.href);
    const action = url.searchParams.has('reissue') ? 'reissue' : 'resend';
    const id = url.searchParams.get(action);
    if (
      !id ||
      !canGrantGroup ||
      propertyId !== url.searchParams.get('property') ||
      !directory.data ||
      directory.isFetching
    )
      return;
    const person = directoryItems.find((row) => row.id === id && row.propertyId === propertyId);
    if (!person && directory.hasNextPage && !directory.isFetchNextPageError) {
      void directory.fetchNextPage();
      return;
    }
    const issued = url.searchParams.get('issued');
    url.searchParams.delete(action);
    url.searchParams.delete('issued');
    window.history.replaceState(window.history.state, '', url);
    if (
      person?.invitedAt &&
      String(Date.parse(person.invitedAt)) === issued &&
      invitationAction(person) === action
    ) {
      setSelectedId(person.id);
      setResend(person);
    } else {
      setError(
        'This invitation is no longer current. Check the staff record before sending a new link.',
      );
    }
  }, [canGrantGroup, propertyId, directory, directoryItems]);
  const selected = directoryItems.find((item) => item.id === selectedId) ?? null;
  const portrait = photo === undefined ? selected?.photoDataUrl : photo;
  const selectedProperty = properties.data?.find((property) => property.id === propertyId);
  const roleProperty = properties.data?.find((property) => property.id === rolePropertyId);

  const directoryProperty =
    showProfile && selected
      ? (selected.propertyId ??
        selected.staffDirectoryPropertyId ??
        selected.roleAssignments[0]?.propertyId ??
        propertyId)
      : propertyId;
  const options = useStaffDirectoryOptions(directoryProperty);
  const sessions = useQuery({
    queryKey: ['managed-staff-sessions', selectedId],
    // Unactivated invitations have no sessions. Avoid refetching a deleted staff ID.
    queryFn: () =>
      selected?.status === 'invited'
        ? Promise.resolve([])
        : api<StaffSession[]>(`/api/v1/admin/staff/${selectedId}/sessions`),
    enabled: Boolean(selected),
  });

  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['staff-directory-management'] }),
      client.invalidateQueries({ queryKey: ['managed-staff-sessions'] }),
      client.invalidateQueries({ queryKey: ['staff-directory-options'] }),
      client.invalidateQueries({ queryKey: ['admin-users-for-badges'] }),
    ]);
  };
  const mutation = useAccessMutation(
    (operation: () => Promise<{ message: string; warning?: string; link?: SecureLink }>) =>
      operation(),
    async (result) => {
      setError(result.warning ?? '');
      setNotice(result.message);
      if (result.link) setSecureLink(result.link);
      await refresh();
    },
  );
  useEffect(() => {
    if (mutation.error) setError(mutation.error.message);
  }, [mutation.error]);

  async function changeInvitation(person: StaffRecord, newEmail: string | null) {
    if (person.status === 'active') {
      if (!newEmail) throw new Error('Enter a new sign-in email.');
      await api('/api/v1/admin/staff/' + person.id + '/email', {
        method: 'PATCH',
        body: JSON.stringify({
          propertyId:
            person.propertyId ??
            person.staffDirectoryPropertyId ??
            person.roleAssignments[0]?.propertyId,
          email: person.email,
          newEmail,
          updatedAt: person.updatedAt,
        }),
      });
      setSecureLink(null);
      return {
        message: 'Sign-in email changed to ' + newEmail + '. Previous sessions have ended.',
      };
    }
    if (newEmail !== null) return resendInvitation(person, newEmail);
    await api('/api/v1/admin/staff/' + person.id + '/invitations/delete', {
      method: 'POST',
      body: JSON.stringify({
        propertyId: person.propertyId,
        email: person.email,
        invitedAt: person.invitedAt,
      }),
    });
    setSecureLink(null);
    return { message: 'Invitation deleted for ' + person.email + '.' };
  }

  async function resendInvitation(person: StaffRecord, newEmail?: string) {
    const result = await api<{ delivery: string; expiresAt: string }>(
      '/api/v1/admin/staff/' +
        person.id +
        '/invitations/' +
        (newEmail ? 'correct' : person.revokedInvitationAt ? 'reissue' : 'resend'),
      {
        method: 'POST',
        body: JSON.stringify({
          propertyId: person.propertyId,
          email: person.email,
          newEmail,
          invitedAt: person.invitedAt,
        }),
      },
    );
    setSecureLink(null);
    if (result.delivery === 'email_accepted') {
      return {
        message:
          'The email provider accepted the new invitation for ' +
          (newEmail ?? person.email) +
          '. The link expires ' +
          formatDate(result.expiresAt) +
          '.',
      };
    }
    return {
      message: '',
      warning:
        (newEmail ? 'Email updated to ' + newEmail + '. ' : '') +
        (result.delivery === 'email_unconfirmed'
          ? 'Email acceptance is unconfirmed.'
          : 'The invitation email was not sent.') +
        ' The previous link has been cancelled. Check Notification Settings before trying again.',
    };
  }

  const invite = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    mutation.run(async () => {
      const email = String(form.get('email') ?? '')
        .trim()
        .toLowerCase();
      const response = await api<{
        activationUrl: string;
        expiresAt: string;
        delivery: 'email_accepted' | 'email_failed' | 'email_unconfirmed' | 'email_unavailable';
      }>('/api/v1/admin/staff/invitations?createOnly=true', {
        method: 'POST',
        body: JSON.stringify({
          email,
          name: String(form.get('name') ?? ''),
          employeeNumber: nullable(form.get('employeeNumber')),
          jobTitle: nullable(form.get('jobTitle')),
          department: nullable(form.get('department')),
          employmentType: String(form.get('employmentType') ?? 'employee'),
          propertyId: String(form.get('propertyId') ?? ''),
          role: String(form.get('role') ?? ''),
          outletId: nullable(form.get('outletId')),
        }),
      });
      setShowInvite(false);
      if (response.delivery === 'email_accepted') {
        setSecureLink(null);
        return { message: 'Invitation email accepted by the provider for ' + email + '.' };
      }
      return {
        message: '',
        warning:
          response.delivery === 'email_unavailable'
            ? 'Invitation created. Enable and test this property’s email channel in Notification Settings, or share the link below privately.'
            : response.delivery === 'email_unconfirmed'
              ? 'Invitation created. The email provider did not confirm acceptance. Check Delivery History or share the link below privately.'
              : 'Invitation created, but the email was not sent. Check Delivery History or share the link below privately.',
        link: { kind: 'invitation', url: response.activationUrl, expiresAt: response.expiresAt },
      };
    });
  };

  const updateProfile = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected) return;
    const form = new FormData(event.currentTarget);
    mutation.run(async () => {
      const rawPhone = nullable(form.get('phoneNumber'));
      const parsedPhone = rawPhone ? StaffPhoneNumberSchema.safeParse(rawPhone) : undefined;
      if (parsedPhone && !parsedPhone.success)
        throw new Error(parsedPhone.error.issues[0]?.message);
      const phoneNumber = parsedPhone?.data ?? null;
      await api(`/api/v1/admin/staff/${selected.id}/profile`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: String(form.get('name') ?? ''),
          ...(phoneNumber !== (selected.phoneNumber ?? null) ? { phoneNumber } : {}),
          employeeNumber: nullable(form.get('employeeNumber')),
          jobTitle: nullable(form.get('jobTitle')),
          department: nullable(form.get('department')),
          employmentType: String(form.get('employmentType') ?? 'employee'),
          ...(photo !== undefined ? { photoDataUrl: photo } : {}),
        }),
      });
      setShowProfile(false);
      setPhoto(undefined);
      return { message: 'Staff profile updated.' };
    });
  };

  const openRole = (user: StaffRecord, original?: RoleAssignment) => {
    setError('');
    setRolePropertyId(original?.propertyId ?? propertyId);
    setRoleDraft({
      userId: user.id,
      original,
      role: original?.role ?? user.intendedRole ?? 'front_desk',
      outletId:
        (original?.role ?? user.intendedRole) === 'front_desk'
          ? ''
          : (original?.outletId ?? (user.intendedRole ? 'choose' : '')),
    });
  };
  const saveRole = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || !roleDraft || roleDraft.userId !== selected.id || !roleProperty) return;
    const { role, outletId, original } = roleDraft;
    if (outletId === 'choose') return;
    const path = '/api/v1/admin/users/' + selected.id + '/roles';
    mutation.run(async () => {
      await api(original ? path + '/' + original.id : path, {
        method: original ? 'PATCH' : 'POST',
        body: JSON.stringify({
          propertyId: roleProperty.id,
          role,
          ...(original
            ? {
                outletId: outletId || null,
                expected: { role: original.role, outletId: original.outletId },
              }
            : { outletId: outletId || undefined, scope: outletId ? 'outlet' : 'property' }),
        }),
      });
      setRoleDraft(null);
      return {
        message: original
          ? 'Role and scope updated. The staff member must sign in again.'
          : 'Role assignment added.',
      };
    });
  };

  const changeStatus = (next: 'active' | 'suspended' | 'inactive') => {
    if (!selected || reason.trim().length < 8) {
      setError('Record a reason of at least eight characters.');
      return;
    }
    confirmOperation(
      next === 'active'
        ? 'Restore active access'
        : next === 'suspended'
          ? 'Suspend staff access'
          : 'Deactivate staff',
      async () => {
        await api(`/api/v1/admin/staff/${selected.id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: next, reason: reason.trim() }),
        });
        return { message: `Staff access changed to ${next}.` };
      },
    );
  };

  const issueReset = () => {
    if (!selected || reason.trim().length < 8) return;
    confirmOperation('Email password reset and revoke existing sessions', async () => {
      const response = await api<{
        resetUrl?: string;
        expiresAt: string;
        delivery: 'email_accepted' | 'email_unavailable' | 'email_failed' | 'email_unconfirmed';
      }>(`/api/v1/admin/staff/${selected.id}/password-reset`, {
        method: 'POST',
        body: JSON.stringify({ reason: reason.trim() }),
      });
      const expiry = new Date(response.expiresAt).toLocaleString();
      if (response.delivery === 'email_accepted') {
        setSecureLink(null);
        return {
          message:
            'Email provider accepted the password reset for ' +
            selected.email +
            '. The link expires ' +
            expiry +
            '. Existing sessions were revoked.',
        };
      }
      if (!response.resetUrl)
        throw new Error('Check Delivery History before issuing another password reset.');
      const detail =
        response.delivery === 'email_unavailable'
          ? 'Enable and verify the hotel email channel in Notification Settings.'
          : response.delivery === 'email_unconfirmed'
            ? 'The provider did not confirm acceptance. Check Delivery History first.'
            : 'The reset email was not sent. Check Delivery History.';
      return {
        message:
          'Existing sessions were revoked. ' + detail + ' You can share the link below privately.',
        link: { kind: 'password reset', url: response.resetUrl, expiresAt: response.expiresAt },
      };
    });
  };

  return (
    <AccessPage
      title="Staff team"
      description="Invite, organise and manage staff identities, roles, credentials and access throughout the hotel."
      section="access/staff"
      navigate={
        navigate &&
        ((section) =>
          navigate(
            section,
            section === 'access/departments' || section === 'access/job-titles'
              ? propertyId
              : undefined,
          ))
      }
    >
      <div className="access-toolbar">
        <div>
          <h2>Staff Management</h2>
          {navigate && (
            <button type="button" onClick={() => navigate('access/live-test', propertyId)}>
              LIVE TEST Accounts
            </button>
          )}
          <p>Select a staff member in the directory, then choose a tab under their name.</p>
        </div>
        <button
          type="button"
          disabled={mutation.isPending}
          onClick={() => {
            setError('');
            mutation.reset();
            setInviteDraft(null);
            setInviteRole('front_desk');
            setUnassigned(false);
            setShowInvite(true);
          }}
        >
          Invite staff member
        </button>
      </div>

      <details className="staff-action-guide">
        <summary>How to change staff access and manage accounts</summary>
        <ol>
          <li>
            <strong>Check the person and property.</strong> Use Profile to update staff details.
            Changing a job title does not change permissions.
          </li>
          <li>
            <strong>Change access.</strong> Open Roles &amp; scope and choose Edit beside the
            current role. Select the role and outlet, or Entire property for all outlets. Choose
            Save changes. Use Assign role only to keep the current role and add another.
          </li>
          <li>
            <strong>Verify the change.</strong> Complete MFA when prompted. Review the saved role
            and scope, then ask the staff member to sign in again.
          </li>
        </ol>
        <p>
          <strong>Other actions</strong> · Use Security to reset an authenticator, revoke sessions
          or suspend access. Enter a reason of at least 8 characters and check the name before
          confirming. Use ID cards to manage staff cards. To add a new person, choose Invite staff
          member.
        </p>
      </details>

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

      {selectedProperty &&
        signedIn?.roles.some(
          (r) => r.role === 'group_admin' && r.propertyId === propertyId && !r.outletId,
        ) && (
          <AccessHealth
            key={'health-' + propertyId}
            propertyId={propertyId}
            openStaff={(name) => {
              if (canLeaveAccess()) {
                setStatus('');
                setRole('');
                setSearch(name);
                document.querySelector('.team-filters')?.scrollIntoView({ block: 'start' });
              }
            }}
          />
        )}
      {selectedProperty && (
        <InvitationQueue
          key={selectedProperty.id}
          propertyId={selectedProperty.id}
          propertyName={selectedProperty.name}
          refresh={refresh}
        />
      )}
      {showInvite ? (
        <AdminDialog
          title="Invite staff member"
          drawer
          busy={mutation.isPending}
          close={() => setShowInvite(false)}
        >
          <form className="staff-invite" onSubmit={invite}>
            <p className="staff-invite__hint">
              We’ll email a one-time activation link to the staff member’s work address.
            </p>
            <fieldset>
              <legend>Staff details</legend>
              <div className="staff-invite__fields">
                <label>
                  Full name
                  <input name="name" required maxLength={160} defaultValue={inviteDraft?.name} />
                </label>
                <label>
                  Work email
                  <input
                    name="email"
                    type="email"
                    required
                    maxLength={320}
                    defaultValue={inviteDraft?.email}
                  />
                </label>
                <label>
                  Employee number
                  <input name="employeeNumber" maxLength={80} />
                </label>
                <StaffClassificationFields key={propertyId} options={options.data} />
                {options.isError && (
                  <p role="alert">
                    Department and job title choices could not load.{' '}
                    <button type="button" onClick={() => void options.refetch()}>
                      Retry
                    </button>
                  </p>
                )}
                <label>
                  Employment type
                  <select
                    aria-label="Employment type"
                    name="employmentType"
                    defaultValue="employee"
                  >
                    <option value="employee">Employee</option>
                    <option value="contractor">Contractor</option>
                    <option value="temporary">Temporary</option>
                    <option value="agency">Agency</option>
                  </select>
                </label>
              </div>
            </fieldset>
            <fieldset>
              <legend>Access assignment</legend>
              <div className="staff-invite__fields">
                <label>
                  Property
                  <select
                    name="propertyId"
                    value={propertyId}
                    disabled={mutation.isPending}
                    onChange={(event) => {
                      if (canLeaveAccess()) setPropertyId(event.target.value);
                    }}
                  >
                    {(properties.data ?? []).map((property) => (
                      <option key={property.id} value={property.id}>
                        {property.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {unassigned ? 'Intended role' : 'Initial role'}
                  <select
                    name="role"
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.currentTarget.value)}
                  >
                    {roles
                      .filter(
                        (item) =>
                          !['group_admin', 'hotel_manager', 'ceo'].includes(item) || canGrantGroup,
                      )
                      .map((item) => (
                        <option key={item} value={item}>
                          {roleLabel(item)}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  {inviteRole === 'front_desk' ? 'Reception access' : 'Outlet scope'}
                  <select
                    key={propertyId + ':' + (inviteRole === 'front_desk')}
                    name="outletId"
                    aria-label="Outlet scope"
                    defaultValue={unassigned ? 'unassigned' : ''}
                    onChange={(e) => setUnassigned(e.target.value === 'unassigned')}
                  >
                    <option value="unassigned">Unassigned · no outlet access</option>
                    <option value="">Entire property</option>
                    {inviteRole !== 'front_desk' &&
                      (selectedProperty?.outlets ?? []).map((outlet) => (
                        <option key={outlet.id} value={outlet.id}>
                          {localName(outlet.nameI18n)}
                        </option>
                      ))}
                  </select>
                </label>
              </div>
            </fieldset>
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            {unassigned && (
              <p role="status">
                They can activate their account, but cannot sign in until you grant access under
                Roles &amp; scope. The intended role grants no permissions.
              </p>
            )}
            <div className="staff-invite__actions">
              <button
                type="submit"
                className="team-primary"
                disabled={
                  mutation.isPending || !selectedProperty || !options.data || options.isError
                }
              >
                Create secure invitation
              </button>
            </div>
          </form>
        </AdminDialog>
      ) : null}

      <AccessState error={properties.error} retry={() => void properties.refetch()} />
      <section className="team-summary" aria-label="Staff access summary">
        {statuses.map((item) => (
          <button
            key={item}
            className={status === item ? 'is-active' : ''}
            aria-pressed={status === item}
            disabled={mutation.isPending}
            onClick={() => {
              if (canLeaveAccess()) setStatus(status === item ? '' : item);
            }}
          >
            <strong>
              {directory.data
                ? (directoryTotals[item] ?? 0)
                : directory.isError
                  ? 'Unavailable'
                  : '…'}
            </strong>
            <span>{item}</span>
          </button>
        ))}
      </section>

      <section className="staff-panel team-filters">
        <label>
          Property
          <select
            value={propertyId}
            disabled={mutation.isPending}
            onChange={(event) => {
              if (canLeaveAccess()) setPropertyId(event.target.value);
            }}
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
          <select
            value={role}
            disabled={mutation.isPending}
            onChange={(event) => {
              if (canLeaveAccess()) setRole(event.target.value);
            }}
          >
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
            disabled={mutation.isPending}
            onChange={(event) => {
              if (canLeaveAccess()) setSearch(event.target.value);
            }}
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
          <AccessState
            loading={directory.isPending}
            error={directory.error}
            retry={() => void directory.refetch()}
          />
          {directoryItems.map((member) => (
            <button
              key={member.id}
              className={selectedId === member.id ? 'is-selected' : ''}
              disabled={mutation.isPending}
              aria-pressed={selectedId === member.id}
              onClick={() => {
                if (canLeaveAccess()) {
                  setSelectedId(member.id);
                  setError('');
                  setNotice('');
                }
              }}
            >
              <span className="team-avatar" aria-hidden="true">
                {initials(member.name)}
              </span>
              <span>
                <strong>{member.name}</strong>
                <small>{member.jobTitle || member.email}</small>
                <em>
                  {member.intendedRole
                    ? 'Unassigned · ' + roleLabel(member.intendedRole)
                    : member.department || member.property?.name}
                </em>
              </span>
              <span className={`team-status team-status--${member.status}`}>{member.status}</span>
            </button>
          ))}
          {!directory.isPending && !directory.isError && !directoryItems.length ? (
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

        <section className="staff-panel team-detail" key={selected?.id ?? 'empty'}>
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
              {canGrantGroup &&
                selected.status === 'active' &&
                selected.id !== signedIn?.id &&
                !selected.roleAssignments.some((r) => r.role === 'group_admin') &&
                selected.roleAssignments.some((r) => r.propertyId === propertyId) && (
                  <StaffAssistance
                    name={selected.name}
                    propertyId={propertyId}
                    staffId={selected.id}
                  />
                )}
              {canGrantGroup &&
                selected.status === 'active' &&
                (selected.managedEmail ? (
                  <p>Sign-in email managed by the identity provider.</p>
                ) : (
                  <button
                    type="button"
                    className="policy-secondary"
                    disabled={mutation.isPending}
                    onClick={() => {
                      setError('');
                      setInvitationEdit({ person: selected, action: 'correct' });
                    }}
                  >
                    Change sign-in email
                  </button>
                ))}
              {canGrantGroup && selected.editableInvitation && (
                <div className="team-pending-invitation">
                  <div>
                    {selected.revokedInvitationAt ? (
                      <>
                        <strong>Invitation revoked</strong>
                        <div>Revoked {formatDate(selected.revokedInvitationAt)}</div>
                      </>
                    ) : (
                      <>
                        <strong>
                          {pendingLink(selected) ? 'Awaiting activation' : 'Invitation expired'}
                        </strong>
                        {pendingLink(selected) && selected.pendingInvitationExpiresAt && (
                          <div>Link expires {formatDate(selected.pendingInvitationExpiresAt)}</div>
                        )}
                      </>
                    )}
                  </div>
                  <div className="invitation-actions">
                    <button
                      type="button"
                      className="policy-secondary"
                      disabled={mutation.isPending}
                      onClick={() => {
                        setError('');
                        setInvitationEdit({ person: selected, action: 'correct' });
                      }}
                    >
                      Change email
                    </button>
                    {invitationAction(selected) && (
                      <button
                        type="button"
                        className="team-primary"
                        disabled={mutation.isPending}
                        onClick={() => {
                          setError('');
                          setNotice('');
                          setResend(selected);
                        }}
                      >
                        {selected.revokedInvitationAt ? 'Reissue invitation' : 'Resend invitation'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="policy-secondary invitation-remove"
                      disabled={mutation.isPending}
                      onClick={() => {
                        setError('');
                        setInvitationEdit({ person: selected, action: 'delete' });
                      }}
                    >
                      Delete invitation
                    </button>
                  </div>
                </div>
              )}
              <div className="team-security-facts">
                <span>
                  <strong>{selected._count.passkeys}</strong> passkeys
                </span>
                <span>
                  <strong>{selected._count.badges}</strong> badges
                </span>
                <span>
                  <strong>
                    {sessions.data?.length ?? (sessions.isError ? 'Unavailable' : '…')}
                  </strong>{' '}
                  sessions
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

              <div className="access-person-tabs" aria-label="Selected staff sections">
                {[
                  ['profile', 'Profile', UserRound],
                  ['roles', 'Roles & scope', Users],
                  ['security', 'Security', ShieldCheck],
                  ['cards', 'ID cards', BadgeCheck],
                ].map(([id, label, Icon]) => (
                  <button
                    key={id as string}
                    type="button"
                    aria-pressed={detailTab === id}
                    disabled={mutation.isPending}
                    onClick={() => {
                      if (canLeaveAccess()) setDetailTab(id as string);
                    }}
                  >
                    {typeof Icon !== 'string' && <Icon aria-hidden="true" />}
                    {label as string}
                  </button>
                ))}
              </div>
              <div hidden={detailTab !== 'cards'}>
                {' '}
                <StaffCardManager
                  email={selected.email}
                  userId={selected.id}
                  propertyId={selected.propertyId ?? propertyId}
                  name={selected.name}
                  status={selected.status}
                />
              </div>
              <section hidden={detailTab !== 'profile'} className="access-person-panel">
                <h3>Staff profile</h3>
                <dl className="access-detail-values">
                  {[
                    ['Full name', selected.name],
                    ['Phone number', selected.phoneNumber],
                    ['Employee number', selected.employeeNumber],
                    ['Job title', selected.jobTitle],
                    ['Department', selected.department],
                    ['Employment type', selected.employmentType],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value ?? 'Not recorded'}</dd>
                    </div>
                  ))}
                </dl>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setPhoto(undefined);
                    setShowProfile(true);
                  }}
                >
                  Edit staff profile
                </button>
              </section>
              <section hidden={detailTab !== 'roles'} className="access-person-panel">
                <h3>Roles & scope</h3>
                <p className="staff-role-hint">
                  {canGrantGroup
                    ? 'Choose Edit to replace a role or change its outlets. Assign role adds another role.'
                    : 'A Super Admin can edit an existing role or change its outlets.'}
                </p>
                {canGrantGroup &&
                  detailTab === 'roles' &&
                  propertyId &&
                  selected.roleAssignments.some((r) => r.propertyId === propertyId) && (
                    <AccessReview
                      key={propertyId + selected.id}
                      propertyId={propertyId}
                      userId={selected.id}
                    />
                  )}{' '}
                {selected.roleAssignments.some((r) => r.role === 'director') ? (
                  <section className="access-notice">
                    <strong>Director · Reporting</strong>
                    <p>
                      God View, Transaction Centre and Tax &amp; Compliance are available for the
                      assigned outlets or property. Directors can print and export reports. No
                      sales, shifts or approvals are required.
                    </p>
                    <p>
                      Edit the scope below or add another Director assignment to include another
                      outlet.
                    </p>
                    {canGrantGroup &&
                      detailTab === 'roles' &&
                      propertyId &&
                      selected.roleAssignments.some(
                        (r) => r.role === 'director' && r.propertyId === propertyId,
                      ) && (
                        <DirectorAccess
                          key={propertyId + selected.id}
                          property={propertyId}
                          user={selected.id}
                        />
                      )}
                  </section>
                ) : (
                  detailTab === 'roles' &&
                  canGrantGroup &&
                  propertyId &&
                  selected.id !== signedIn?.id && (
                    <OversightAccess
                      key={propertyId + selected.id}
                      property={propertyId}
                      user={selected.id}
                    />
                  )
                )}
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
                        mutation.run(async () => {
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
                {selected.intendedRole && (
                  <p>
                    Unassigned · No outlet access. Add a role and select an outlet to grant access.
                    Intended role: {roleLabel(selected.intendedRole)}.
                  </p>
                )}
                <ul className="team-role-list">
                  {selected.roleAssignments.map((assignment) => (
                    <li key={assignment.id}>
                      <div className="team-role-info">
                        <div>
                          <strong>{roleLabel(assignment.role)}</strong>
                          <small>{assignment.property.name}</small>
                        </div>
                        {assignment.role === 'front_desk' ? (
                          <small>
                            {assignment.outletId
                              ? 'Outlet-only assignment · Reception unavailable'
                              : 'Property-wide Reception · No outlet orders'}
                          </small>
                        ) : (
                          <ScopeDetails
                            property={properties.data?.find((p) => p.id === assignment.propertyId)}
                            outletId={assignment.outletId}
                          />
                        )}
                      </div>
                      <div className="team-role-actions">
                        <button
                          type="button"
                          className="team-secondary"
                          aria-label={'Edit ' + roleLabel(assignment.role) + ' role and scope'}
                          disabled={mutation.isPending || !canGrantGroup}
                          onClick={() => openRole(selected, assignment)}
                        >
                          Edit
                        </button>
                        <button
                          className="danger-link"
                          disabled={
                            mutation.isPending ||
                            (assignment.role === 'group_admin' && !canGrantGroup)
                          }
                          onClick={() =>
                            confirmOperation(
                              'Remove ' +
                                roleLabel(assignment.role) +
                                ' from ' +
                                selected.name +
                                '?',
                              async () => {
                                await api(
                                  `/api/v1/admin/users/${selected.id}/roles/${assignment.id}`,
                                  {
                                    method: 'DELETE',
                                  },
                                );
                                return { message: 'Role assignment removed.' };
                              },
                            )
                          }
                        >
                          Remove
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={() => openRole(selected)}>
                  Assign role
                </button>
                {canGrantGroup &&
                  !selected.roleAssignments.some((r) => r.role === 'director') &&
                  detailTab === 'roles' &&
                  selectedProperty &&
                  (selected.roleAssignments.some((r) => r.propertyId === propertyId) ? (
                    <>
                      {signedIn?.id !== selected.id &&
                        !selected.roleAssignments.some((r) => r.role === 'group_admin') && (
                          <WorkspaceGrants
                            key={
                              selected.id + propertyId + JSON.stringify(selected.roleAssignments)
                            }
                            userId={selected.id}
                            propertyId={propertyId}
                          />
                        )}
                      <BreakfastPermissions
                        key={selected.id + propertyId + JSON.stringify(selected.roleAssignments)}
                        id={selected.id}
                        name={selected.name}
                        propertyId={propertyId}
                        hotel={selectedProperty.name}
                      />
                    </>
                  ) : (
                    <p>Assign a staff role at this property to configure breakfast permissions.</p>
                  ))}
              </section>
              <div hidden={detailTab !== 'security'} className="access-person-panel">
                <section>
                  <h3>Security operations</h3>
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
                      disabled={
                        selected.status !== 'active' ||
                        mutation.isPending ||
                        reason.trim().length < 8
                      }
                    >
                      Email password reset
                    </button>
                    <button
                      onClick={() =>
                        confirmOperation('Reset staff authenticator', async () => {
                          await api(`/api/v1/admin/staff/${selected.id}/mfa-reset`, {
                            method: 'POST',
                            body: JSON.stringify({ reason }),
                          });
                          return {
                            message: 'Authenticator reset. Existing sessions were revoked.',
                          };
                        })
                      }
                      disabled={mutation.isPending || reason.trim().length < 8}
                    >
                      Reset authenticator
                    </button>
                    <button
                      onClick={() =>
                        confirmOperation('Revoke staff sessions', async () => {
                          await api(`/api/v1/admin/staff/${selected.id}/sessions`, {
                            method: 'DELETE',
                            body: JSON.stringify({ reason }),
                          });
                          return { message: 'All staff sessions revoked.' };
                        })
                      }
                      disabled={mutation.isPending || reason.trim().length < 8}
                    >
                      Revoke sessions
                    </button>
                    {selected.status !== 'active' ? (
                      <button
                        disabled={mutation.isPending || reason.trim().length < 8}
                        onClick={() => changeStatus('active')}
                      >
                        Restore active access
                      </button>
                    ) : (
                      <button
                        disabled={mutation.isPending || reason.trim().length < 8}
                        onClick={() => changeStatus('suspended')}
                      >
                        Suspend access
                      </button>
                    )}
                    <button
                      className="danger-link"
                      onClick={() => changeStatus('inactive')}
                      disabled={
                        mutation.isPending ||
                        reason.trim().length < 8 ||
                        selected.id === signedIn?.id ||
                        selected.status === 'inactive'
                      }
                    >
                      Deactivate staff
                    </button>
                  </div>
                  <p className="team-operation-note">
                    Suspension revokes sessions immediately. Deactivation also revokes badges and
                    unused credential links. Last-administrator protection is enforced by the API.
                  </p>
                </section>
                <h3>Staff sessions</h3>
                <AccessState
                  loading={sessions.isPending}
                  error={sessions.error}
                  retry={() => void sessions.refetch()}
                />
                {sessions.data?.map((session) => (
                  <div key={session.id} className="access-session-line">
                    <strong>Session {session.familyId.slice(0, 8)}</strong>
                    <p>
                      Started {formatDate(session.createdAt)} · Expires{' '}
                      {formatDate(session.expiresAt)}
                      {session.mfaAt ? ' · MFA verified' : ''}
                    </p>
                  </div>
                ))}
                {sessions.data?.length === 0 && <p>No active sessions returned.</p>}
              </div>
              {showProfile && (
                <AdminDialog
                  title={`Edit profile · ${selected.name}`}
                  dirty={photo !== undefined ? true : undefined}
                  drawer
                  busy={mutation.isPending}
                  close={() => {
                    photoJob.current++;
                    setShowProfile(false);
                    setPhoto(undefined);
                  }}
                >
                  <div className="access-dialog-body">
                    {' '}
                    <form className="team-form-grid" key={selected.id} onSubmit={updateProfile}>
                      <fieldset
                        className="access-editor-fields span-2"
                        disabled={mutation.isPending}
                      >
                        <legend className="policy-sr-only">Staff profile</legend>
                        <div className="access-field-grid">
                          <label>
                            Full name
                            <input name="name" defaultValue={selected.name} required />
                          </label>
                          <label>
                            Phone number
                            <input
                              name="phoneNumber"
                              type="tel"
                              maxLength={40}
                              defaultValue={selected.phoneNumber ?? ''}
                            />
                          </label>
                          <label>
                            Employee number
                            <input
                              name="employeeNumber"
                              defaultValue={selected.employeeNumber ?? ''}
                            />
                          </label>
                          {options.data ? (
                            <StaffClassificationFields
                              options={options.data}
                              department={selected.department}
                              jobTitle={selected.jobTitle}
                            />
                          ) : (
                            <p role="status">
                              {options.isError
                                ? 'Department and job title choices could not load.'
                                : 'Loading department and job title choices…'}{' '}
                              {options.isError && (
                                <button type="button" onClick={() => void options.refetch()}>
                                  Retry
                                </button>
                              )}
                            </p>
                          )}
                          <label>
                            Employment type
                            <select
                              aria-label="Employment type"
                              name="employmentType"
                              defaultValue={selected.employmentType}
                            >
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
                                  const job = ++photoJob.current;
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
                                  if (job !== photoJob.current) return;
                                  setPhoto(canvas.toDataURL('image/jpeg', 0.8));
                                  setError('');
                                } catch {
                                  setError('Choose a valid JPEG or PNG photo');
                                }
                              }}
                            />
                          </label>
                          {portrait && (
                            <img
                              className="staff-portrait"
                              src={portrait}
                              alt={`${selected.name} portrait`}
                            />
                          )}
                        </div>
                        <div className="staff-profile-actions">
                          <button
                            type="button"
                            className="team-secondary"
                            disabled={!portrait}
                            onClick={() => {
                              photoJob.current++;
                              setPhoto(null);
                            }}
                          >
                            Remove portrait
                          </button>
                          <button
                            type="submit"
                            disabled={mutation.isPending || !options.data || options.isError}
                          >
                            Save profile
                          </button>
                        </div>
                      </fieldset>
                    </form>
                    <AccessNotice error={error} />
                  </div>
                </AdminDialog>
              )}
              {roleDraft && roleDraft.userId === selected.id && (
                <AdminDialog
                  title={
                    (roleDraft.original ? 'Edit role & scope' : 'Assign role') +
                    ' · ' +
                    selected.name
                  }
                  drawer
                  busy={mutation.isPending}
                  close={() => setRoleDraft(null)}
                >
                  <div className="access-dialog-body">
                    <form className="access-form" onSubmit={saveRole}>
                      <fieldset className="access-editor-fields" disabled={mutation.isPending}>
                        <legend className="policy-sr-only">Role assignment</legend>
                        {roleDraft.original && (
                          <section className="team-scope-preview">
                            <strong>Current access · {roleLabel(roleDraft.original.role)}</strong>
                            <ScopeDetails
                              property={roleProperty}
                              outletId={roleDraft.original.outletId}
                            />
                          </section>
                        )}
                        <label>
                          Property
                          <select
                            name="propertyId"
                            value={rolePropertyId}
                            disabled={!!roleDraft.original}
                            onChange={(event) => {
                              setRolePropertyId(event.currentTarget.value);
                              setRoleDraft({
                                ...roleDraft,
                                outletId:
                                  selected.intendedRole &&
                                  !['group_admin', 'front_desk'].includes(roleDraft.role)
                                    ? 'choose'
                                    : '',
                              });
                            }}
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
                          <select
                            name="role"
                            aria-label="Role"
                            value={roleDraft.role}
                            onChange={(event) => {
                              const role = event.currentTarget.value;
                              setRoleDraft({
                                ...roleDraft,
                                role,
                                outletId: ['group_admin', 'front_desk'].includes(role)
                                  ? ''
                                  : roleDraft.outletId,
                              });
                            }}
                          >
                            {roles
                              .filter(
                                (item) =>
                                  !['group_admin', 'hotel_manager', 'ceo'].includes(item) ||
                                  canGrantGroup,
                              )
                              .map((item) => (
                                <option key={item} value={item}>
                                  {roleLabel(item)}
                                </option>
                              ))}
                          </select>
                        </label>
                        <label>
                          Outlet scope
                          <select
                            name="outletId"
                            aria-label="Outlet scope"
                            value={roleDraft.outletId}
                            disabled={['group_admin', 'front_desk'].includes(roleDraft.role)}
                            onChange={(event) =>
                              setRoleDraft({ ...roleDraft, outletId: event.currentTarget.value })
                            }
                          >
                            {roleDraft.outletId === 'choose' && (
                              <option value="choose" disabled>
                                Select outlet scope
                              </option>
                            )}
                            <option value="">Entire property</option>
                            {roleDraft.outletId &&
                              roleDraft.outletId !== 'choose' &&
                              !roleProperty?.outlets.some((o) => o.id === roleDraft.outletId) && (
                                <option disabled value={roleDraft.outletId}>
                                  Outlet unavailable
                                </option>
                              )}
                            {(roleProperty?.outlets ?? []).map((outlet) => (
                              <option key={outlet.id} value={outlet.id}>
                                {localName(outlet.nameI18n)}
                              </option>
                            ))}
                          </select>
                        </label>
                        {roleDraft.role === 'director' && (
                          <p>
                            Reporting with optional privileges. Select one outlet or the entire
                            property. To switch an existing employee, edit their current role and
                            remove other operational roles first.
                          </p>
                        )}
                        {roleDraft.role === 'front_desk' ? (
                          <p>
                            Property-wide Reception. Outlet orders and cashier tools are unavailable
                            to this account.
                          </p>
                        ) : (
                          roleDraft.outletId !== 'choose' && (
                            <section aria-live="polite" className="team-scope-preview">
                              <strong>New access · {roleLabel(roleDraft.role)}</strong>
                              <ScopeDetails
                                property={roleProperty}
                                outletId={roleDraft.outletId || null}
                              />
                              {!roleDraft.outletId && (
                                <small>Includes future outlets at this property.</small>
                              )}
                            </section>
                          )
                        )}
                        <small>
                          Other assignments will stay in place. Saving a change signs this staff
                          member out on all devices.
                        </small>
                        <button
                          disabled={
                            !roleProperty ||
                            (!!roleDraft.outletId &&
                              !roleProperty.outlets.some((o) => o.id === roleDraft.outletId)) ||
                            (roleDraft.original?.role === roleDraft.role &&
                              (roleDraft.original.outletId ?? '') === roleDraft.outletId)
                          }
                        >
                          {roleDraft.original ? 'Save changes' : 'Add role'}
                        </button>
                      </fieldset>
                    </form>
                    <AccessNotice error={error} />
                  </div>
                </AdminDialog>
              )}
            </>
          ) : (
            <p className="empty-state">Select a staff member to manage their access.</p>
          )}
        </section>
      </div>
      {invitationEdit && (
        <InvitationEditor
          edit={invitationEdit}
          active={invitationEdit.person.status === 'active'}
          busy={mutation.isPending}
          error={error}
          close={() => setInvitationEdit(null)}
          submit={async (newEmail) => {
            if (await mutation.run(() => changeInvitation(invitationEdit.person, newEmail)))
              setInvitationEdit(null);
          }}
        />
      )}
      {resend && (
        <AdminDialog
          title={resend.revokedInvitationAt ? 'Reissue invitation' : 'Resend invitation'}
          busy={mutation.isPending}
          close={() => setResend(null)}
        >
          <div className="access-dialog-body team-resend-dialog">
            <p>
              Send a new activation link to <strong>{resend.name}</strong> at{' '}
              <strong style={{ overflowWrap: 'anywhere' }}>{resend.email}</strong>?
            </p>
            <p>
              {resend.revokedInvitationAt
                ? 'The revoked link stays invalid.'
                : pendingLink(resend)
                  ? 'The previous link will stop working.'
                  : 'The expired link stays invalid.'}{' '}
              The staff profile, roles and outlet access will stay the same.
            </p>
            <AccessNotice error={error} />
            <div className="access-dialog-actions">
              <button
                type="button"
                className="policy-secondary"
                disabled={mutation.isPending}
                onClick={() => setResend(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={mutation.isPending}
                onClick={async () => {
                  if (await mutation.run(() => resendInvitation(resend))) setResend(null);
                }}
              >
                {mutation.isPending ? 'Sending…' : 'Send new link'}
              </button>
            </div>
          </div>
        </AdminDialog>
      )}
      {confirmation && (
        <AdminDialog
          title={confirmation.title}
          busy={mutation.isPending}
          close={() => setConfirmation(null)}
        >
          <div className="access-dialog-body">
            <p>
              Review this action for <strong>{selected?.name}</strong>.
            </p>
            <p>Operational reason: {reason}</p>
            <AccessNotice error={error} />
            <div className="access-dialog-actions">
              <button
                type="button"
                className="policy-secondary"
                disabled={mutation.isPending}
                onClick={() => setConfirmation(null)}
              >
                Back to staff record
              </button>
              <button
                type="button"
                disabled={mutation.isPending}
                onClick={async () => {
                  if (await mutation.run(confirmation.operation)) setConfirmation(null);
                }}
              >
                {mutation.isPending ? 'Working…' : 'Confirm action'}
              </button>
            </div>
          </div>
        </AdminDialog>
      )}
    </AccessPage>
  );
}

function SecureLinkNotice({ value, dismiss }: { value: SecureLink; dismiss: () => void }) {
  const [copied, setCopied] = useState(false),
    [copyError, setCopyError] = useState(false);
  return (
    <section className="staff-panel secure-link-notice" role="status">
      <div>
        <span className="staff-eyebrow">Shown once · {value.kind}</span>
        <h2>Transfer this secure link now</h2>
        <code>{value.url}</code>
        {copyError && <p role="alert">Copy the secure link shown above manually.</p>}
        <p>
          Expires {formatDate(value.expiresAt)}. Do not send it in the same message as any other
          credential.
        </p>
      </div>
      <div>
        <button
          className="team-primary"
          onClick={() => {
            void navigator.clipboard
              .writeText(value.url)
              .then(() => setCopied(true))
              .catch(() => setCopyError(true));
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
  if (value === 'group_admin') return 'Super Admin';
  if (value === 'ceo') return 'CEO';
  if (value === 'hotel_manager') return 'General Manager (Hotel Manager)';
  if (value === 'supervisor') return 'Shift Supervisor';
  if (value === 'director') return 'Board of Directors';
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}
function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
}
