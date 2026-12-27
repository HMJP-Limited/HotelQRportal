import { useSyncExternalStore } from 'react';
import { PosHeaderLayoutSchema, defaultPosHeaderLayout } from '@hotelqr/contracts';
import { pos } from './bridge.js';
import './window-header.css';

export const captionId = 'pos-window-caption';
function readLayout() {
  const layout =
    PosHeaderLayoutSchema.safeParse(pos?.headerLayout?.()).data ?? defaultPosHeaderLayout;
  return layout === 'title_bar' && !pos?.windowOverlay ? defaultPosHeaderLayout : layout;
}
function subscribe(notify: () => void) {
  return pos?.onHeaderLayout?.(notify) ?? (() => {});
}
export function usePosHeaderLayout() {
  return useSyncExternalStore(subscribe, readLayout, () => defaultPosHeaderLayout);
}
export function mountPosWindowCaption() {
  if (!pos?.windowOverlay) return;
  document.documentElement.dataset.posCaption = 'true';
  const caption = document.createElement('div');
  caption.id = captionId;
  const title = document.createElement('span');
  title.className = 'pos-window-name';
  title.textContent = 'LadyLynx POS v' + pos.version;
  caption.append(title);
  document.body.prepend(caption);
}
