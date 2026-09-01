import Link from 'next/link';

export default async function ScanErrorPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const unavailable = (await searchParams).reason === 'unavailable';
  return (
    <main className="centre-state">
      <span className="centre-state__icon" aria-hidden="true">
        !
      </span>
      <h1>{unavailable ? 'Menu temporarily unavailable' : 'This QR code is not active'}</h1>
      <p>
        {unavailable
          ? 'Please try again in a moment or call the hotel team.'
          : 'Ask a member of staff for a current card, then scan it again.'}
      </p>
      <Link href="/">Return to the start</Link>
    </main>
  );
}
