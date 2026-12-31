type TerminalBridge = {
  version: string;
  windowOverlay?: boolean;
  captionColours?: (color: string, text: string) => Promise<void>;
  headerLayout?: () => unknown;
  onHeaderLayout?: (notify: () => void) => () => void;
  practice: boolean;
  staffSignIn: () => Promise<void>;
  read: (key: string) => string | null;
  write: (key: string, value: string | null) => boolean;
  keys: (prefix: string) => string[];
  tableBill: () => Promise<string>;
  saveSummary: (
    bytes: ArrayBuffer,
    format: 'xlsx' | 'pdf',
    operator: string,
    documentName?: string,
  ) => Promise<string>;
  printers: () => Promise<string[]>;
  print: (
    bytes: ArrayBuffer,
    reference: string,
    outlet: string,
    operator: string,
    eventId?: string,
    timeZone?: string,
    source?: import('./print-rules.js').PrintSource,
  ) => Promise<string | null>;
  jobs: (
    operator: string,
  ) => Promise<Array<{ ref: string; state: string; at: number; printer?: string; reason: string }>>;
  checkPrint: (operator: string, at: number) => ReturnType<TerminalBridge['jobs']>;
  browserSignIn: () => Promise<{ code: string; verifier: string } | null>;
  cancelSignIn: () => Promise<void>;
  attention: () => Promise<void>;
  kiosk: () => Promise<void>;
  fullscreen: () => Promise<void>;
  repairUpdater?: () => Promise<string>;
  update: (mode: 'request' | 'inspect' | 'install', version: string) => Promise<string>;
  independentProfiles?: () => Promise<Array<{ id: string; name: string; until: number }>>;
  independentUnlock?: (
    id: string,
    pin: string,
  ) => Promise<{
    user: import('../lib/auth.js').StaffIdentity;
    until: number;
    cash: boolean;
  } | null>;
  lock: () => Promise<void>;
};
declare global {
  interface Window {
    hotelPOS?: TerminalBridge;
  }
}
const device = typeof window !== 'undefined' ? window.hotelPOS : undefined;
export const pos: TerminalBridge | undefined = device && {
  ...device,
  async print(bytes, ref, outlet, operator, eventId, zone, source) {
    const plan =
      source && !device.practice
        ? await (await import('./print-rules.js')).route(outlet, eventId, source)
        : undefined;
    return (device.print as (...args: unknown[]) => Promise<string | null>)(
      bytes,
      ref,
      outlet,
      operator,
      eventId,
      zone,
      plan,
    );
  },
};
export const vault = {
  getItem(key: string) {
    return pos ? pos.read(key) : sessionStorage.getItem(key);
  },
  setItem(key: string, value: string) {
    if (!pos) return sessionStorage.setItem(key, value);
    if (!pos.write(key, value))
      throw new Error(
        'Cannot save to protected terminal storage. Check disk space before continuing.',
      );
  },
  removeItem(key: string) {
    if (!pos) return sessionStorage.removeItem(key);
    if (!pos.write(key, null))
      throw new Error('Could not clear local record. Verify the last transaction.');
  },
};
export const deskSetting = (key: string) => pos?.read('settings.' + key) ?? '';

export const receiptPrinter = () => deskSetting('printer').trim() || 'Xprinter XP-80';
export const usesXp80 = () => receiptPrinter().toLowerCase() === 'xprinter xp-80';
