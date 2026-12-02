'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { LanguageTag } from '@hotelqr/contracts';
import { textDirection } from '@hotelqr/contracts';
import { guestClient } from '../lib/guest-client';

const labels: Partial<Record<LanguageTag, string>> = {
  en: 'English',
  'en-NG': 'English (Nigeria)',
  pcm: 'Naijá Pidgin',
  yo: 'Yorùbá',
  ha: 'Hausa',
  ig: 'Igbo',
  fr: 'Français',
  de: 'Deutsch',
  es: 'Español',
  'pt-BR': 'Português',
  'zh-CN': '中文',
  ja: '日本語',
  ar: 'العربية',
};

export function LanguageSwitcher({
  language,
  languages,
}: {
  language: LanguageTag;
  languages: LanguageTag[];
}) {
  const router = useRouter();
  const [hydrated, setHydrated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => setHydrated(true), []);
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = textDirection(language);
  }, [language]);

  return (
    <div className="menu-select-control">
      <label className="language-select">
        <span className="sr-only">Language</span>
        <select
          value={language}
          disabled={!hydrated || busy}
          aria-label="Language"
          onChange={async (event) => {
            const selected = event.target.value as LanguageTag;
            setBusy(true);
            setError('');
            try {
              await guestClient('session/language', {
                method: 'PATCH',
                body: JSON.stringify({ language: selected }),
              });
              const url = new URL(window.location.href);
              url.searchParams.set('lang', selected);
              router.replace(`${url.pathname}${url.search}`);
              router.refresh();
            } catch (reason) {
              setError(
                reason instanceof Error
                  ? reason.message
                  : 'Could not update language. Please retry.',
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {languages.map((entry) => (
            <option value={entry} key={entry}>
              {labels[entry] ?? entry}
            </option>
          ))}
        </select>
      </label>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
