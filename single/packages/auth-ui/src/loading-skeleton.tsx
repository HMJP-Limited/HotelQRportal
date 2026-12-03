import './loading-skeleton.css';

export function LoadingSkeleton({ label, form = false }: { label: string; form?: boolean }) {
  return (
    <div className={form ? 'hq-skeleton hq-skeleton--form' : 'hq-skeleton'} role="status">
      <span className="hq-skeleton__message">{label}</span>
      <div className="hq-skeleton__shape" aria-hidden="true">
        {form && <span className="hq-skeleton__mark" />}
        <span className="hq-skeleton__heading" />
        <span />
        <span />
        {form && <span className="hq-skeleton__action" />}
      </div>
    </div>
  );
}

export function SignInSkeleton({ label }: { label: string }) {
  return (
    <main className="hq-sign-in-placeholder" aria-busy="true">
      <LoadingSkeleton label={label} form />
    </main>
  );
}
