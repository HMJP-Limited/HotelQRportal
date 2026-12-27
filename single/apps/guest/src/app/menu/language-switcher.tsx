'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import type { LanguageTag } from '@hotelqr/contracts';
import { textDirection } from '@hotelqr/contracts/guest-menu';
import { LanguagePicker } from './language-picker';
import type { GuestPresentation } from '@hotelqr/contracts';
import { guestClient } from '../lib/guest-client';

export function LanguageSwitcher({
  language,
  languages,
  design,
}: {
  language: LanguageTag;
  languages: LanguageTag[];
  design: GuestPresentation['languageSwitcher'];
}) {
  const router = useRouter();
  const [hydrated, setHydrated] = useState(false);
  const [navigating, startNavigation] = useTransition();
  const [selection, setSelection] = useState(language);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => setHydrated(true), []);
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = textDirection(language);
  }, [language]);

  return (
    <div className="menu-select-control">
      <LanguagePicker
        design={design}
        language={busy || navigating ? selection : language}
        languages={languages}
        disabled={!hydrated || busy || navigating}
        onChange={async (selected) => {
          setSelection(selected);
          setBusy(true);
          setError('');
          try {
            await guestClient('session/language', {
              method: 'PATCH',
              body: JSON.stringify({ language: selected }),
            });
            const url = new URL(window.location.href);
            url.searchParams.set('lang', selected);
            startNavigation(() => router.replace(url.pathname + url.search, { scroll: false }));
          } catch (reason) {
            setError(
              reason instanceof Error ? reason.message : 'Could not update language. Please retry.',
            );
          } finally {
            setBusy(false);
          }
        }}
      />
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
