import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { SsoStatusSchema, type SsoStatus } from '@hotelqr/contracts';
import { useHotelBrand } from '@hotelqr/auth-ui/brand';
import { RefreshCw, WifiOff, ServerOff, ArrowRight } from 'lucide-react';
import './connection.css';

type State = 'checking' | 'online' | 'offline' | 'unavailable';
type Connection = {
  state: State;
  settings?: SsoStatus;
  busy: boolean;
  retry: () => void;
};
const Context = createContext<Connection | null>(null);
export const usePosConnection = () => useContext(Context);
const defaultBrand = {
  name: 'Ternopil Dew Hotel & Suite',
  logo: new URL('./hotel-logo.png', import.meta.url).href,
};
const retrySeconds = 5;
const key = 'hotelqr.pos.public-brand.v1';
function readBrand() {
  try {
    const cached = JSON.parse(localStorage.getItem(key) || 'null');
    if (
      typeof cached?.name === 'string' &&
      cached.name.length <= 120 &&
      typeof cached.logo === 'string' &&
      cached.logo.length < 1500000 &&
      /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(cached.logo)
    )
      return { name: cached.name as string, logo: cached.logo as string };
  } catch {
    /* The bundled image also works with storage disabled. */
  }
  return defaultBrand;
}

// Cache public artwork only. Never persist sign-in methods or session data.
function usePublicArtwork() {
  const brand = useHotelBrand();
  useEffect(() => {
    const src = brand?.logoUrl;
    if (
      !brand ||
      !src ||
      !/^\/api\/v1\/brand-assets\/[a-f0-9-]+\/logo\/[a-f0-9]{64}\.png$/.test(src)
    )
      return;
    const controller = new AbortController();
    const { signal } = controller;
    async function save(url: string, name: string) {
      if (JSON.parse(localStorage.getItem(key) || 'null')?.url === url && readBrand().name === name)
        return;
      const response = await fetch(url, { signal, credentials: 'omit', redirect: 'error' });
      if (!response.ok) return;
      const image = await response.blob();
      if (image.type !== 'image/png' || !image.size || image.size > 1048576) return;
      const bytes = await crypto.subtle.digest('SHA-256', await image.arrayBuffer());
      const digest = Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, '0')).join(
        '',
      );
      if (!url.endsWith('/' + digest + '.png')) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (!signal.aborted) {
          try {
            localStorage.setItem(key, JSON.stringify({ name, url, logo: reader.result }));
          } catch {
            /* Optional cache. */
          }
        }
      };
      reader.readAsDataURL(image);
    }
    void save(src, brand.hotelName).catch(() => undefined);
    return () => controller.abort();
  }, [brand?.logoUrl, brand?.hotelName]);
}

export function TerminalConnection({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Omit<Connection, 'retry'>>({
    state: 'checking',
    busy: true,
  });
  const check = useRef(() => {});
  const client = useQueryClient();
  usePublicArtwork();
  useEffect(() => {
    let timer: number | undefined;
    let active: AbortController | undefined;
    let previous: State = 'checking';
    function publish(state: State, settings?: SsoStatus) {
      setStatus({ state, settings, busy: false });
      if (state === 'online' && (previous === 'offline' || previous === 'unavailable')) {
        void client.invalidateQueries({ queryKey: ['public-hotel-brand'] });
      }
      previous = state;
      timer = window.setTimeout(probe, state === 'online' ? 30000 : retrySeconds * 1000);
    }
    async function probe() {
      window.clearTimeout(timer);
      active?.abort();
      const request = new AbortController();
      active = request;
      if (!navigator.onLine) {
        publish('offline');
        return;
      }
      setStatus((old) => (old.state === 'online' ? old : { ...old, busy: true }));
      const deadline = window.setTimeout(() => request.abort(), 6500);
      try {
        const response = await fetch('/api/v1/auth/sso/status', {
          cache: 'no-store',
          signal: request.signal,
          redirect: 'error',
        });
        if (!response.ok) throw Error();
        const value = SsoStatusSchema.parse(await response.json());
        if (active === request) publish('online', value);
      } catch {
        if (active === request) publish(navigator.onLine ? 'unavailable' : 'offline');
      } finally {
        window.clearTimeout(deadline);
      }
    }
    check.current = probe;
    void probe();
    window.addEventListener('online', probe);
    window.addEventListener('offline', probe);
    return () => {
      active?.abort();
      active = undefined;
      window.clearTimeout(timer);
      window.removeEventListener('online', probe);
      window.removeEventListener('offline', probe);
    };
  }, [client]);
  return (
    <Context.Provider value={{ ...status, retry: () => check.current() }}>
      {children}
    </Context.Provider>
  );
}

export function ConnectionNotice({
  connection,
  children,
}: {
  connection: Connection;
  children?: ReactNode;
}) {
  const [hotel] = useState(readBrand);
  const offline = connection.state === 'offline';
  const initial = connection.state === 'checking';
  const Icon = initial ? RefreshCw : offline ? WifiOff : ServerOff;
  return (
    <main className="pos-link-page">
      <section aria-labelledby="pos-link-title">
        <img
          src={hotel.logo}
          alt={hotel.name}
          onError={(e) => {
            if (e.currentTarget.src !== defaultBrand.logo) e.currentTarget.src = defaultBrand.logo;
          }}
        />
        <div className="pos-link-message" role="status">
          <Icon size={34} aria-hidden="true" />
          <h1 id="pos-link-title">
            {initial
              ? 'Connecting to the hotel…'
              : offline
                ? 'No internet connection'
                : 'Can’t reach the hotel server'}
          </h1>
          {!initial && (
            <p>
              {offline
                ? 'Check your Wi-Fi or network cable.'
                : 'Check your internet connection. If other sites work, contact hotel IT.'}{' '}
              The sign-in screen will return automatically when connected.
            </p>
          )}
        </div>
        {!initial && (
          <button type="button" disabled={connection.busy} onClick={connection.retry}>
            <RefreshCw size={18} />
            {connection.busy ? 'Checking connection…' : 'Try again'}
          </button>
        )}
        {!initial && children}
        <footer>
          Staff POS · v{window.hotelPOS?.version}
          {!initial && ` · Retries every ${retrySeconds} seconds`}
        </footer>
      </section>
    </main>
  );
}

export function ConnectionAlert({ connection }: { connection: Connection }) {
  const offline = connection.state === 'offline';
  return (
    <button
      type="button"
      className="pos-link-alert"
      title="Check connection now. Live updates may be delayed."
      onClick={connection.retry}
      disabled={connection.busy}
    >
      <WifiOff size={16} aria-hidden="true" />
      <span aria-live="polite">
        {connection.busy ? 'Checking…' : offline ? 'Offline' : 'Server unavailable'}
      </span>
      <ArrowRight size={14} aria-hidden="true" />
    </button>
  );
}
