'use client';

import { useState } from 'react';
import { guestClient } from '../lib/guest-client';

export function ReservationHandoff({ label, guidance }: { label: string; guidance: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  return (
    <section className="reservation-handoff">
      <div>
        <strong>{label}</strong>
        <p>{guidance}</p>
      </div>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setPending(true);
          setError('');
          void guestClient<{ url: string }>('/reservations/handoff', { method: 'POST' })
            .then(({ url }) => window.location.assign(url))
            .catch((reason: unknown) => {
              setError(reason instanceof Error ? reason.message : 'Booking is unavailable.');
              setPending(false);
            });
        }}
      >
        {pending ? 'Opening…' : label}
      </button>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
