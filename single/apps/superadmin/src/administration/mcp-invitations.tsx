import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ownerApi } from '../api.js';
import { AccessNotice, AccessState, useAccessMutation } from './access-ui.js';

type Preview = {
  operation?: 'resend' | 'reissue' | 'correct' | 'delete';
  newEmail?: string;
  name: string;
  email: string;
  role: string;
  property: string;
  outlet: string;
};
type Pending = { id: string; preview: Preview; expiresAt: string };
type Decision = { status: string; result?: { emailDelivery?: string } | null };
type Review = Decision & { client: string; preview: Preview; expiresAt: string };
const deliveryText: Record<string, string> = {
  email_accepted: 'The email provider accepted the invitation.',
  email_unavailable:
    'The hotel email channel is unavailable. Check Notification Settings before reissuing the invitation in Staff Management.',
  email_failed:
    'The email provider declined delivery. Check Notification Settings and reissue the invitation in Staff Management.',
  email_unconfirmed:
    'Email acceptance is unconfirmed. Check delivery history before reissuing the invitation.',
};

export function McpInvitations({ base }: { base: string }) {
  const [id, select] = useState(() => new URLSearchParams(location.search).get('invitation') ?? '');
  const list = useQuery({
    queryKey: [base, 'invitations'],
    queryFn: () => ownerApi<Pending[]>(base + '/invitations'),
    refetchInterval: 15000,
  });
  const detail = useQuery({
    queryKey: [base, 'invitation', id],
    enabled: !!id,
    queryFn: () => ownerApi<Review>(base + '/invitations/' + encodeURIComponent(id)),
    refetchInterval: (q) => (q.state.data?.status === 'pending' ? 10000 : false),
  });
  const decide = useAccessMutation(
    (approve: boolean) =>
      ownerApi<Decision>(base + '/invitations/' + encodeURIComponent(id), {
        method: 'POST',
        body: JSON.stringify({ approve }),
      }),
    async () => {
      await Promise.all([detail.refetch(), list.refetch()]);
    },
  );
  const review = detail.data;
  const deleting = review?.preview.operation === 'delete';
  const correcting = review?.preview.operation === 'correct';
  const reissue = review?.preview.operation === 'reissue';
  const resend = review?.preview.operation === 'resend';
  return (
    <section className="staff-panel ops-plan" aria-labelledby="invitation-approval-title">
      <h2 id="invitation-approval-title">Staff invitation approvals</h2>
      <p>
        Enable the staff invitations tool group for your MCP client and reconnect as Hotel owner
        with entire-property scope. Requests you prepare appear here for five minutes.
      </p>
      {id ? (
        <>
          {detail.isPending || detail.error ? (
            <AccessState
              loading={detail.isPending}
              error={detail.error}
              retry={() => void detail.refetch()}
            />
          ) : (
            review && (
              <>
                <h3>
                  {deleting
                    ? 'Delete invitation for '
                    : correcting
                      ? 'Change invitation email for '
                      : reissue
                        ? 'Reissue invitation to '
                        : resend
                          ? 'Resend invitation to '
                          : 'Invite '}
                  {review.preview.name}
                </h3>
                {reissue && (
                  <p>The revoked link stays invalid. Roles and outlet settings stay the same.</p>
                )}
                {resend && (
                  <p>
                    Resending replaces the previous link and keeps all roles and outlet settings
                    unchanged.
                  </p>
                )}
                <dl>
                  {Object.entries({
                    'Invitation email': review.preview.email,
                    ...(correcting ? { 'New email': review.preview.newEmail } : {}),
                    'Portal role': review.preview.role,
                    Property: review.preview.property,
                    'Outlet scope': review.preview.outlet,
                    'Requested through': review.client,
                  }).map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
                {review.status === 'pending' &&
                new Date(review.expiresAt).getTime() > Date.now() ? (
                  <>
                    <p>
                      {deleting
                        ? 'Approval removes the unactivated staff record and invalidates all links. No email will be sent.'
                        : correcting
                          ? 'Approval cancels old links and sends a new invitation to the new address. Roles and outlets stay unchanged.'
                          : 'Review the address and access above. Approval sends the activation email to this recipient.'}{' '}
                      Approve by {new Date(review.expiresAt).toLocaleTimeString()}.
                    </p>
                    <div className="access-actions">
                      <button disabled={decide.isPending} onClick={() => void decide.run(true)}>
                        {deleting
                          ? 'Approve with MFA and delete invitation'
                          : correcting
                            ? 'Approve with MFA and send to new email'
                            : reissue
                              ? 'Approve with MFA and reissue invitation'
                              : resend
                                ? 'Approve with MFA and resend invitation'
                                : 'Approve with MFA and send invitation'}
                      </button>
                      <button disabled={decide.isPending} onClick={() => void decide.run(false)}>
                        Decline request
                      </button>
                    </div>
                  </>
                ) : (
                  <p role="status">
                    {review.status === 'completed'
                      ? deleting
                        ? 'Invitation deleted. No email sent.'
                        : (correcting
                            ? 'Email updated. '
                            : reissue
                              ? 'Invitation reissued. '
                              : resend
                                ? 'Invitation link replaced. '
                                : 'Invitation created. ') +
                          (deliveryText[review.result?.emailDelivery ?? ''] ??
                            'Check delivery history in Notification Settings.')
                      : 'Request status · ' +
                        (review.status === 'pending'
                          ? 'expired'
                          : review.status.replaceAll('_', ' '))}
                  </p>
                )}
              </>
            )
          )}
          <AccessNotice error={decide.error?.message} />
          <button
            disabled={decide.isPending}
            onClick={() => {
              select('');
              decide.reset();
            }}
          >
            Back to pending invitations
          </button>
        </>
      ) : list.isPending || list.error ? (
        <AccessState
          loading={list.isPending}
          error={list.error}
          retry={() => void list.refetch()}
        />
      ) : list.data?.length ? (
        list.data.map((row) => (
          <div className="ops-plan__row" key={row.id}>
            <strong>
              {row.preview.operation === 'correct'
                ? 'Change email · '
                : row.preview.operation === 'delete'
                  ? 'Delete · '
                  : row.preview.operation === 'reissue'
                    ? 'Reissue · '
                    : row.preview.operation === 'resend'
                      ? 'Resend · '
                      : ''}
              {row.preview.name}
            </strong>
            <span>
              {row.preview.email} · {row.preview.role}
            </span>
            <button onClick={() => select(row.id)}>Review invitation</button>
          </div>
        ))
      ) : (
        <p>No invitations awaiting your approval.</p>
      )}
    </section>
  );
}
