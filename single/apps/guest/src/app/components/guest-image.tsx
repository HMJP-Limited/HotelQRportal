'use client';

import { useState } from 'react';

export function GuestImage({
  src,
  alt,
  fit,
  className = '',
  loading = 'lazy',
  unavailable = 'Photo unavailable',
}: {
  src?: string | null;
  alt: string;
  fit?: 'cover' | 'contain' | null;
  className?: string;
  loading?: 'eager' | 'lazy';
  unavailable?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  let safe = false;
  try {
    safe = Boolean(src && ['https:', 'http:'].includes(new URL(src).protocol));
  } catch {
    /* Missing or legacy invalid photo. */
  }
  const visible = safe && src && failed !== src;
  return (
    <span
      className={`guest-image ${className}`}
      role={visible ? undefined : 'img'}
      aria-label={visible ? undefined : alt ? `${alt}: ${unavailable}` : unavailable}
    >
      {visible ? (
        <img
          src={src}
          alt={alt}
          style={fit ? { objectFit: fit } : undefined}
          width="640"
          height="640"
          loading={loading}
          decoding="async"
          onError={() => setFailed(src)}
        />
      ) : (
        <span className="guest-image__fallback" aria-hidden="true">
          {unavailable}
        </span>
      )}
    </span>
  );
}
