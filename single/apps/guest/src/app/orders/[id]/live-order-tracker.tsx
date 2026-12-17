'use client';

import { MenuIcon } from '../../menu/menu-icon';
import { useGuestOrderSounds } from '../../components/guest-order-sounds';
import { guestText, journeyError } from '../../lib/journey-copy';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { io } from 'socket.io-client';
import { guestClient } from '../../lib/guest-client';
import type { AllergyMessage } from '@hotelqr/contracts';

export function LiveOrderTracker({
  orderId,
  language,
  initialStatus,
  initialRevision,
  etaSeconds,
  servicesEnabled = true,
  allergensEnabled = true,
}: {
  orderId: string;
  language: string;
  initialStatus: string;
  initialRevision: number;
  etaSeconds: number;
  servicesEnabled?: boolean;
  allergensEnabled?: boolean;
}) {
  const t = guestText(language);
  const router = useRouter();
  const sound = useGuestOrderSounds();
  const observe = sound.observe;
  const [statusChanged, setStatusChanged] = useState(false);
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
    if (!allergensEnabled) return;
    void guestClient<AllergyMessage[]>(`orders/${orderId}/allergy-chat`)
      .then(setMessages)
      .catch(() => undefined);
  }, [orderId, allergensEnabled]);

  useEffect(() => {
    let latestRevision = initialRevision;
    let latestStatus = initialStatus;
    let active = true;
    let polling = false;
    let lastSync = Date.now();
    function applyUpdate(update: { revision?: number; status?: string; etaSeconds?: number }) {
      if (!active || typeof update.revision !== 'number' || update.revision < latestRevision)
        return;
      if (update.revision > latestRevision && update.status && update.status !== latestStatus) {
        setStatusChanged(true);
      }
      lastSync = Date.now();
      latestRevision = update.revision;
      setRevision(latestRevision);
      if (update.status) {
        observe({ id: orderId, revision: latestRevision, status: update.status });
        latestStatus = update.status;
        setStatus(update.status);
      }
      if (typeof update.etaSeconds === 'number') setEta(update.etaSeconds);
    }
    const socket = io(realtimeNamespace(), {
      // A suffix keeps the guest router from redirecting the transport's trailing slash.
      path: '/socket.io/guest',
      addTrailingSlash: false,
      transports: ['polling'],
      reconnection: true,
      reconnectionDelayMax: 5_000,
    });
    socket.on('connect', () => {
      setConnected(true);
      socket.emit(
        'order.subscribe',
        { orderId, sinceRevision: latestRevision },
        (response: { data?: { status?: string; revision?: number; etaSeconds?: number } }) => {
          if (response?.data) applyUpdate(response.data);
        },
      );
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on(
      'order.status',
      (event: { orderId: string; status: string; revision: number; etaSeconds?: number }) => {
        if (event.orderId === orderId) applyUpdate(event);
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
    async function reconcileOrder() {
      if (polling || !navigator.onLine || document.hidden) return;
      if (['cancelled', 'voided', 'completed', 'completed_with_comp'].includes(latestStatus))
        return;
      if (socket.connected && Date.now() - lastSync < 60000) return;
      polling = true;
      try {
        const snapshot = await guestClient<{
          order: { id: string; revision: number };
          status: string;
          etaSeconds: number;
        }>(`orders/${encodeURIComponent(orderId)}`);
        if (snapshot.order.id === orderId)
          applyUpdate({ ...snapshot, revision: snapshot.order.revision });
      } catch {
        // Retry on the next poll or socket reconnect.
      } finally {
        polling = false;
      }
    }
    const timer = window.setInterval(reconcileOrder, 15000);
    window.addEventListener('online', reconcileOrder);
    document.addEventListener('visibilitychange', reconcileOrder);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('online', reconcileOrder);
      document.removeEventListener('visibilitychange', reconcileOrder);
      socket.disconnect();
    };
  }, [initialStatus, initialRevision, orderId, observe]);

  useEffect(() => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    void guestClient<{ enabled: boolean }>('notifications/push-key')
      .then((value) => setPushAvailable(value.enabled))
      .catch(() => setPushAvailable(false));
  }, []);

  async function enablePush() {
    try {
      setPushState(t('Enabling…'));
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error(t('Notification permission was not granted'));
      const key = await guestClient<{ enabled: boolean; publicKey: string }>(
        'notifications/push-key',
      );
      if (!key.enabled) throw new Error(t('Push is not configured for this hotel'));
      await navigator.serviceWorker.register('/sw.js');
      const registration = await navigator.serviceWorker.ready;
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeKey(key.publicKey),
        }));
      await guestClient('notifications/push-subscriptions', {
        method: 'POST',
        body: JSON.stringify(subscription.toJSON()),
      });
      setPushState(t('Order alerts enabled'));
    } catch (error) {
      setPushState(journeyError(language, error));
    }
  }

  async function cancelOrder() {
    try {
      setActionState(t('Cancelling…'));
      const result = await guestClient<{ status: string }>(`orders/${orderId}/cancel`, {
        method: 'POST',
      });
      setStatus(result.status);
      setActionState(t('Order cancelled'));
    } catch (error) {
      setActionState(journeyError(language, error));
    }
  }

  async function repeatOrder() {
    try {
      setActionState(t('Rebuilding your cart…'));
      await guestClient(`orders/${orderId}/repeat`, { method: 'POST' });
      router.push('/cart');
      router.refresh();
    } catch (error) {
      setActionState(journeyError(language, error));
    }
  }

  async function requestService(type: 'call' | 'bill-request') {
    try {
      setActionState(t('Sending request…'));
      await guestClient(`service/${type}`, { method: 'POST' });
      setActionState(
        type === 'call' ? t('A team member has been called') : t('Your bill was requested'),
      );
    } catch (error) {
      setActionState(journeyError(language, error));
    }
  }

  async function submitReview(event: React.FormEvent) {
    event.preventDefault();
    try {
      setActionState(t('Saving feedback…'));
      await guestClient(`orders/${orderId}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ rating, feedback: feedback.trim() || null }),
      });
      setActionState(t('Thank you for your feedback'));
    } catch (error) {
      setActionState(journeyError(language, error));
    }
  }

  async function sendAllergyMessage(event: React.FormEvent) {
    event.preventDefault();
    if (!chatBody.trim()) return;
    setChatState(t('Sending…'));
    try {
      const message = await guestClient<AllergyMessage>(`orders/${orderId}/allergy-chat`, {
        method: 'POST',
        body: JSON.stringify({ body: chatBody }),
      });
      setMessages((current) =>
        current.some((entry) => entry.id === message.id) ? current : [...current, message],
      );
      setChatBody('');
      setChatState(t('Sent'));
    } catch (error) {
      setChatState(journeyError(language, error));
    }
  }

  return (
    <section className="live-tracker" aria-live="polite" data-revision={revision}>
      <div>
        <span className={`live-dot ${connected ? 'is-connected' : ''}`} />
        {connected ? t('Live updates connected') : t('Reconnecting…')}
      </div>
      {statusChanged && <small>{t('Order status updated')}</small>}
      <strong>
        {t(
          (
            {
              cart_pending: 'Payment pending',
              out_for_delivery: 'Out for delivery',
              completed_with_comp: 'Completed with adjustment',
              partial_void: 'Partially voided',
            } as Record<string, string>
          )[status] ?? humanise(status),
        )}
      </strong>
      {progressIndex(status) >= 0 ? (
        <ol className="guest-order-progress" aria-label={t('Order progress')}>
          {[
            t('Order received'),
            t('Preparing your food'),
            t('Ready'),
            t('On the way'),
            t('Delivered'),
          ].map((label, index) => (
            <li
              key={label}
              aria-current={index === progressIndex(status) ? 'step' : undefined}
              data-complete={index < progressIndex(status)}
            >
              <span className="progress-dot" aria-hidden="true">
                {index < progressIndex(status) ? '✓' : index + 1}
              </span>
              <span>{label}</span>
            </li>
          ))}
        </ol>
      ) : null}
      {eta > 0 &&
      ![
        'cart_pending',
        'cancelled',
        'voided',
        'delivered',
        'completed',
        'completed_with_comp',
      ].includes(status) ? (
        <p>
          {t('About')} {Math.ceil(eta / 60)} {t('minutes')}
        </p>
      ) : null}
      {atDoor ? <p className="runner-alert">{t('Your runner is approaching.')}</p> : null}
      <div className="confirmation-preferences">
        <button
          type="button"
          className="confirm-action confirm-preference"
          aria-pressed={sound.enabledFor === orderId}
          onClick={() => sound.toggle({ id: orderId, status, revision })}
        >
          <MenuIcon name={sound.enabledFor === orderId ? 'check' : 'sound'} />
          {t(sound.enabledFor === orderId ? 'Mute order sounds' : 'Enable order sounds')}
        </button>
        {pushAvailable && (
          <button type="button" className="confirm-action confirm-preference" onClick={enablePush}>
            <MenuIcon name="bell" />
            {t('Enable order alerts')}
          </button>
        )}
      </div>
      {sound.failed && (
        <small role="status">
          {t('Sound could not start. Check your browser audio settings.')}
        </small>
      )}
      {pushState ? <small>{pushState}</small> : null}
      <div className="order-experience-actions">
        {['delivered', 'completed', 'completed_with_comp', 'cancelled', 'voided'].includes(
          status,
        ) ? (
          <button className="confirm-action confirm-primary" type="button" onClick={repeatOrder}>
            <MenuIcon name="basket" />
            {t('Order again')}{' '}
          </button>
        ) : null}
        {servicesEnabled ? (
          <>
            <button
              className="confirm-action confirm-secondary"
              type="button"
              onClick={() => requestService('call')}
            >
              <MenuIcon name="bell" />
              {t('Call waiter')}{' '}
            </button>
            <button
              className="confirm-action confirm-secondary"
              type="button"
              onClick={() => requestService('bill-request')}
            >
              <MenuIcon name="receipt" />
              {t('Request bill')}{' '}
            </button>
          </>
        ) : null}
        {status === 'placed' && (
          <button type="button" className="confirm-action confirm-cancel" onClick={cancelOrder}>
            <MenuIcon name="close" />
            {t('Cancel order')}
          </button>
        )}
      </div>
      {allergensEnabled &&
      (['placed', 'accepted', 'preparing', 'ready'].includes(status) || messages.length) ? (
        <details className="allergy-chat">
          <summary>
            {t('Allergy clarification')} {messages.length ? `(${messages.length})` : ''}
          </summary>
          <div className="allergy-chat__messages" aria-live="polite">
            {messages.map((message) => (
              <p key={message.id} data-sender={message.senderType}>
                <strong>{message.senderName}</strong>
                <span>{message.body}</span>
              </p>
            ))}
            {!messages.length ? (
              <small>{t('Ask the kitchen a short question about an allergy on this order.')}</small>
            ) : null}
          </div>
          {['placed', 'accepted', 'preparing', 'ready'].includes(status) ? (
            <form onSubmit={sendAllergyMessage}>
              <label>
                {t('Message to kitchen')}{' '}
                <textarea
                  required
                  maxLength={1000}
                  value={chatBody}
                  onChange={(event) => setChatBody(event.target.value)}
                />
              </label>
              <button className="confirm-action confirm-primary" type="submit">
                {t('Send message')}
              </button>
              {chatState ? <small role="status">{chatState}</small> : null}
            </form>
          ) : null}
        </details>
      ) : null}
      {['delivered', 'completed', 'completed_with_comp'].includes(status) ? (
        <form className="order-review" onSubmit={submitReview}>
          <label>
            {t('Rating')}{' '}
            <select value={rating} onChange={(event) => setRating(Number(event.target.value))}>
              {[5, 4, 3, 2, 1].map((value) => (
                <option key={value} value={value}>
                  {value} {t(value === 1 ? 'star' : 'stars')}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('Feedback (optional)')}{' '}
            <textarea
              maxLength={2000}
              value={feedback}
              onChange={(event) => setFeedback(event.target.value)}
            />
          </label>
          <button className="confirm-action confirm-primary" type="submit">
            {t('Send feedback')}
          </button>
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

function progressIndex(status: string) {
  if (['placed', 'accepted'].includes(status)) return 0;
  if (status === 'preparing') return 1;
  if (status === 'ready') return 2;
  if (status === 'out_for_delivery') return 3;
  if (['delivered', 'completed', 'completed_with_comp'].includes(status)) return 4;
  return -1;
}
