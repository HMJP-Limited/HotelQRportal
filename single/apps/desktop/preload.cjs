const { contextBridge, ipcRenderer } = require('electron');
if (process.isMainFrame && location.origin === 'https://staff.ternopildew.ltd.ng') {
  if (location.pathname === '/login') sessionStorage.clear();
  const sync = (op, ...args) => {
    const result = ipcRenderer.sendSync('pos:storage', op, ...args);
    if (!result.ok) throw new Error('Terminal record inaccessible. Contact your supervisor.');
    return result.value;
  };
  contextBridge.exposeInMainWorld('hotelPOS', {
    practice: sync('practice'),
    staffSignIn: () => ipcRenderer.invoke('pos:staffSignIn'),
    version: sync('version'),
    read: (key) => sync('read', key),
    write: (key, value) => sync('write', key, value),
    keys: (prefix) => sync('keys', prefix),
    browserSignIn: () => ipcRenderer.invoke('pos:browserSignIn'),
    cancelSignIn: () => ipcRenderer.invoke('pos:cancelSignIn'),
    attention: () => ipcRenderer.invoke('pos:attention'),
    kiosk: () => ipcRenderer.invoke('pos:kiosk'),
    fullscreen: () => ipcRenderer.invoke('pos:fullscreen'),
    tableBill: () => ipcRenderer.invoke('pos:tableBill'),
    saveSummary: (bytes, format, operator, documentName) =>
      ipcRenderer.invoke('pos:saveSummary', bytes, format, operator, documentName),
    printers: () => ipcRenderer.invoke('pos:printers'),
    print: (bytes, ref, outlet, operator, eventId, timeZone) =>
      ipcRenderer.invoke('pos:print', bytes, ref, outlet, operator, eventId, timeZone),
    checkPrint: (operator, at) => ipcRenderer.invoke('pos:checkPrint', operator, at),
    jobs: (operator) => ipcRenderer.invoke('pos:jobs', operator),
    repairUpdater: () => ipcRenderer.invoke('pos:repairUpdater'),
    update: (mode, version) => ipcRenderer.invoke('pos:update', mode, version),
    independentProfiles:()=>ipcRenderer.invoke('pos:independentProfiles'),
    independentUnlock:(id,pin)=>ipcRenderer.invoke('pos:independentUnlock',id,pin),
    lock: () => ipcRenderer.invoke('pos:lock'),
  });
}

if (process.isMainFrame && location.origin === 'https://staff.ternopildew.ltd.ng') {
  let banner,
    timer,
    lastActivity = 0;
  function clear() {
    clearInterval(timer);
    banner?.remove();
    banner = null;
  }
  function activity() {
    if (!banner) {
      if (Date.now() - lastActivity > 1000) {
        lastActivity = Date.now();
        void ipcRenderer.invoke('pos:activity').catch(() => {});
      }
      return;
    }
    clear();
    void ipcRenderer.invoke('pos:postpone').catch(() => {});
  }
  for (const name of ['pointerdown', 'keydown', 'input', 'wheel'])
    window.addEventListener(name, activity, true);
  ipcRenderer.on('pos:maintenance', (_event, state) => {
    clear();
    if (!state) return;
    banner = document.createElement('aside');
    banner.setAttribute('role', 'alert');
    banner.style.cssText =
      'position:fixed;inset:auto 12px 12px;z-index:2147483647;margin:auto;max-width:640px;padding:18px;border:2px solid #edce93;border-radius:12px;background:#13392e;color:white;box-shadow:0 6px 24px #0005;font:16px/1.5 system-ui';
    const title = document.createElement('strong'),
      text = document.createElement('div'),
      later = document.createElement('button');
    text.textContent = 'POS will close and reopen at sign-in. Keep Windows on during the update.';
    later.textContent = 'Postpone 30 minutes';
    later.style.cssText =
      'background:#fff;color:#12382d;padding:10px 16px;border:0;border-radius:8px;font-weight:600;margin-top:12px';
    later.onclick = activity;
    const render = () => {
      title.textContent =
        'POS update · ' +
        state.target +
        ' · Closing in ' +
        Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000)) +
        's';
    };
    render();
    timer = setInterval(render, 1000);
    banner.append(title, text, later);
    document.body.append(banner);
  });
}
