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
    windowOverlay: sync('windowOverlay'),
    captionColours: (color, text) => ipcRenderer.invoke('pos:captionColours', color, text),
    headerLayout: () => sync('headerLayout'),
    onHeaderLayout: (notify) => {
      const update = () => notify();
      ipcRenderer.on('pos:header-layout', update);
      return () => { ipcRenderer.removeListener('pos:header-layout', update); };
    },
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
    print: (bytes, ref, outlet, operator, eventId, timeZone, plan) =>
      ipcRenderer.invoke('pos:print', bytes, ref, outlet, operator, eventId, timeZone, plan),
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
  let banner, visible, timer;
  function activity() {
    void ipcRenderer.invoke('pos:activity').catch(() => {});
  }
  for (const name of ['pointerdown', 'keydown', 'input', 'wheel'])
    window.addEventListener(name, activity, true);

  function render(state) {
    const key = state ? state.job + ':' + state.force + ':' + (state.deadline ?? '') : null;
    if (visible === key) return;
    visible = key;
    clearInterval(timer);
    banner?.remove();
    banner = null;
    if (!state || !document.body) return;
    banner = document.createElement('aside');
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-atomic', 'true');
    banner.style.cssText =
      'position:fixed;inset:auto 12px 76px;z-index:2147483647;margin:0 auto;max-width:420px;padding:12px 16px;border:1px solid #edce93;border-radius:10px;background:#13392e;color:#fff;box-shadow:0 4px 16px #0005;font:14px/1.45 system-ui;pointer-events:none';
    const title = document.createElement('strong');
    const detail = document.createElement('div');
    title.textContent = 'Automatic POS update · ' + state.target;
    detail.textContent = state.deadline
      ? 'POS will restart shortly if it stays idle. No action needed.'
      : 'POS will install this update automatically when safe. No action needed.';
    if (state.force) {
      title.textContent = 'Required POS update · ' + state.target;
      detail.textContent = 'Finish orders and payments. POS will restart when safe.';
      if (state.deadline) {
        const tick = () => {
          const left = Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000));
          detail.textContent = left
            ? 'Restart in ' + left + ' seconds. Finish orders and payments now.'
            : 'Checking orders, payments and printing before restart…';
        };
        tick();
        timer = setInterval(tick, 1000);
      }
    }
    banner.append(title, detail);
    document.body.append(banner);
  }
  ipcRenderer.on('pos:maintenance', (_event, state) => {
    if (document.body) render(state);
    else window.addEventListener('DOMContentLoaded', () => render(state), { once: true });
  });
}
