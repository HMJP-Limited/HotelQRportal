import { useEffect, useState } from 'react';
import { ArrowRight, Download, ShieldCheck } from 'lucide-react';
import QRCode from 'qrcode';
import { hotelSkuRelease as app } from '@hotelqr/auth-ui/sku';
import { HotelSkuDevices } from './hotel-sku-devices.js';
import type { AccessNavigation } from './access-ui.js';

export function HotelSkuDownload({
  propertyId,
  navigate,
}: {
  propertyId: string;
  navigate: AccessNavigation;
}) {
  const [qr, setQr] = useState('');
  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(app.url, { margin: 4, width: 320 })
      .then((image) => {
        if (active) setQr(image);
      })
      .catch(() => {
        // The direct download remains available when canvas is disabled.
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="sw-downloads" aria-label="Hotel SKU installation">
      <div className="sw-download sw-sku-download">
        <div className="sw-sku-info">
          <h2>Hotel SKU for Android</h2>
          <strong>Version {app.version} · Android 11 or newer</strong>
          <p>
            Scan product barcodes with a staff phone. To update an existing installation, sync
            queued scans first, then install the APK over the current version.
          </p>
          <div className="sw-sku-actions">
            <a
              className="sw-installer"
              href={app.url}
              download={app.filename}
              referrerPolicy="no-referrer"
            >
              <Download size={17} aria-hidden="true" />
              Download APK
            </a>
            <a href={app.url + '.sha256'} referrerPolicy="no-referrer">
              <ShieldCheck size={17} aria-hidden="true" />
              View SHA-256
            </a>
          </div>
          <span className="sw-filename">{app.filename}</span>
        </div>
        {qr && (
          <figure>
            <img src={qr} width={160} height={160} alt="QR code for the Hotel SKU APK" />
            <figcaption>Scan with your Android phone</figcaption>
          </figure>
        )}
      </div>
      <HotelSkuDevices propertyId={propertyId} />
      <details className="sw-box sw-sku-setup">
        <summary>Installation and sign-in guide</summary>
        <ol>
          <li>
            Scan the download code with the phone’s camera or tap Download APK on the phone. Open
            the installer and allow installation from your browser if prompted. Turn that permission
            off again afterwards.
          </li>
          <li>
            Sign in with a staff account for the selected property. If approval is required, match
            the device code shown on the phone with the entry above. Approve the phone and sign in
            again.
          </li>
          <li>
            Allow camera access when scanning. Product permissions and barcode review rules are
            managed separately in SKU &amp; Barcodes.
          </li>
          <li>
            For a lost phone, block the device above. Blocking ends online access. It does not erase
            data stored on the phone.
          </li>
        </ol>
        <button type="button" onClick={() => navigate('software/sku')}>
          Open SKU &amp; Barcodes <ArrowRight size={16} aria-hidden="true" />
        </button>
      </details>
    </section>
  );
}
