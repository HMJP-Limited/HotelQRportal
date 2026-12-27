import { useEffect, useState } from 'react';
import { Download, ShieldCheck } from 'lucide-react';
import QRCode from 'qrcode';
import { hotelSkuRelease as app } from '@hotelqr/auth-ui/sku-release';
import { HotelSkuDevices } from './hotel-sku-devices.js';

export function HotelSkuDownload({ propertyId }: { propertyId: string }) {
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
            Browse menus in grid or list view and scan barcodes. Administrators can also add and
            manage outlet listings, inventory, translations and modifiers in Product Studio. Preview
            automatic photo cutouts on the phone before uploading. Sync queued scans before
            installing over your current version.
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
            Enter your staff email and password together. If prompted, enter your authenticator code
            or an unused recovery code on the next screen. If the phone needs approval, match its
            device code with the entry above, approve it and sign in again.
          </li>
          <li>
            On a personal phone, open Account → Enable biometric sign-in. Verify with Android to
            unlock the current session on return. Use your password again after expiry or sign-out.
            Leave biometrics off on shared devices.
          </li>
          <li>Allow camera access on the phone when scanning for the first time.</li>
          <li>
            For a lost phone, block the device above. Blocking ends online access. It does not erase
            data stored on the phone.
          </li>
        </ol>
      </details>
    </section>
  );
}
