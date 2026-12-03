'use client';
import { useEffect, useRef, useState, useId } from 'react';
import type { GuestPresentation, LanguageTag } from '@hotelqr/contracts';
import { MenuIcon } from './menu-icon';
import './language-picker.css';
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

export function LanguagePicker({
  design,
  language,
  languages,
  disabled,
  onChange,
}: {
  design: GuestPresentation['languageSwitcher'];
  language: LanguageTag;
  languages: LanguageTag[];
  disabled?: boolean;
  onChange: (lang: LanguageTag) => void;
}) {
  const [expanded, setExpanded] = useState(false),
    [query, setQuery] = useState('');
  const trigger = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLDialogElement>(null);
  const id = useId(),
    arabic = language === 'ar',
    title = arabic ? 'اللغة' : 'Language';
  const modal = ['sheet', 'dropdown', 'search'].includes(design);
  function close() {
    panel.current?.close();
    setExpanded(false);
    setQuery('');
  }
  useEffect(() => {
    setExpanded(false);
    setQuery('');
    panel.current?.close();
  }, [design]);
  function toggle() {
    if (expanded) {
      close();
      return;
    }
    setExpanded(true);
    if (modal) {
      const d = panel.current,
        r = trigger.current?.getBoundingClientRect();
      if (d && r) {
        const width = Math.min(300, window.innerWidth - 24);
        d.style.setProperty(
          '--anchor-left',
          Math.max(12, Math.min(r.right - width, window.innerWidth - width - 12)) + 'px',
        );
        d.style.setProperty(
          '--anchor-top',
          Math.max(12, Math.min(r.bottom + 6, window.innerHeight - 225)) + 'px',
        );
        d.showModal();
      }
    }
  }
  function choose(lang: LanguageTag) {
    close();
    if (lang !== language) onChange(lang);
  }
  const options = languages.filter((entry) =>
    (entry + ' ' + (labels[entry] ?? entry))
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
  );
  function choices() {
    return (
      <div className="hq-language-options" role="group" aria-label={title}>
        {options.map((entry) => (
          <button
            key={entry}
            type="button"
            disabled={disabled}
            aria-pressed={language === entry}
            onClick={() => choose(entry)}
          >
            <span lang={entry} dir="auto">
              {labels[entry] ?? entry}
            </span>
            {language === entry && <MenuIcon name="check" />}
          </button>
        ))}
        {!options.length && (
          <p role="status">{arabic ? 'لا توجد نتائج' : 'No matching languages'}</p>
        )}
      </div>
    );
  }
  return (
    <div className="hq-language" data-picker={design}>
      {design === 'native' ? (
        <label className="language-select">
          <MenuIcon name="globe" />
          <select
            aria-label={title}
            value={language}
            disabled={disabled}
            onChange={(e) => choose(e.target.value as LanguageTag)}
          >
            {languages.map((entry) => (
              <option key={entry} value={entry} lang={entry}>
                {labels[entry] ?? entry}
              </option>
            ))}
          </select>
          <MenuIcon name="chevron" />
        </label>
      ) : design === 'tabs' ? (
        choices()
      ) : (
        <>
          <button
            ref={trigger}
            type="button"
            className="hq-language-trigger"
            aria-label={title + ' · ' + (labels[language] ?? language)}
            aria-expanded={expanded}
            aria-controls={id}
            aria-haspopup={modal ? 'dialog' : undefined}
            disabled={disabled}
            onClick={toggle}
          >
            <MenuIcon name="globe" />
            <span>
              {design === 'sheet'
                ? language.split('-')[0].toUpperCase()
                : (labels[language] ?? language)}
            </span>
            <MenuIcon name="chevron" />
          </button>
          {modal ? (
            <dialog
              className="hq-language-panel"
              data-mode={design}
              id={id}
              ref={panel}
              aria-label={title}
              onClose={() => {
                setExpanded(false);
                setQuery('');
              }}
              onClick={(e) => {
                if (e.target === panel.current) {
                  const r = e.currentTarget.getBoundingClientRect();
                  if (
                    e.clientX < r.left ||
                    e.clientX > r.right ||
                    e.clientY < r.top ||
                    e.clientY > r.bottom
                  )
                    close();
                }
              }}
            >
              <div className="hq-language-heading">
                <strong>{title}</strong>
                <button
                  type="button"
                  onClick={close}
                  aria-label={arabic ? 'إغلاق' : 'Close language picker'}
                >
                  <MenuIcon name="close" />
                </button>
              </div>
              {design === 'search' && (
                <input
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.preventDefault();
                  }}
                  type="search"
                  aria-label={arabic ? 'البحث عن لغة' : 'Search languages'}
                  placeholder={arabic ? 'البحث عن لغة' : 'Search languages'}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              )}
              {choices()}
            </dialog>
          ) : (
            <div hidden={!expanded} id={id}>
              {choices()}
            </div>
          )}
        </>
      )}
    </div>
  );
}
