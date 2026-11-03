import { useQuery } from '@tanstack/react-query';
export function MovedToQrAdmin({ path }: { path: string }) {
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
    <main className="staff-page">
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">Hotel administration</span>
          <h1>This page has moved to QR Admin</h1>
          <p>
            Settings, payment configuration, staff access and audit tools are now managed in the
            hotel’s QR Admin Portal.
          </p>
        </div>
      </header>
      <section className="staff-panel">
        {target ? (
          <a className="primary" href={target}>
            Open QR Admin
          </a>
        ) : (
          <p role="status">
            {status.isError
              ? 'Ask your hotel administrator for the QR Admin address.'
              : 'Loading the QR Admin address…'}
          </p>
        )}
        <p>
          Sign in there with your Hotel Super Admin account. Your staff account security tools
          remain under My account security.
        </p>
      </section>
    </main>
  );
}
