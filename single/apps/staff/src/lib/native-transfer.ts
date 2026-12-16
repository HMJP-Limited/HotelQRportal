import { accessToken, clearSession, currentUser } from './auth.js';
const key = 'hotelqr.native.signin';
export function captureNativeRequest() {
  if (location.pathname !== '/login') return;
  const query = new URLSearchParams(location.hash.slice(1));
  const challenge = query.get('native_challenge'),
    state = query.get('native_state');
  if (!challenge || !state || !/^[a-f0-9]{64}$/.test(challenge) || !/^[a-f0-9]{64}$/.test(state))
    return;
  sessionStorage.setItem(key, JSON.stringify({ challenge, state, until: Date.now() + 300000 }));
  history.replaceState(null, '', location.pathname);
}
export async function returnToNative() {
  const stored = sessionStorage.getItem(key);
  if (!stored) return false;
  sessionStorage.removeItem(key);
  const { challenge, state, until } = JSON.parse(stored);
  if (!accessToken() || Date.now() > until || !/^[a-f0-9]{64}$/.test(state)) return false;
  if (
    !window.confirm(
      'Continue as ' +
        currentUser()?.email +
        ' in HotelQR Native on this device? Only continue if you just started sign-in from the app. This ends your browser session.',
    )
  )
    return false;
  const response = await fetch('/api/v1/auth/native/transfer', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Authorization: 'Bearer ' + accessToken(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ challenge }),
  });
  if (!response.ok) throw Error('Start again from the native app and sign in.');
  const { code } = await response.json();
  if (!/^[a-f0-9]{64}$/.test(code)) throw Error('Unable to open the staff app.');
  clearSession();
  location.assign('hotelqr-native://signin?state=' + state + '&code=' + code);
  return true;
}
