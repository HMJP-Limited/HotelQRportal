import { useEffect, useRef, useState } from 'react';
import { expandUpce, resolveScan, retailCode } from '@hotelqr/contracts';
import type { Item, Outlet } from './page.js';
import { api } from '../../lib/api.js';
export function capture(
  code: string,
  items: Item[],
  o: Outlet | undefined,
  add: (item: Item, units: number,scanLinkId?:string) => void,
  warn: (v: string) => void,
  record = true,
) {
  const found = resolveScan(items, code);
  if (record && o && navigator.onLine && retailCode(code) && code.length <= 64)
    void api('/api/v1/staff/sku/' + o.propertyId, {
      method: 'POST',
      body: JSON.stringify({
        action: 'scan',
        outlet: o.id,
        code,
        result: found ? 'matched' : 'unknown',
      }),
    }).catch(() => {});
  if (!found) return warn('No exact barcode or SKU match in this outlet.');
  let chosen = found.item;
  if (found.alternative) {
    const unit = window.prompt(
      '1 · ' + chosen.name + '\n2 · ' + found.alternative.name + '\nChoose selling unit (1 or 2)',
    );
    if (unit !== '1' && unit !== '2') return;
    if (unit === '2') chosen = found.alternative;
  }
  if (found.units > 1 && (chosen.modifierGroups.length || chosen.allergenTags.length))
    return warn('Review this product manually before selling a pack.');
  add(chosen, found.units,found.scanLinkId);
}
export function useReader(enabled: boolean, submit: (v: string) => void) {
  const ref = useRef(submit);
  ref.current = submit;
  useEffect(() => {
    if (!enabled) return;
    let code = '',
      last = 0;
    function key(e: KeyboardEvent) {
      if (
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.isComposing ||
        e.repeat ||
        document.querySelector('dialog[open],[aria-modal=true]') ||
        (e.target instanceof HTMLElement &&
          e.target.closest('input,textarea,select,[contenteditable]'))
      ) {
        code = '';
        return;
      }
      const now = performance.now();
      if (now - last > 90) code = '';
      last = now;
      if (e.key === 'Enter' && code.length >= 4) {
        e.preventDefault();
        e.stopPropagation();
        ref.current(code);
        code = '';
      } else code = e.key.length === 1 ? (code + e.key).slice(-160) : '';
    }
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [enabled]);
}
type Detector = {
  detect: (v: HTMLVideoElement) => Promise<{ rawValue: string; format: string }[]>;
};
export function CameraScan({ read }: { read: (code: string) => void }) {
  const [open, toggle] = useState(false),
    video = useRef<HTMLVideoElement>(null);
  const D = (window as Window & { BarcodeDetector?: new () => Detector }).BarcodeDetector;
  const cb = useRef(read);
  cb.current = read;
  useEffect(() => {
    if (!open || !D) return;
    let active = true,
      stream: MediaStream | undefined,
      timer = 0;
    const close = () => {
      active = false;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    async function start() {
      try {
        const scanner = new D!();
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (!active || !video.current) return close();
        const v = video.current;
        v.srcObject = stream;
        await v.play();
        async function loop() {
          if (!active) return;
          const [hit] = await scanner.detect(v).catch(() => []);
          if (!active) return;
          if (hit) {
            close();
            toggle(false);
            cb.current(hit.format === 'upc_e' ? expandUpce(hit.rawValue) : hit.rawValue);
          } else timer = window.setTimeout(loop, 175);
        }
        await loop();
      } catch {
        if (active) {
          toggle(false);
          alert('Camera unavailable. Use a scanner or enter the barcode.');
        }
        close();
      }
    }
    void start();
    return close;
  }, [open, D]);
  if (!D) return null;
  return (
    <>
      <button type="button" className="ops-button" onClick={() => toggle(!open)}>
        {open ? 'Close camera' : 'Scan product'}
      </button>
      {open && <video style={{ width: '100%', maxHeight: 260 }} muted playsInline ref={video} />}
    </>
  );
}
