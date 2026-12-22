import { useRef, useState, useEffect } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  X,
  Check,
  ConciergeBell,
  GlassWater,
  Utensils,
} from 'lucide-react';
import { MenuPhoto } from './mobile-menu.js';
import type { Item } from './page.js';
import { menuLabels, type Section } from '../../desktop/menus.js';
import './category-tab.css';

export const categoryKey = (item: Item) =>
  item.category?.id ?? (item.serviceType ? 'service-' + item.serviceType : 'uncategorised');

// Use images from this menu and outlet only. The POS image cache and offline
// service illustrations work the same way here as on the product tiles.
export function categoryTiles(items: Item[]) {
  const groups = new Map<string, { id: string; name: string; photo: Item; count: number }>();
  for (const item of items) {
    const id = categoryKey(item);
    const found = groups.get(id);
    if (found) {
      found.count++;
      if (!found.photo.imageUrl && item.imageUrl) found.photo = item;
    } else
      groups.set(id, {
        id,
        name:
          item.category?.name ??
          (item.serviceType
            ? item.serviceType.replace(/^./, (c) => c.toUpperCase())
            : 'Other items'),
        photo: item,
        count: 1,
      });
  }
  return [...groups.values()];
}

export function CategoryTab({
  items,
  active,
  selected,
  choose,
}: {
  items: Item[];
  active?: Section;
  selected: string;
  choose: (id: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    function position() {
      const button = trigger.current,
        panel = dialog.current;
      if (!button || !panel) return;
      const box = button.getBoundingClientRect();
      const right =
        button.closest('.pos-frame')?.getBoundingClientRect().right ?? window.innerWidth - 8;
      panel.style.left = Math.max(0, box.left) + 'px';
      panel.style.top = box.top + box.height / 2 + 'px';
      panel.style.width = right - box.left + 'px';
      if (row.current) {
        const count = Math.max(1, Math.floor((row.current.clientWidth + 2) / 118));
        row.current.style.setProperty('--category-count', String(count));
      }
    }
    const panel = dialog.current;
    panel?.showModal();
    position();
    const current = row.current?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (current) current.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    else if (row.current) row.current.scrollLeft = 0;
    window.addEventListener('resize', position);
    return () => window.removeEventListener('resize', position);
  }, [open]);
  function scroll(direction: number) {
    const el = row.current;
    if (el) el.scrollBy({ left: direction * (el.clientWidth + 2), behavior: 'smooth' });
  }
  const tiles = categoryTiles(items);
  if (!active || !tiles.length) return null;
  const Symbol =
    active === 'services' ? ConciergeBell : active === 'drinks' ? GlassWater : Utensils;
  function pick(id: string) {
    dialog.current?.close();
    choose(id);
  }
  return (
    <>
      <button
        className="category-float"
        type="button"
        aria-label="Browse categories"
        aria-haspopup="dialog"
        ref={trigger}
        title="Browse categories"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <LayoutGrid size={19} />
      </button>
      <dialog
        ref={dialog}
        className="category-panel"
        onClose={() => setOpen(false)}
        aria-label="Browse categories"
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <div className="category-strip">
          <button
            type="button"
            className="category-close"
            aria-label="Close categories"
            onClick={() => dialog.current?.close()}
          >
            <X size={22} />
          </button>
          <button
            type="button"
            className="category-scroll"
            aria-label="Previous categories"
            onClick={() => scroll(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          <div ref={row} className="category-row" role="group" aria-label={menuLabels[active]}>
            <button
              className="all-category"
              type="button"
              aria-pressed={!selected}
              onClick={() => pick('')}
            >
              <span className="mobile-photo">
                <LayoutGrid size={28} />
              </span>
              <strong>All items</strong>
              <small>{menuLabels[active]}</small>
            </button>
            {tiles.map((t) => (
              <button
                type="button"
                key={t.id}
                aria-pressed={selected === t.id}
                onClick={() => pick(t.id)}
              >
                {t.photo.imageUrl ? (
                  <MenuPhoto product={t.photo} />
                ) : (
                  <span className="mobile-photo">
                    <Symbol />
                  </span>
                )}
                <strong>{t.name}</strong>
                <small>
                  {t.count} {t.count === 1 ? 'item' : 'items'}
                </small>
                {selected === t.id && <Check size={18} />}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="category-scroll"
            aria-label="Next categories"
            onClick={() => scroll(1)}
          >
            <ChevronRight size={20} />
          </button>
        </div>
      </dialog>
    </>
  );
}
