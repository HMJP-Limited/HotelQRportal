'use client';

import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';

type BarcodeResult = { rawValue: string };
type BarcodeDetectorInstance = {
  detect(source: ImageBitmap): Promise<BarcodeResult[]>;
};
type BarcodeDetectorConstructor = new (options: { formats: string[] }) => BarcodeDetectorInstance;

export default function Home() {
  const [isPhone, setIsPhone] = useState(false);
  const [canScanPhoto, setCanScanPhoto] = useState(false);
  const [showLinkForm, setShowLinkForm] = useState(false);
  const [feedback, setFeedback] = useState('');
  const linkInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const narrowScreen = window.matchMedia('(max-width: 40rem)');
    const coarsePointer = window.matchMedia('(pointer: coarse)');
    setIsPhone(narrowScreen.matches || coarsePointer.matches);
    setCanScanPhoto('BarcodeDetector' in globalThis && 'createImageBitmap' in globalThis);
  }, []);

  const useBuiltInScanner = isPhone && canScanPhoto;

  function openGuestReference(value: string) {
    const rawValue = value.trim();
    if (!rawValue) {
      setFeedback('Enter a HotelQR link or scan the card near you.');
      return;
    }

    let destination: URL;
    try {
      destination = rawValue.startsWith('v1.')
        ? new URL(`/r/${encodeURIComponent(rawValue)}`, window.location.origin)
        : new URL(rawValue, window.location.origin);
    } catch {
      setFeedback('That does not look like a HotelQR link. Please try again.');
      return;
    }

    const isGuestRoute = /^\/r\/[^/]+\/?$/.test(destination.pathname);
    if (destination.origin !== window.location.origin || !isGuestRoute) {
      setFeedback('Use a HotelQR link for this hotel.');
      return;
    }

    setFeedback('Opening your menu…');
    window.location.assign(destination.toString());
  }

  async function scanPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const detectorConstructor = (
      globalThis as typeof globalThis & { BarcodeDetector?: BarcodeDetectorConstructor }
    ).BarcodeDetector;
    if (!detectorConstructor) {
      setFeedback(
        'Your browser cannot read the photo here. Open your Camera app and point it at the QR card instead.',
      );
      return;
    }

    setFeedback('Reading the QR code…');
    let image: ImageBitmap | undefined;
    try {
      image = await createImageBitmap(file);
      const detector = new detectorConstructor({ formats: ['qr_code'] });
      const [result] = await detector.detect(image);
      if (!result?.rawValue) {
        setFeedback('No QR code was found. Hold the camera steady and try again.');
        return;
      }
      openGuestReference(result.rawValue);
    } catch {
      setFeedback('We could not read that QR code. Try again or use your Camera app.');
    } finally {
      image?.close();
    }
  }

  function submitLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    openGuestReference(linkInput.current?.value ?? '');
  }

  function revealLinkForm() {
    setShowLinkForm((visible) => {
      const nextValue = !visible;
      if (nextValue) window.setTimeout(() => linkInput.current?.focus(), 0);
      return nextValue;
    });
    setFeedback('');
  }

  return (
    <main className="qr-entry">
      <div className="qr-entry__shell">
        <header className="qr-entry__topbar">
          <div className="qr-entry__brand" aria-label="HotelQR">
            <span className="qr-entry__brandmark" aria-hidden="true">
              <span />
            </span>
            <span>HotelQR</span>
          </div>
          <a className="qr-entry__help-link" href="#scan-help">
            Need help? Ask the hotel
          </a>
        </header>

        <div className="qr-entry__main">
          <section className="qr-entry__introduction" aria-labelledby="qr-entry-title">
            <p className="qr-entry__eyebrow">Ordering around the hotel</p>
            <h1 id="qr-entry-title">Your menu is one scan away.</h1>
            <p className="qr-entry__lead">
              Scan the HotelQR card where you are. We’ll open the right menu and automatically use
              your room, table, or poolside location.
            </p>
            <ul className="qr-entry__locations" aria-label="Available hotel locations">
              <li>In your room</li>
              <li>By the pool</li>
              <li>At your table</li>
            </ul>
          </section>

          <section className="qr-entry__scan-card" aria-labelledby="scan-card-title">
            <p className="qr-entry__device-status">
              <span aria-hidden="true">●</span>
              {isPhone ? 'You’re on a phone' : 'You’re on a computer'}
            </p>
            <h2 id="scan-card-title">
              {useBuiltInScanner ? 'Scan the QR card near you' : 'Use your phone’s camera'}
            </h2>
            <p className="qr-entry__card-lead">
              {useBuiltInScanner
                ? 'Allow camera access when prompted.'
                : 'No app or account needed.'}
            </p>

            <div className="qr-entry__guide">
              <div className="qr-entry__art" aria-hidden="true">
                <span className="qr-entry__scan-corners" />
                <span className="qr-entry__qr" />
              </div>
              <ol>
                <li>
                  <span>1</span>
                  {useBuiltInScanner
                    ? 'Tap “Open camera” below.'
                    : 'Open the Camera app on your phone.'}
                </li>
                <li>
                  <span>2</span>
                  Point it at the HotelQR card near you.
                </li>
                <li>
                  <span>3</span>
                  {useBuiltInScanner
                    ? 'Take a clear photo of the QR code.'
                    : 'Tap the banner to open your menu.'}
                </li>
              </ol>
            </div>

            {useBuiltInScanner ? (
              <label className="qr-entry__camera-button" htmlFor="qr-entry-camera">
                <span aria-hidden="true">⌁</span>
                Open camera to scan
                <input
                  id="qr-entry-camera"
                  className="sr-only"
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={scanPhoto}
                />
              </label>
            ) : null}

            <div className="qr-entry__fallback">
              <button
                type="button"
                className="qr-entry__text-button"
                aria-expanded={showLinkForm}
                aria-controls="qr-entry-link-form"
                onClick={revealLinkForm}
              >
                Can’t scan? Paste your HotelQR link
              </button>
              <form
                id="qr-entry-link-form"
                className="qr-entry__link-form"
                hidden={!showLinkForm}
                onSubmit={submitLink}
              >
                <label htmlFor="qr-entry-link">HotelQR link or signed reference</label>
                <div>
                  <input
                    id="qr-entry-link"
                    ref={linkInput}
                    type="text"
                    inputMode="url"
                    autoComplete="off"
                    placeholder="Paste the link here"
                  />
                  <button type="submit">Continue</button>
                </div>
              </form>
              <p className="qr-entry__feedback" aria-live="polite">
                {feedback}
              </p>
            </div>
          </section>
        </div>

        <ul className="qr-entry__benefits" aria-label="Service benefits">
          <li>
            <span aria-hidden="true">✓</span>No app to install
          </li>
          <li>
            <span aria-hidden="true">✓</span>Location selected after scanning
          </li>
          <li>
            <span aria-hidden="true">✓</span>Works in your browser
          </li>
        </ul>

        <p className="qr-entry__device-switch" id="scan-help">
          {isPhone ? 'Need the computer instructions?' : 'On this page from your phone?'}{' '}
          <button type="button" onClick={() => setIsPhone((phone) => !phone)}>
            {isPhone ? 'Show them here' : 'Scan with this device instead'}
          </button>
          <span> If you cannot find a QR card, ask reception or venue staff.</span>
        </p>
      </div>
    </main>
  );
}
