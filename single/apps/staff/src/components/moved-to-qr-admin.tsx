import { ShieldCheck, ExternalLink } from 'lucide-react';
import { Link, useRouterState } from '@tanstack/react-router';
import { handoffs } from '../lib/portal-policy.js';
import { useQuery } from '@tanstack/react-query';
export function MovedToQrAdmin({ path }: { path: string }) {
  const title = useRouterState({ select: (s) => handoffs[s.location.pathname] });
  const status = useQuery({
    queryKey: ['admin-portal-location'],
    queryFn: async () => {
      const r = await fetch('/api/v1/auth/sso/status');
      if (!r.ok) throw new Error('Unable to locate QR Admin');
      return r.json() as Promise<{ adminOrigin?: string }>;
    },
  });
  let target: string | undefined;
  try {
    const origin = new URL(status.data?.adminOrigin ?? '');
    if (origin.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(origin.hostname))
      target = new URL(path, origin).href;
  } catch {
    /* Wait for the configured portal address. */
  }
  return (
    <main className="staff-page portal-handoff">
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">Hotel administration</span>
          <h1>{title}</h1>
          <p>
            This page has moved to QR Admin. Sign in there with your hotel’s Super Admin account.
          </p>
        </div>
      </header>
      <section className="staff-panel">
        <ShieldCheck size={32} aria-hidden />
        {target ? (
          <a className="ops-button is-primary" href={target}>
            <ExternalLink size={16} />
            Open QR Admin
          </a>
        ) : (
          <p role="status">
            {!status.isPending
              ? 'Ask your hotel administrator for the QR Admin address.'
              : 'Loading the QR Admin address…'}
          </p>
        )}
        {!target && !status.isPending && (
          <button className="ops-button" onClick={() => void status.refetch()}>
            Retry
          </button>
        )}
        <Link className="ops-button" to="/">
          Staff overview
        </Link>
        <Link className="ops-button" to="/security">
          My account security
        </Link>
      </section>
    </main>
  );
}
