'use client';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { GuestLogo, type GuestLogoBrand } from './guest-logo';
import { orderingLink } from '../lib/ordering-link';

type Detector = { detect(source: ImageBitmap): Promise<Array<{ rawValue: string }>> };
type DetectorConstructor = {
  new (options: { formats: string[] }): Detector;
  getSupportedFormats?: () => Promise<string[]>;
};
function Icon({
  name,
}: {
  name: 'scan' | 'arrow' | 'help' | 'check' | 'phone' | 'plate' | 'pin' | 'link';
}) {
  const paths = {
    scan: 'M4 8V4h4m8 0h4v4m0 8v4h-4M8 20H4v-4M4 12h16',
    arrow: 'M5 12h14m-6-6 6 6-6 6',
    help: 'M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2-3 4m0 3h.01',
    check: 'm5 12 4 4L19 6',
    phone: 'M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2 14h4',
    plate: 'M4 12a8 8 0 1 1 16 0 8 8 0 0 1-16 0Zm4 0a4 4 0 1 1 8 0 4 4 0 0 1-8 0Z',
    pin: 'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Zm-9 0a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z',
    link: 'm10 13 4-4m-6 6-1 1a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0m2 0 1-1a3 3 0 0 1 4 4l-4 4a3 3 0 0 1-4 0',
  };
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function QrEntry({ brand, tagline }: { brand: GuestLogoBrand; tagline?: string }) {
  const [canScan, setCanScan] = useState(false),
    [isPhone, setIsPhone] = useState(false),
    [linkOpen, setLinkOpen] = useState(false),
    [helpOpen, setHelpOpen] = useState(false),
    [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const linkInput = useRef<HTMLInputElement>(null),
    fileInput = useRef<HTMLInputElement>(null),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const media = matchMedia('(max-width: 640px)'),
      pointer = matchMedia('(pointer: coarse)');
    const update = () => setIsPhone(media.matches || pointer.matches);
    update();
    media.addEventListener('change', update);
    pointer.addEventListener('change', update);
    const detector = (globalThis as typeof globalThis & { BarcodeDetector?: DetectorConstructor })
      .BarcodeDetector;
    if (detector && 'createImageBitmap' in globalThis) {
      void (
        detector.getSupportedFormats ? detector.getSupportedFormats() : Promise.resolve(['qr_code'])
      )
        .then((formats) => {
          if (mounted.current) setCanScan(formats.includes('qr_code'));
        })
        .catch(() => undefined);
    }
    return () => {
      mounted.current = false;
      media.removeEventListener('change', update);
      pointer.removeEventListener('change', update);
    };
  }, []);
  useEffect(() => {
    if (linkOpen) linkInput.current?.focus();
  }, [linkOpen]);
  function openReference(value: string) {
    const result = orderingLink(value, location.origin);
    if ('error' in result) {
      setFeedback({ text: result.error, error: true });
      return;
    }
    setFeedback({ text: 'Opening your menu…', error: false });
    window.location.assign(result.url);
  }
  async function scanPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || busy) return;
    if (!file.type.startsWith('image/') || file.size > 12 * 1024 * 1024) {
      setFeedback({ text: 'Choose a clear QR card photo smaller than 12 MB.', error: true });
      return;
    }
    const DetectorClass = (
      globalThis as typeof globalThis & { BarcodeDetector?: DetectorConstructor }
    ).BarcodeDetector;
    if (!DetectorClass) {
      setCanScan(false);
      return;
    }
    setBusy(true);
    setFeedback({ text: 'Reading your QR card…', error: false });
    let image: ImageBitmap | undefined;
    try {
      image = await createImageBitmap(file);
      const results = await new DetectorClass({ formats: ['qr_code'] }).detect(image);
      if (!mounted.current) return;
      const result = results.find((value) => value.rawValue);
      if (result) openReference(result.rawValue);
      else
        setFeedback({
          text: 'No QR code found. Try a clearer photo, or paste your ordering link below.',
          error: true,
        });
    } catch {
      if (mounted.current)
        setFeedback({
          text: 'We couldn’t read that photo. Try again, use your phone’s Camera app, or paste the link.',
          error: true,
        });
    } finally {
      image?.close();
      if (mounted.current) setBusy(false);
    }
  }
  function submitLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy) openReference(linkInput.current?.value ?? '');
  }
  return (
    <main className="guest-entry">
      <div className="guest-entry__shell">
        <header className="guest-entry__header">
          <GuestLogo brand={brand} />
          <a href="#ordering-help" onClick={() => setHelpOpen(true)}>
            <Icon name="help" />
            <span>Need a hand?</span>
          </a>
        </header>
        <div className="guest-entry__layout">
          <section className="guest-entry__welcome" aria-labelledby="entry-title">
            <p className="guest-entry__eyebrow">
              <span />
              Guest ordering
            </p>
            <h1 id="entry-title">
              A little comfort.
              <br />
              <span>A few taps away.</span>
            </h1>
            <p className="guest-entry__intro">
              Good food, enjoyed your way. Scan the QR card where you are to explore your hotel’s
              menu and place an order.
            </p>
            <div className="guest-entry__hotel">
              <span className="guest-entry__hotel-line" />
              <div>
                <strong>{brand.hotelName}</strong>
                {tagline && <p>{tagline}</p>}
              </div>
            </div>
          </section>
          <section
            className="guest-entry__panel"
            aria-labelledby="entry-panel-title"
            aria-busy={busy}
          >
            <div className="guest-entry__panel-top">
              <span className="guest-entry__scan-icon">
                <Icon name="scan" />
              </span>
              <span>Start here</span>
            </div>
            <h2 id="entry-panel-title">Open your menu</h2>
            <p className="guest-entry__panel-copy">
              Your hotel’s QR card takes you to the right menu for your location.
            </p>
            {canScan ? (
              <div className="guest-entry__scanner">
                <button
                  type="button"
                  className="guest-entry__primary"
                  disabled={busy}
                  onClick={() => fileInput.current?.click()}
                >
                  <Icon name="scan" />
                  {busy
                    ? 'Reading your card…'
                    : isPhone
                      ? 'Scan your QR card'
                      : 'Choose a QR card photo'}
                  <Icon name="arrow" />
                </button>
                <input
                  ref={fileInput}
                  type="file"
                  hidden
                  aria-label="QR card photo"
                  accept="image/*"
                  capture={isPhone ? 'environment' : undefined}
                  onChange={scanPhoto}
                />
                <p>Choose a clear photo. It is read on this device.</p>
              </div>
            ) : (
              <div className="guest-entry__instructions">
                <div>
                  <Icon name="phone" />
                  <strong>Use your phone’s Camera app</strong>
                </div>
                <ol>
                  <li>
                    <span>1</span>Open the camera on your phone.
                  </li>
                  <li>
                    <span>2</span>Point it at the hotel’s QR card.
                  </li>
                  <li>
                    <span>3</span>Tap the link that appears to open your menu.
                  </li>
                </ol>
              </div>
            )}
            <div className="guest-entry__divider">
              <span />
              or
              <span />
            </div>
            <button
              type="button"
              className="guest-entry__secondary"
              aria-expanded={linkOpen}
              aria-controls="entry-link-form"
              onClick={() => {
                setLinkOpen((value) => !value);
                setFeedback(null);
              }}
            >
              <Icon name="link" />I have an ordering link
              <Icon name="arrow" />
            </button>
            {linkOpen && (
              <form id="entry-link-form" className="guest-entry__link-form" onSubmit={submitLink}>
                <label htmlFor="entry-link">Ordering link</label>
                <input
                  ref={linkInput}
                  id="entry-link"
                  type="text"
                  inputMode="url"
                  autoComplete="off"
                  placeholder="Paste the link from your QR card"
                  maxLength={4096}
                  required
                  disabled={busy}
                />
                <button type="submit" className="guest-entry__primary" disabled={busy}>
                  Continue to menu
                  <Icon name="arrow" />
                </button>
              </form>
            )}
            {feedback && (
              <p
                role={feedback.error ? 'alert' : 'status'}
                className={`guest-entry__feedback ${feedback.error ? 'is-error' : ''}`}
              >
                {feedback.text}
              </p>
            )}
            <p className="guest-entry__assurance">
              <Icon name="check" />
              No app. No account. Just your next order.
            </p>
          </section>
          <ol className="guest-entry__journey" aria-label="How ordering works">
            <li>
              <span>
                <Icon name="scan" />
              </span>
              <div>
                <strong>Scan your card</strong>
                <p>Use the card at your room or table.</p>
              </div>
            </li>
            <li>
              <span>
                <Icon name="plate" />
              </span>
              <div>
                <strong>Find your favourite</strong>
                <p>Explore the menu at your own pace.</p>
              </div>
            </li>
            <li>
              <span>
                <Icon name="pin" />
              </span>
              <div>
                <strong>Make yourself comfortable</strong>
                <p>Your card identifies your ordering location.</p>
              </div>
            </li>
          </ol>
        </div>
        <footer className="guest-entry__footer">
          <p>
            Ordering at <strong>{brand.hotelName}</strong>
          </p>
          <details
            id="ordering-help"
            open={helpOpen}
            onToggle={(event) => setHelpOpen(event.currentTarget.open)}
          >
            <summary>
              Help with ordering
              <Icon name="help" />
            </summary>
            <div>
              <h2>Can’t find a QR card?</h2>
              <p>
                Ask reception or a member of the hotel team for the ordering card for your room or
                table.
              </p>
              <p>
                If a card won’t scan, try your phone’s Camera app in good light. You can also copy
                its ordering link and paste it above.
              </p>
            </div>
          </details>
        </footer>
      </div>
    </main>
  );
}
