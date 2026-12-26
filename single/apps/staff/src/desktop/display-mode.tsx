import { Sun, Moon } from 'lucide-react';
import { chooseDisplayMode, useDisplayMode } from '../lib/appearance.js';
import './display-mode.css';
export function DisplayMode({ floating = false }: { floating?: boolean }) {
  const preference = useDisplayMode();
  if (floating && !window.hotelPOS) return null;
  const dark = preference
    ? preference === 'dark'
    : document.documentElement.dataset.posMode === 'dark';
  const title = dark ? 'Switch to light mode' : 'Switch to dark mode';
  return (
    <button
      type="button"
      className={floating ? 'pos-mode-floating' : 'staff-shell-icon pos-mode'}
      title={title}
      aria-label={title}
      onClick={() => chooseDisplayMode(dark ? 'light' : 'dark')}
    >
      {dark ? <Sun aria-hidden /> : <Moon aria-hidden />}
      {!floating && <span>{title}</span>}
    </button>
  );
}
