'use client';
import { useState } from 'react';
export default function Preferences() {
  const [state, set] = useState<'ready' | 'busy' | 'done' | 'error'>('ready');
  async function submit() {
    set('busy');
    const match = /^#([a-f0-9-]{36})\.([\w-]{43})$/i.exec(window.location.hash);
    if (!match) return set('error');
    try {
      const r = await fetch('/api/v1/greetings/' + match[1] + '/unsubscribe', {
        method: 'POST',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: match[2] }),
      });
      if (!r.ok || !(await r.json()).withdrawn) throw Error();
      history.replaceState(null, '', location.pathname);
      set('done');
    } catch {
      set('error');
    }
  }
  return (
    <main
      style={{
        maxWidth: 490,
        margin: '10vh auto',
        padding: 28,
        color: '#113d31',
        background: '#fff',
        lineHeight: 1.6,
        borderTop: '4px solid #bc9955',
      }}
    >
      <h1 style={{ fontSize: 26, fontFamily: 'Georgia,serif' }}>Hotel greeting preferences</h1>
      <div role="status">
        {state === 'done' ? (
          <p>
            You’ve unsubscribed from guest greeting emails. Your booking and order updates are
            unchanged.
          </p>
        ) : (
          <>
            <p>
              Would you like to stop receiving seasonal greetings from the hotel? Your booking and
              order updates will continue.
            </p>
            <button
              style={{
                background: '#064c38',
                color: 'white',
                padding: '14px 18px',
                borderRadius: 8,
              }}
              disabled={state === 'busy'}
              onClick={submit}
            >
              {state === 'busy' ? 'Updating…' : 'Unsubscribe from greetings'}
            </button>
            {state === 'error' && (
              <p>
                We couldn’t update your preferences. Open the original email link again or contact
                the hotel.
              </p>
            )}
          </>
        )}
      </div>
    </main>
  );
}
