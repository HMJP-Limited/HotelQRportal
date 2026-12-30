import { createRoot } from 'react-dom/client';
import { Kiosk } from '../../../packages/report-ui/src/kiosk';
const id = location.hash.slice(1);
const root = createRoot(document.getElementById('station')!);
if (/^[a-zA-Z0-9_-]{1,80}$/.test(id)) {
  root.render(
    <Kiosk
      employee={id}
      standalone
      send={async () => {
        throw Error('Sign in to sync');
      }}
    />,
  );
  navigator.serviceWorker
    .register('/attendance/sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then(() => {
      document.getElementById('ready')!.textContent =
        'Ready offline. Bookmark this exact link on your personal device only.';
    })
    .catch(() => {
      document.getElementById('ready')!.textContent =
        'Offline startup unavailable. Reconnect and reload.';
    });
} else root.render('Open attendance from your signed-in staff account.');
