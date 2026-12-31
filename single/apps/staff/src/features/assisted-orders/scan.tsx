import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Barcode, Camera, CheckCircle2, CircleAlert, X } from 'lucide-react';
import { expandUpce, resolveScan, retailCode } from '@hotelqr/contracts';
import type { Item, Outlet } from './page.js';
import { api } from '../../lib/api.js';
import './scan.css';

type Sale = {
  items: Item[];
  currency?: string;
  outlet?: Outlet;
  enabled: boolean;
  record: boolean;
  input: RefObject<HTMLInputElement | null>;
  add: (item: Item, units: number, link?: string, sku?: string) => void | Promise<void | false>;
};
const modalOpen = () => document.querySelector('dialog[open],[aria-modal=true]');
let audio: AudioContext | undefined;
function signal(ok: boolean) {
  try {
    audio ??= new AudioContext();
    const ctx = audio;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    const wave = ctx.createOscillator(),
      gain = ctx.createGain(),
      now = ctx.currentTime;
    wave.type = ok ? 'sine' : 'triangle';
    wave.frequency.setValueAtTime(ok ? 880 : 310, now);
    wave.frequency.setValueAtTime(ok ? 1320 : 170, now + 0.08);
    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (ok ? 0.22 : 0.4));
    wave.connect(gain).connect(ctx.destination);
    wave.start();
    wave.stop(now + 0.41);
  } catch {
    /* The visual confirmation remains available without audio. */
  }
}

type Choice = { code: string; outlet: string; first: Item; second: Item; link?: string };
export function useSalesScanner({ items, currency, outlet, enabled, record, input, add }: Sale) {
  const [choice, choose] = useState<Choice>();
  const [camera, showCamera] = useState(false);
  const [notice, tell] = useState<{ ok: boolean; text: string }>();
  const ready = enabled && !!outlet?.open;
  function focus() {
    requestAnimationFrame(() => {
      if (!modalOpen() && input.current?.isConnected) {
        input.current.focus({ preventScroll: true });
        input.current.select();
      }
    });
  }
  function notify(ok: boolean, text: string) {
    tell({ ok, text });
    signal(ok);
  }
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => tell(undefined), notice.ok ? 1650 : 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    choose(undefined);
    showCamera(false);
    tell(undefined);
  }, [outlet?.id, ready]);
  function scan(raw: string, selected?: Choice, unit?: string) {
    if (!ready || !outlet) return;
    const code = raw.trim();
    const found = resolveScan(items, code);
    if (!selected && record && navigator.onLine && retailCode(code) && code.length <= 64) {
      void api('/api/v1/staff/sku/' + outlet.propertyId, {
        method: 'POST',
        body: JSON.stringify({
          action: 'scan',
          outlet: outlet.id,
          code,
          result: found ? 'matched' : 'unknown',
        }),
      }).catch(() => {});
    }
    choose(undefined);
    showCamera(false);
    if (
      !found ||
      (selected &&
        (selected.outlet !== outlet.id ||
          selected.link !== found.scanLinkId ||
          selected.first.id !== found.item.id ||
          selected.second.id !== found.alternative?.id))
    ) {
      notify(false, 'No exact barcode or SKU match in this outlet.');
      focus();
      return;
    }
    if (found.alternative && !selected) {
      tell(undefined);
      choose({
        code,
        first: found.item,
        second: found.alternative,
        outlet: outlet.id,
        link: found.scanLinkId,
      });
      return;
    }
    const hit = unit && found.alternative?.id === unit ? found.alternative : found.item;
    const configure = hit.modifierGroups.length || hit.allergenTags.length || hit.serviceType;
    if (found.units > 1 && configure) {
      notify(false, 'Review this product manually before selling a pack.');
      focus();
      return;
    }
    void Promise.resolve(
      add(
        hit,
        found.units,
        found.scanLinkId,
        found.scanLinkId ? undefined : (hit.sku ?? undefined),
      ),
    ).then((ok) => {
      if (ok === false) return notify(false, 'Out of stock or unable to verify stock');
      notify(true, configure ? 'Review ' + hit.name : 'Added ' + found.units + ' × ' + hit.name);
    });
    if (!configure) focus();
  }
  const current = useRef(scan);
  current.current = scan;
  useEffect(() => {
    if (!ready || choice || camera) return;
    const active = document.activeElement;
    if (
      active instanceof HTMLSelectElement &&
      active.closest('.pos-desk,.assisted-service-field') &&
      !modalOpen()
    )
      input.current?.focus({ preventScroll: true });
    let code = '',
      last = 0;
    const onChange = (e: Event) => {
      const el = e.target;
      if (
        el instanceof HTMLSelectElement &&
        !modalOpen() &&
        el.closest('.pos-desk,.assisted-service-field') &&
        !el.multiple
      ) {
        // Leave normal typing, payment references and dialogs untouched.
        requestAnimationFrame(() => {
          if (document.activeElement === el && !modalOpen()) {
            input.current?.focus({ preventScroll: true });
            input.current?.select();
          }
        });
      }
    };
    function key(e: KeyboardEvent) {
      if (e.isComposing || e.repeat || e.metaKey || e.ctrlKey || modalOpen()) {
        code = '';
        return;
      }
      if (e.altKey && e.code === 'KeyB') {
        e.preventDefault();
        code = '';
        focus();
        return;
      }
      if (
        e.altKey ||
        (e.target instanceof HTMLElement &&
          e.target.closest('input,textarea,select,[contenteditable]'))
      ) {
        code = '';
        return;
      }
      if (e.key === 'Shift') return;
      const now = performance.now();
      if (now - last > 90) code = '';
      last = now;
      if (e.key === 'Enter' && code.length >= 3) {
        e.preventDefault();
        e.stopPropagation();
        current.current(code);
        code = '';
      } else code = e.key.length === 1 ? (code + e.key).slice(-160) : '';
    }
    window.addEventListener('keydown', key, true);
    window.addEventListener('change', onChange, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('change', onChange, true);
    };
  }, [ready, camera, choice, input]);
  const close = () => {
    choose(undefined);
    showCamera(false);
    focus();
  };
  const controls = (
    <div className="sale-reader">
      <button
        type="button"
        aria-keyshortcuts="Alt+B"
        className="reader-ready"
        onClick={focus}
        disabled={!ready}
        title="Focus the barcode field (Alt+B)"
        aria-label={ready ? 'Scanner ready' : 'Scanner paused'}
      >
        <Barcode size={21} />
        <span>{ready ? 'Scan ready' : 'Paused'}</span>
      </button>
      <button
        type="button"
        disabled={!ready}
        title="Scan with camera"
        aria-label="Scan with camera"
        onClick={() => {
          tell(undefined);
          showCamera(true);
        }}
      >
        <Camera size={19} />
      </button>
      {notice &&
        createPortal(
          <div role="status" className="scan-note" data-success={notice.ok}>
            {notice.ok ? <CheckCircle2 /> : <CircleAlert />}
            {notice.text}
          </div>,
          document.body,
        )}
      {ready &&
        (camera || choice) &&
        createPortal(
          <ScanDialog
            currency={currency ?? 'NGN'}
            close={close}
            choice={choice}
            select={(item) => {
              if (choice) scan(choice.code, choice, item.id);
            }}
            read={scan}
          />,
          document.body,
        )}
    </div>
  );
  return { scan, controls };
}

function ScanDialog({
  currency,
  close,
  choice,
  select,
  read,
}: {
  currency: string;
  close: () => void;
  choice?: Choice;
  select: (item: Item) => void;
  read: (code: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      className="scan-dialog"
      ref={ref}
      aria-label={choice ? 'Choose selling unit' : 'Scan with camera'}
      onCancel={close}
    >
      <header>
        <strong>{choice ? 'Choose selling unit' : 'Scan with camera'}</strong>
        <button type="button" aria-label="Close scanner" onClick={close}>
          <X size={20} />
        </button>
      </header>
      {choice ? (
        <>
          <p>Choose the product to add to this order.</p>
          {[choice.first, choice.second].map((i) => (
            <button className="scan-unit" key={i.id} type="button" onClick={() => select(i)}>
              <span>
                {i.name}
                <small>{i.sku}</small>
              </span>
              <b>
                {(Number(i.priceMinor) / 100).toLocaleString('en-NG', {
                  style: 'currency',
                  currency,
                  minimumFractionDigits: 2,
                })}
              </b>
            </button>
          ))}
        </>
      ) : (
        <CameraReader read={read} />
      )}
    </dialog>
  );
}

export function CameraReader({
  read,
  slip = false,
}: {
  read: (code: string) => void;
  slip?: boolean;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, fail] = useState(false);
  const cb = useRef(read);
  cb.current = read;
  useEffect(() => {
    let active = true,
      stream: MediaStream | undefined,
      timer = 0;
    const v = video.current!;
    const stop = () => {
      active = false;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      v.srcObject = null;
    };
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 960 } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        v.srcObject = stream;
        await v.play();
        // Local decoder works on Windows even without a native BarcodeDetector.
        const { BrowserMultiFormatReader, BarcodeFormat, DecodeHintType } =
          await import('@zxing/library');
        if (!active) return;
        const hints = slip ? new Map([[DecodeHintType.TRY_HARDER, true]]) : undefined;
        const reader = new BrowserMultiFormatReader(hints);
        function loop() {
          if (!active) return;
          let code = '';
          try {
            const result = reader.decode(v);
            code =
              result.getBarcodeFormat() === BarcodeFormat.UPC_E
                ? expandUpce(result.getText())
                : result.getText();
          } catch {
            /* No complete code in this frame. */
          }
          if (code) {
            stop();
            cb.current(code);
            return;
          }
          timer = window.setTimeout(loop, 220);
        }
        loop();
      } catch {
        if (active) {
          stop();
          fail(true);
        }
      }
    }
    void start();
    return stop;
  }, [slip]);
  return error ? (
    <p role="alert">
      Camera unavailable. Check camera access or use a USB scanner or enter the code manually.
    </p>
  ) : (
    <>
      <p>
        {slip
          ? 'Centre the slip barcode or QR code in the frame.'
          : 'Centre one product barcode in the frame.'}
      </p>
      <video
        muted
        playsInline
        ref={video}
        style={slip ? { width: '100%', maxWidth: 420 } : undefined}
        aria-label={slip ? 'Slip camera preview' : 'Product camera preview'}
      />
    </>
  );
}
