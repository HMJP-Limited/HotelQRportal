import { useState } from 'react';
import { AdminDialog } from './dialog.js';
import { AccessNotice } from './access-ui.js';

export type InvitationEdit<T> = { person: T; action: 'correct' | 'delete' };

export function InvitationEditor({
  edit,
  draft = false,
  active = false,
  busy,
  error,
  close,
  submit,
}: {
  edit: InvitationEdit<{ name: string; email: string }>;
  draft?: boolean;
  active?: boolean;
  busy: boolean;
  error?: string;
  close: () => void;
  submit: (newEmail: string | null) => void;
}) {
  const { person, action } = edit;
  const deleting = action === 'delete';
  const [address, setAddress] = useState(person.email);
  const [confirm, setConfirm] = useState('');
  const recipient = address.trim().toLowerCase();
  const ready =
    deleting ||
    (!!recipient &&
      recipient !== person.email.toLowerCase() &&
      (!active || confirm.trim().toLowerCase() === recipient));
  return (
    <AdminDialog
      title={
        active ? 'Change sign-in email' : deleting ? 'Delete invitation' : 'Change invitation email'
      }
      busy={busy}
      close={close}
    >
      <form
        className="access-dialog-body team-resend-dialog invitation-editor"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && ready) submit(deleting ? null : recipient);
        }}
      >
        <p>
          <strong>{person.name}</strong>
          <br />
          {person.email}
        </p>
        {deleting ? (
          <p>
            {draft
              ? 'Remove this request from the unsent batch?'
              : 'This permanently removes the unactivated staff record and its access assignments. All invitation links will stop working. Audit history is retained.'}{' '}
            No email will be sent.
          </p>
        ) : (
          <>
            <label>
              New email address
              <input
                type="email"
                required
                maxLength={320}
                value={address}
                autoComplete="off"
                onChange={(e) => setAddress(e.target.value)}
                disabled={busy}
              />
            </label>
            {active && (
              <label>
                Confirm new email address
                <input
                  type="email"
                  required
                  autoComplete="off"
                  maxLength={320}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  disabled={busy}
                />
              </label>
            )}
            {active && confirm && confirm.trim().toLowerCase() !== recipient && (
              <small role="alert">The addresses don’t match.</small>
            )}
            <p>
              {active
                ? 'Verify with MFA to change the sign-in email. This ends current sessions and cancels password reset links. Password, MFA and access stay the same. No invitation will be sent.'
                : draft
                  ? 'Save the new address now. The invitation will be sent with the batch.'
                  : 'We’ll send a new activation link to this address. Earlier links will stop working. Roles and outlet settings stay the same.'}
            </p>
          </>
        )}
        <AccessNotice error={error} />
        <div className="access-dialog-actions">
          <button type="button" className="policy-secondary" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button
            type="submit"
            className={deleting ? 'invitation-delete' : undefined}
            disabled={busy || !ready}
          >
            {busy
              ? 'Working…'
              : active
                ? 'Verify with MFA and save'
                : deleting
                  ? 'Confirm deletion'
                  : draft
                    ? 'Save email'
                    : 'Change email and send'}
          </button>
        </div>
      </form>
    </AdminDialog>
  );
}
