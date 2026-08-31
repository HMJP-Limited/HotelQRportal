'use client';

import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { guestClient } from '../../lib/guest-client';

export function LiveOrderTracker({
  orderId,
  initialStatus,
  initialRevision,
  etaSeconds,
}: {
  orderId: string;
  initialStatus: string;
  initialRevision: number;
  etaSeconds: number;
}) {
  const [status, setStatus] = useState(initialStatus);
  const [revision, setRevision] = useState(initialRevision);
  const [eta, setEta] = useState(etaSeconds);
  const [connected, setConnected] = useState(false);
  const [atDoor, setAtDoor] = useState(false);
  const [pushAvailable, setPushAvailable] = useState(false);
  const [pushState, setPushState] = useState('');

  useEffect(() => {
    let latestRevision = initialRevision;
    const socket = io(realtimeNamespace(), {
      transports: ['websocket'],
      reconnection: true,
      reconnectionDelayMax: 5_000,
    });
    socket.on('connect', () => {
      setConnected(true);
      socket.emit(
        'order.subscribe',
        { orderId, sinceRevision: latestRevision },
        (response: { data?: { status?: string; revision?: number; etaSeconds?: number } }) => {
          if (response.data?.status) setStatus(response.data.status);
          if (typeof response.data?.revision === 'number') {
            latestRevision = response.data.revision;
            setRevision(response.data.revision);
          }
          if (typeof response.data?.etaSeconds === 'number') setEta(response.data.etaSeconds);
        },
      );
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on(
      'order.status',
      (event: { orderId: string; status: string; revision: number; etaSeconds?: number }) => {
        if (event.orderId !== orderId || event.revision <= latestRevision) return;
        latestRevision = event.revision;
        setRevision(event.revision);
        setStatus(event.status);
        if (typeof event.etaSeconds === 'number') setEta(event.etaSeconds);
      },
    );
    socket.on('order.eta', (event: { orderId: string; etaSeconds: number }) => {
      if (event.orderId === orderId) setEta(event.etaSeconds);
    });
    socket.on('runner.at_door', (event: { orderId: string }) => {
      if (event.orderId === orderId) setAtDoor(true);
    });
    return () => {
      socket.disconnect();
    };
  }, [initialRevision, orderId]);

  useEffect(() => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    void guestClient<{ enabled: boolean }>('notifications/push-key').then((value) =>
      setPushAvailable(value.enabled),
    );
  }, []);

  async function enablePush() {
    try {
      setPushState('Enabling…');
      const key = await guestClient<{ enabled: boolean; publicKey: string }>(
        'notifications/push-key',
      );
      if (!key.enabled) throw new Error('Push is not configured for this hotel');
      const registration = await navigator.serviceWorker.register('/sw.js');
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('Notification permission was not granted');
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeKey(key.publicKey),
      });
      await guestClient('notifications/push-subscriptions', {
        method: 'POST',
        body: JSON.stringify(subscription.toJSON()),
      });
      setPushState('Order alerts enabled');
    } catch (error) {
      setPushState((error as Error).message);
    }
  }

  return (
    <section className="live-tracker" aria-live="polite">
      <div>
        <span className={`live-dot ${connected ? 'is-connected' : ''}`} />
        {connected ? 'Live updates connected' : 'Reconnecting…'}
      </div>
      <strong>{humanise(status)}</strong>
      <p>
        Revision {revision}
        {eta > 0 && !['delivered', 'completed'].includes(status)
          ? ` · About ${Math.ceil(eta / 60)} minutes`
          : ''}
      </p>
      {atDoor ? <p className="runner-alert">Your runner is approaching.</p> : null}
      {pushAvailable ? (
        <button type="button" onClick={enablePush}>
          Enable order alerts
        </button>
      ) : null}
      {pushState ? <small>{pushState}</small> : null}
    </section>
  );
}

function decodeKey(value: string) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const raw = atob((value + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((character) => character.charCodeAt(0)));
}
function realtimeNamespace() {
  const configured = process.env.NEXT_PUBLIC_REALTIME_URL;
  if (configured) return configured;
  const url = new URL(window.location.href);
  if (process.env.NODE_ENV === 'development' && url.port) {
    url.port = String(Number(url.port) + 1);
  }
  url.pathname = '/realtime';
  url.search = '';
  url.hash = '';
  return url.toString();
}
function humanise(value: string) {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}
