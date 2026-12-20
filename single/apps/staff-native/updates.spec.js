import { reloadAppAsync } from 'expo';
import { afterEach, expect, it, vi } from 'vitest';
import { useUpdates } from './src/updates';

vi.mock('expo', () => ({ reloadAppAsync: vi.fn() }));
const ui = vi.hoisted(() => ({
  alert: vi.fn(),
  openURL: vi.fn(),
  remove: vi.fn(),
  state: 'active',
}));
vi.mock('react', () => ({
  useEffect: (fn) => {
    ui.cleanup = fn();
  },
  useRef: (current) => ({ current }),
  useState: (value) => [value, vi.fn()],
}));
vi.mock('react-native', () => ({
  Alert: { alert: ui.alert },
  NativeModules: {},
  Linking: { openURL: ui.openURL },
  AppState: {
    get currentState() {
      return ui.state;
    },
    addEventListener: (_, fn) => {
      ui.resume = fn;
      return { remove: ui.remove };
    },
  },
}));
vi.mock('expo-secure-store', () => ({
  getItem: () => ui.saved,
  setItem: (_, value) => {
    ui.saved = value;
  },
}));

const offer = {
  status: 'ready',
  target: '1.1.0',
  url: 'https://play.google.com/apps/hotelqr',
  minutes: 10,
};
function start(online = true) {
  vi.useFakeTimers();
  const client = {
    api: vi.fn().mockResolvedValue(offer),
    updateHolds: vi.fn(() => ({ pending: false, printing: false })),
    user: { id: 'test' },
  };
  return { client, ...useUpdates(client, online) };
}
afterEach(() => {
  ui.cleanup?.();
  ui.saved = undefined;
  ui.state = 'active';
  vi.useRealTimers();
  vi.clearAllMocks();
});
it('prompts once, checks again on confirmation and hands the unchanged offer to the OS', async () => {
  const { client, check } = start();
  await vi.advanceTimersByTimeAsync(600000);
  expect(client.api).toHaveBeenCalledTimes(2);
  expect(ui.alert).toHaveBeenCalledTimes(1);
  check();
  await vi.advanceTimersByTimeAsync(0);
  expect(ui.alert).toHaveBeenCalledTimes(2);
  expect(ui.openURL).not.toHaveBeenCalled();
  ui.alert.mock.lastCall[2][1].onPress();
  await vi.advanceTimersByTimeAsync(0);
  expect(client.api).toHaveBeenCalledTimes(4);
  expect(ui.openURL).toHaveBeenCalledWith(offer.url);
});
it.each(['paused', 'changed link', 'new print job', 'closed session', 'offline', 'background'])(
  'keeps the installer closed after %s',
  async (reason) => {
    const { client } = start();
    await vi.advanceTimersByTimeAsync(0);
    if (reason === 'paused') client.api.mockResolvedValue({ status: 'paused' });
    if (reason === 'changed link')
      client.api.mockResolvedValue({ ...offer, url: offer.url + '/new' });
    if (reason === 'new print job')
      client.updateHolds.mockReturnValue({ printing: true, pending: false });
    if (reason === 'closed session') client.closed = true;
    if (reason === 'offline') client.api.mockRejectedValue(Error('Offline'));
    if (reason === 'background') ui.state = 'background';
    ui.alert.mock.lastCall[2][1].onPress();
    await vi.advanceTimersByTimeAsync(0);
    expect(ui.openURL).not.toHaveBeenCalled();
  },
);
it('does not contact the server while locked or disconnected', () => {
  const { client, check } = start(false);
  check();
  expect(client.api).not.toHaveBeenCalled();
});

it.each(['print started', 'work queued', 'session locked', 'request withdrawn', 'approved'])(
  'rechecks the station and server before a requested reload when %s',
  async (reason) => {
    vi.useFakeTimers();
    const offer = { status: 'current', restart: 'probe1', minutes: 5 };
    const client = {
      api: vi.fn().mockResolvedValue(offer),
      read: vi.fn(),
      save: vi.fn(),
      updateHolds: vi.fn(() => ({ printing: false, pending: false })),
    };
    useUpdates(client, true, { id: 'outlet' });
    await vi.advanceTimersByTimeAsync(0);
    expect(reloadAppAsync).not.toHaveBeenCalled();
    expect(client.save).toHaveBeenCalledWith({ id: 'outlet' }, 'lastReload', 'probe1');
    if (reason === 'print started') client.updateHolds.mockReturnValue({ printing: true });
    if (reason === 'work queued') client.updateHolds.mockReturnValue({ pending: true });
    if (reason === 'session locked') client.paused = true;
    if (reason === 'request withdrawn') client.api.mockResolvedValue({ status: 'current' });
    await ui.alert.mock.lastCall[2][1].onPress();
    expect(reloadAppAsync).toHaveBeenCalledTimes(reason === 'approved' ? 1 : 0);
  },
);
