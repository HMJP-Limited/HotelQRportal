'use client';
import { useId, useRef, useState } from 'react';
import { MenuIcon } from './menu-icon';

export function CategoryPicker({
  disabled,
  language,
  options,
  counts,
  selected,
  select,
}: {
  disabled: boolean;
  language: string;
  options: { id: string; name: string }[];
  counts: Record<string, number>;
  selected: string;
  select: (id: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    field = useRef<HTMLInputElement>(null);
  const title = useId(),
    [query, setQuery] = useState('');
  const ar = language === 'ar',
    label = ar ? 'الأقسام' : 'Categories',
    search = ar ? 'البحث عن قسم' : language === 'pcm' ? 'Find category' : 'Search categories';
  const normalise = (text: string) =>
    text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase().trim();
  const matches = options.filter((o) => normalise(o.name).includes(normalise(query)));
  return (
    <>
      <button
        disabled={disabled}
        className="menu-categories-trigger"
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        onClick={() => {
          setQuery('');
          dialog.current?.showModal();
          field.current?.focus();
        }}
      >
        <MenuIcon name="categories" />
        <span>{label}</span>
      </button>
      <dialog
        ref={dialog}
        className="menu-category-picker"
        aria-labelledby={title}
        onClick={(e) => {
          if (e.target === dialog.current) {
            const bounds = dialog.current.getBoundingClientRect();
            if (
              e.clientX < bounds.left ||
              e.clientX > bounds.right ||
              e.clientY < bounds.top ||
              e.clientY > bounds.bottom
            )
              dialog.current.close();
          }
        }}
      >
        <header>
          <h2 id={title}>{label}</h2>
          <button
            type="button"
            aria-label={ar ? 'إغلاق' : 'Close categories'}
            onClick={() => dialog.current?.close()}
          >
            <MenuIcon name="close" />
          </button>
        </header>
        <input
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              dialog.current?.close();
            }
          }}
          ref={field}
          type="search"
          aria-label={search}
          placeholder={search}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div>
          {matches.map((o) => (
            <button
              type="button"
              key={o.id}
              aria-pressed={o.id === selected}
              onClick={() => {
                select(o.id);
                dialog.current?.close();
              }}
            >
              <span>{o.name}</span>
              <small>{counts[o.id] ?? 0}</small>
            </button>
          ))}
        </div>
        {!matches.length && (
          <p role="status">
            {ar
              ? 'لا توجد أقسام مطابقة'
              : language === 'pcm'
                ? 'No category match'
                : 'No matching categories'}
          </p>
        )}
      </dialog>
    </>
  );
}
