'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { io } from 'socket.io-client';
import { guestClient } from '../../lib/guest-client';
import type { AllergyMessage } from '@hotelqr/contracts';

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
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [revision, setRevision] = useState(initialRevision);
  const [eta, setEta] = useState(etaSeconds);
  const [connected, setConnected] = useState(false);
  const [atDoor, setAtDoor] = useState(false);
  const [pushAvailable, setPushAvailable] = useState(false);
  const [pushState, setPushState] = useState('');
  const [actionState, setActionState] = useState('');
  const [rating, setRating] = useState(5);
  const [feedback, setFeedback] = useState('');
  const [messages, setMessages] = useState<AllergyMessage[]>([]);
  const [chatBody, setChatBody] = useState('');
  const [chatState, setChatState] = useState('');

  useEffect(() => {
    void guestClient<AllergyMessage[]>(`orders/${orderId}/allergy-chat`)
      .then(setMessages)
      .catch(() => undefined);
  }, [orderId]);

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
    socket.on('allergy.message', (message: AllergyMessage) => {
      if (message.orderId !== orderId) return;
      setMessages((current) =>
        current.some((entry) => entry.id === message.id) ? current : [...current, message],
      );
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

  async function cancelOrder() {
    try {
      setActionState('Cancelling…');
      const result = await guestClient<{ status: string }>(`orders/${orderId}/cancel`, {
        method: 'POST',
      });
      setStatus(result.status);
      setActionState('Order cancelled');
    } catch (error) {
      setActionState(error instanceof Error ? error.message : 'Cancellation failed');
    }
  }

  async function repeatOrder() {
    try {
      setActionState('Rebuilding your cart…');
      await guestClient(`orders/${orderId}/repeat`, { method: 'POST' });
      router.push('/cart');
      router.refresh();
    } catch (error) {
      setActionState(error instanceof Error ? error.message : 'Order could not be repeated');
    }
  }

  async function requestService(type: 'call' | 'bill-request') {
    try {
      setActionState('Sending request…');
      await guestClient(`service/${type}`, { method: 'POST' });
      setActionState(type === 'call' ? 'A team member has been called' : 'Your bill was requested');
    } catch (error) {
      setActionState(error instanceof Error ? error.message : 'Request failed');
    }
  }

  async function submitReview(event: React.FormEvent) {
    event.preventDefault();
    try {
      setActionState('Saving feedback…');
      await guestClient(`orders/${orderId}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ rating, feedback: feedback.trim() || null }),
      });
      setActionState('Thank you for your feedback');
    } catch (error) {
      setActionState(error instanceof Error ? error.message : 'Feedback could not be saved');
    }
  }

  async function sendAllergyMessage(event: React.FormEvent) {
    event.preventDefault();
    if (!chatBody.trim()) return;
    setChatState('Sending…');
    try {
      const message = await guestClient<AllergyMessage>(`orders/${orderId}/allergy-chat`, {
        method: 'POST',
        body: JSON.stringify({ body: chatBody }),
      });
      setMessages((current) =>
        current.some((entry) => entry.id === message.id) ? current : [...current, message],
      );
      setChatBody('');
      setChatState('Sent');
    } catch (error) {
      setChatState(error instanceof Error ? error.message : 'Message could not be sent');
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
      <div className="order-experience-actions">
        {status === 'placed' ? (
          <button type="button" onClick={cancelOrder}>
            Cancel order
          </button>
        ) : null}
        <button type="button" onClick={repeatOrder}>
          Order again
        </button>
        <button type="button" onClick={() => requestService('call')}>
          Call waiter
        </button>
        <button type="button" onClick={() => requestService('bill-request')}>
          Request bill
        </button>
      </div>
      {['placed', 'accepted', 'preparing', 'ready'].includes(status) || messages.length ? (
        <details className="allergy-chat">
          <summary>Allergy clarification {messages.length ? `(${messages.length})` : ''}</summary>
          <div className="allergy-chat__messages" aria-live="polite">
            {messages.map((message) => (
              <p key={message.id} data-sender={message.senderType}>
                <strong>{message.senderName}</strong>
                <span>{message.body}</span>
              </p>
            ))}
            {!messages.length ? (
              <small>Ask the kitchen a short question about an allergy on this order.</small>
            ) : null}
          </div>
          {['placed', 'accepted', 'preparing', 'ready'].includes(status) ? (
            <form onSubmit={sendAllergyMessage}>
              <label>
                Message to kitchen
                <textarea
                  required
                  maxLength={1000}
                  value={chatBody}
                  onChange={(event) => setChatBody(event.target.value)}
                />
              </label>
              <button type="submit">Send message</button>
              {chatState ? <small role="status">{chatState}</small> : null}
            </form>
          ) : null}
        </details>
      ) : null}
      {['delivered', 'completed', 'completed_with_comp'].includes(status) ? (
        <form className="order-review" onSubmit={submitReview}>
          <label>
            Rating
            <select value={rating} onChange={(event) => setRating(Number(event.target.value))}>
              {[5, 4, 3, 2, 1].map((value) => (
                <option key={value} value={value}>
                  {value} star{value === 1 ? '' : 's'}
                </option>
              ))}
            </select>
          </label>
          <label>
            Feedback (optional)
            <textarea
              maxLength={2000}
              value={feedback}
              onChange={(event) => setFeedback(event.target.value)}
            />
          </label>
          <button type="submit">Send feedback</button>
        </form>
      ) : null}
      {actionState ? <small role="status">{actionState}</small> : null}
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
