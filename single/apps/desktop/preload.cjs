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
    update: (mode, version) => ipcRenderer.invoke('pos:update', mode, version),
    lock: () => ipcRenderer.invoke('pos:lock'),
  });
}
