import { ReasonField } from '@hotelqr/report-ui';
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { KitchenCommand, KitchenPrompt } from './types.js';

export function KitchenActionDialog({
  prompt,
  close,
  run,
  busy,
  submitting,
  invalid,
}: {
  prompt: KitchenPrompt;
  close: () => void;
  run: (command: KitchenCommand) => Promise<unknown>;
  busy: boolean;
  submitting: boolean;
  invalid: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="kitchen-dialog"
      aria-labelledby="kitchen-action-title"
      onClose={close}
      onCancel={(event) => {
        if (submitting) event.preventDefault();
      }}
    >
      <header>
        <h2 id="kitchen-action-title">{prompt.title}</h2>
        <button
          type="button"
          aria-label="Close action"
          disabled={submitting}
          onClick={() => ref.current?.close()}
        >
          <X aria-hidden="true" />
        </button>
      </header>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          setError('');
          try {
            await run({
              path: prompt.path,
              method: prompt.method,
              body: prompt.reason ? { reason: reason.trim() } : prompt.body,
            });
            ref.current?.close();
          } catch (error) {
            setError(
              error instanceof Error
                ? error.message
                : 'The action could not be completed. Please try again.',
            );
          }
        }}
      >
        <p>{prompt.description}</p>
        {prompt.reason && (
          <label>
            Reason
            <ReasonField
              category="preparation"
              autoFocus
              required
              maxLength={500}
              value={reason}
              onValueChange={(reasonText) => setReason(reasonText)}
              placeholder="Add a clear reason…"
            />
          </label>
        )}
        {invalid && (
          <p className="kitchen-feedback is-error" role="alert">
            This ticket or outlet is no longer available in the current queue. Close this action and
            refresh.
          </p>
        )}
        {error && (
          <p className="kitchen-feedback is-error" role="alert">
            {error}
          </p>
        )}
        <footer>
          <button
            type="button"
            className="kitchen-button"
            disabled={submitting}
            onClick={() => ref.current?.close()}
          >
            Cancel
          </button>
          <button
            type="submit"
            className={`kitchen-button ${prompt.danger ? 'is-danger' : 'is-primary'}`}
            disabled={busy || invalid || (prompt.reason && !reason.trim())}
          >
            {busy ? 'Saving…' : prompt.confirm}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
