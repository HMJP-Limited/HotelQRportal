'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { LanguageTag } from '@hotelqr/contracts';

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

  useEffect(() => setHydrated(true), []);

  return (
    <label className="language-select">
      <span className="sr-only">Language</span>
      <select
        value={language}
        disabled={!hydrated || busy}
        aria-label="Language"
        onChange={async (event) => {
          const selected = event.target.value as LanguageTag;
          setBusy(true);
          try {
            const response = await fetch('/api/v1/session/language', {
              method: 'PATCH',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ language: selected }),
            });
            if (response.ok) {
              const url = new URL(window.location.href);
              url.searchParams.set('lang', selected);
              router.replace(`${url.pathname}${url.search}`);
              router.refresh();
            }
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
  );
}
