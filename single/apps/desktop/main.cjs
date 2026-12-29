const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  session,
  safeStorage,
  shell,
  Menu,
  powerMonitor,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { randomBytes, createHash } = require('node:crypto');
const { bindComputer, ensureComputer } = require('./machine.cjs');
const legacy = require('./package.json').legacy === true;
const { openVault } = require('./vault.cjs');
const { priorJobs, receiptQueue, receiptOptions, reprintStamp, validatePrintDocument } = require('./printer.cjs');
const practice = process.argv.includes('--practice');
if (practice) app.setPath('userData', path.join(app.getPath('appData'), 'HotelQR Practice'));
const origin = 'https://staff.ternopildew.ltd.ng';
const { terminalAccess, browserTransfer } = require('./access.cjs');
const shared = !practice && process.platform === 'win32' && app.isPackaged;
if (shared) {
  // A legacy per-user app must never inherit this installation's registration.
  const profile = path.join(app.getPath('appData'), 'HotelQR Shared POS');
  fs.mkdirSync(profile, { recursive: true });
  app.setPath('userData', profile);
  if (!legacy) app.setPath('sessionData', profile);
}
const updateHome=path.join(path.dirname(path.dirname(process.execPath)),'HotelQR Updates');
const headerKey = 'desktop.header.layout';
let headerLayout = 'command_row';
let windowOverlay = false;
const safeHeader = (layout) =>
  layout === 'title_bar' || layout === 'compact' ? layout : 'command_row';
const access = terminalAccess(practice, (layout) => {
  const next = safeHeader(layout);
  if (next === headerLayout) return;
  headerLayout = next;
  try {
    store('write', headerKey, next);
  } catch {
    console.warn('Unable to retain the desktop header layout for offline use.');
  }
  if (win && !win.isDestroyed()) win.webContents.send('pos:header-layout');
});
const transfer = browserTransfer();
const bundle = path.join(__dirname, 'renderer');
const secure = {
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  webSecurity: true,
  webviewTag: false,
  allowRunningInsecureContent: false,
};
let win,
  store,
  printing = false,
  printWindow;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.wav': 'audio/wav',
};
const policy =
  "default-src 'self'; script-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob: https:; connect-src 'self' wss://staff.ternopildew.ltd.ng; worker-src 'self' blob:; frame-ancestors 'none'; form-action 'self'";
function trusted(event) {
  const frame = event.senderFrame;
  if (
    !frame ||
    event.sender !== win.webContents ||
    frame !== win.webContents.mainFrame ||
    new URL(frame.url).origin !== origin
  )
    throw Error('Untrusted frame');
}
function ipc(channel, fn) {
  ipcMain.handle('pos:' + channel, (e, ...args) => {
    trusted(e);
    return fn(...args);
  });
}
function jobKey(operator) {
  if (
    operator !== access.operator() ||
    typeof operator !== 'string' ||
    !/^[a-zA-Z0-9-]{1,64}$/.test(operator)
  )
    throw Error('Unknown operator');
  return 'jobs.' + operator;
}
function jobs(operator) {
  return JSON.parse(store('read', jobKey(operator)) || '[]');
}
function submitJob(contents, options) {
  return new Promise((resolve, reject) => {
    const finish = (error) => {
      clearTimeout(timer);
      contents.removeListener('destroyed', interrupted);
      if (error) reject(error);
      else resolve();
    };
    const interrupted = () => finish(Error('Printing interrupted. Check printer before retrying.'));
    const timer = setTimeout(interrupted, 90000);
    contents.once('destroyed', interrupted);
    try {
      contents.print(options, (success) =>
        finish(success ? null : Error('Print not confirmed. Check printer.')),
      );
    } catch (error) {
      finish(error);
    }
  });
}
// Prepare only a blank sandbox. No receipt, operator or job record survives a print.
let standby, queueLookup;
function prepareRenderer() {
  const job = new BrowserWindow({
    show: false,
    webPreferences: { ...secure, partition: 'receipt', backgroundThrottling: false },
  });
  const ready = job.loadFile(path.join(__dirname, 'print.html')).then(
    () => true,
    () => false,
  );
  return { job, ready };
}
function printers() {
  if (!queueLookup || queueLookup.expires < Date.now()) {
    const result = win.webContents.getPrintersAsync().catch(() => []);
    queueLookup = { expires: Date.now() + 60000, result };
  }
  return queueLookup.result;
}
function preparePrint() {
  if (practice || !win || win.isDestroyed() || printing || standby) return;
  try {
    standby = prepareRenderer();
    void printers();
  } catch { /* A failed warm-up must never interrupt the till. */ }
}
async function print(bytes, ref, outlet, operator, eventId, timeZone, plan) {
  if (
    eventId !== undefined &&
    (typeof eventId !== 'string' || !/^[a-zA-Z0-9:-]{1,100}$/.test(eventId))
  )
    throw Error('Invalid collection reference');
  if (printing) throw Error('Another print job is in progress. Wait for it to finish before retrying.');
  validatePrintDocument(bytes, ref, outlet);
  const logKey = jobKey(operator);
  printing = true;
  let job;
  const data = Buffer.from(bytes);
  const key =
    'print.' +
    createHash('sha256')
      .update(outlet + '|' + ref.replace(/-(58mm|76mm|80mm|letter|a5|a4)$/, ''))
      .digest('hex');
  try {
    const eventKey =
      eventId &&
      'auto.' +
        createHash('sha256')
          .update(key + '|' + eventId)
          .digest('hex');
    if (eventKey && store('read', eventKey)) return 'Already sent. Check the printer.';
    const previous = !eventKey && store('read', key);
    const rule = require('./printer.cjs').printPlan(plan, !!previous);
    let reason = '';
    if (previous) {
      // Only a repeat needs the outlet clock. Nothing has been queued or recorded yet.
      if (timeZone === undefined) return null;
      const reasons = ['Paper or printer fault', 'Guest copy', 'Supervisor copy'];
      const decision = await dialog.showMessageBox(win, {
        message: 'This document was previously submitted or interrupted. Check the paper first.',
        detail: 'Select a reason to print a marked copy.',
        buttons: ['Cancel', ...reasons],
        defaultId: 0,
        cancelId: 0,
      });
      if (!decision.response) return 'Reprint cancelled.';
      reason = reasons[decision.response - 1];
    }
    const prepared = standby && !standby.job.isDestroyed() ? standby : prepareRenderer();
    standby = undefined;
    printWindow = job = prepared.job;
    const [queues, loaded] = await Promise.all([printers(), prepared.ready]);
    if (!loaded || job.isDestroyed()) throw Error('Print window unavailable. Retry printing.');
    const a4 = plan?.a4 === true && !eventId;
    const { printer, xp80, save } = a4 ? { printer: 'A4 print dialog', xp80: false, save: false } : receiptQueue(rule.printer || access.printer(), queues, !!eventKey && !rule.printer);
    const at = Math.max(Date.now(), (jobs(operator)[0]?.at || 0) + 1);
    const stamp = previous ? reprintStamp(timeZone, at) : null;
    const rendered = await job.webContents.executeJavaScript(
      "window.renderReceipt('" + data.toString('base64') + "'," + JSON.stringify(stamp) + ',' + save + ',' + JSON.stringify(rule) + ')',
    ).catch((error) => {
      if (a4 && /Receipt too long|Unsupported receipt dimensions|Invalid print page count/.test(error.message))
        throw Error('Report exceeds the desktop print limit. Use Save full PDF and print from your PDF viewer.');
      throw error;
    });
    const verifyOperator = () => {
      if (job.isDestroyed() || access.operator() !== operator)
        throw Error('Sign in before printing.');
    };
    verifyOperator();
    const previousJobs = priorJobs(jobs(operator));
    const record = (state) => {
      const item = { ref, state, at, printer, operator, reason };
      // Commit the duplicate guard and job history together, once per state.
      const rows = [[key, JSON.stringify(item)], [logKey, JSON.stringify([item, ...previousJobs])]];
      if (eventKey) rows.push([eventKey, state]);
      store('printBatch', rows);
    };
    if (save) {
      const result = await dialog.showSaveDialog(win, {
        title: 'Save receipt to a secure location',
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
        defaultPath:
          'HotelQR-' + ref.replace(/[^a-zA-Z0-9_-]/g, '_') + (previous ? '-copy' : '') + '.pdf',
      });
      if (result.canceled || !result.filePath) return 'Save cancelled.';
      if (path.extname(result.filePath).toLowerCase() !== '.pdf')
        throw Error('Choose a PDF filename.');
      verifyOperator();
      const pdf = Buffer.from(rendered, 'base64');
      if (pdf.subarray(0, 5).toString() !== '%PDF-') throw Error('Receipt export failed.');
      record('check output');
      try {
        fs.writeFileSync(result.filePath, pdf, { flag: 'wx', mode: 0o600 });
      } catch (error) {
        if (error.code === 'EEXIST')
          throw Error('File already exists. Save with a new filename.', { cause: error });
        throw Error('Could not save receipt. Check the destination before retrying.', {
          cause: error,
        });
      }
      record('saved PDF');
      return 'PDF saved at receipt size.';
    }
    const options = receiptOptions(printer, xp80, rendered, a4);
    record('check output');
    await submitJob(job.webContents, options);
    record('submitted');
    return previous?'Submitted to Windows as a reprint. Check printed output.':'Submitted to Windows. Check printed output.';
  } finally {
    printWindow = undefined;
    job?.destroy();
    printing = false;
    queueLookup = undefined;
    setTimeout(preparePrint, 250);

  }
}
async function start() {
  if (legacy) await require('./legacy.cjs').prepare(session.defaultSession, origin);
  const folder = app.getPath('userData');
  if (process.platform === 'linux' && !app.isPackaged && process.env.HQR_TEST_PROFILE === folder)
    safeStorage.setUsePlainTextEncryption?.(true);
  const file = path.join(folder, 'storage.key');
  if (!safeStorage.isEncryptionAvailable()) throw Error('Protected storage unavailable');
  if (!fs.existsSync(file)) {
    if (fs.existsSync(path.join(folder, 'journal.sqlite'))) throw Error('Missing encryption key');
    fs.writeFileSync(file, safeStorage.encryptString(randomBytes(32).toString('hex')), {
      flag: 'wx',
      mode: 0o600,
    });
  }
  store = openVault(
    path.join(folder, 'journal.sqlite'),
    Buffer.from(safeStorage.decryptString(fs.readFileSync(file)), 'hex'),
  );
  if (shared) store = require('./guard.cjs').guardedVault(store, folder);
  try {
    headerLayout = safeHeader(store('read', headerKey));
  } catch {
    console.warn('Unable to read the cached desktop header layout.');
  }
  const ses = session.defaultSession;
  const photo = require("./catalogue.cjs").cataloguePhotos(folder);
  if (practice)
    ses.webRequest.onBeforeRequest((details, done) => done({ cancel: /^wss?:/.test(details.url) }));
  // Always require fresh sign-in at launch. Preserve only the device cookie and UI preferences.
  await ses.cookies.remove(origin + '/api/v1/auth', 'hqr_staff_refresh');
  let machineIdentity;
  if (shared) await bindComputer(ses.cookies, origin);
  if(!practice){
    const [device]=await ses.cookies.get({url:origin,name:'__Host-hqr_staff_device'});
    if (shared) machineIdentity = device?.value;
    if(device?.value)access.bind(require('./independent.cjs').independent(store,createHash('sha256').update(device.value).digest('hex')));
  }
  ses.setUserAgent(
    ses.getUserAgent() +
      ' HotelQRStaff/' +
      app.getVersion() +
      ' HotelQRDesktop/' +
      app.getVersion(),
  );
  ses.setPermissionCheckHandler(
    (contents, permission, requestingOrigin, details) =>
      contents === win?.webContents &&
      permission === 'media' &&
      requestingOrigin === origin &&
      details.mediaType === 'video',
  );
  ses.setPermissionRequestHandler((contents, permission, done, details) =>
    done(
      contents === win?.webContents &&
        permission === 'media' &&
        details.isMainFrame &&
        details.mediaTypes?.every((t) => t === 'video') === true,
    ),
  );
  ses.protocol.handle('https', async (req) => {
    const url = new URL(req.url);
    if (url.origin === origin && req.method === 'GET') {
      if (url.pathname === '/login' && req.headers.get('accept')?.includes('text/html')) {
        access.reset();
        transfer.cancel();
        await ses.cookies.remove(origin + '/api/v1/auth', 'hqr_staff_refresh');
      }
      const asset = /^\/assets\/[\w.-]+$/.test(url.pathname);
      if (
        asset ||
        (!url.pathname.startsWith('/api/') && req.headers.get('accept')?.includes('text/html'))
      ) {
        const file = asset ? path.join(bundle, url.pathname) : path.join(bundle, 'index.html');
        const type = types[path.extname(file)];
        if (!type || !fs.existsSync(file)) return new Response(null, { status: 404 });
        return new Response(fs.readFileSync(file), {
          headers: {
            'Content-Type': type,
            'Content-Security-Policy': policy,
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }
    }
    if (practice) {
      if (
        url.origin === origin &&
        /^\/samples\/(items\.json|TDH-(RED|BLUE)-\d+\.webp)$/.test(url.pathname)
      )
        return new Response(fs.readFileSync(path.join(__dirname, url.pathname)), {
          headers: {
            'Content-Type': url.pathname.endsWith('.json') ? 'application/json' : 'image/webp',
          },
        });
      return new Response(null, { status: 403 });
    }
    if (url.origin !== origin && req.destination !== 'image')
      return new Response(null, { status: 403 });
    if (shared && url.origin === origin && url.pathname.startsWith('/api/v1/auth/profiles')) {
      try {
        await ensureComputer(ses.cookies, origin, machineIdentity);
      } catch {
        return new Response(null, { status: 503 });
      }
    }
    const send = () => ses.fetch(req, { bypassCustomProtocolHandlers: true });
    if (url.origin === origin && req.method === 'GET' && url.pathname.startsWith('/api/v1/catalog/images/')) return photo(url.pathname, send);
    return url.origin === origin ? access.request(req, send) : send();
  });
  const windowOptions = {
    width: 1024,
    height: 768,
    minWidth: process.platform === 'win32' ? 600 : 720,
    minHeight: process.platform === 'win32' ? 400 : 510,
    backgroundColor: '#eef4f1',
    show: false,
    webPreferences: {
      ...secure,
      // Keep the signed-in order feed and its audio running when the POS is minimized.
      backgroundThrottling: practice,
      preload: path.join(__dirname, 'preload.cjs'),
      devTools: !app.isPackaged,
    },
  };
  if (process.platform === 'win32') {
    try {
      win = new BrowserWindow({
        ...windowOptions,
        titleBarStyle: 'hidden',
        titleBarOverlay: { color: '#123c31', symbolColor: '#edf6ee', height: 38 },
      });
      windowOverlay = true;
    } catch {
      console.warn('Windows title-bar overlay unavailable. Using the Windows frame.');
    }
  }
  win ??= new BrowserWindow(windowOptions);
  Menu.setApplicationMenu(null);
  const wc = win.webContents;
  win.on('page-title-updated', (event) => {
    event.preventDefault();
    win.setTitle(`LadyLynx POS v${app.getVersion()}`);
  });
  if (process.platform === 'win32') {
    const { terminalZoom } = require('./display.cjs');
    const fit = () => {
      if (win.isMinimized() || wc.isDestroyed()) return;
      const zoom = terminalZoom(...win.getContentSize());
      if (Math.abs(wc.getZoomFactor() - zoom) > 0.0001) wc.setZoomFactor(zoom);
    };
    win.on('resize', fit);
    wc.on('did-finish-load', fit);
  }
  let locking = false;
  // Hide the workspace immediately. Revoke the family before dropping the
  // cookie, even on OS lock/suspend when the renderer can be frozen.
  async function endOperator() {
    if (practice) return;
    const url = origin + '/api/v1/auth/logout';
    const [cookie] = await ses.cookies.get({ url, name: 'hqr_staff_refresh' });
    if (cookie) {
      // Supply the token explicitly. A late server response must never clear
      // the next user's cookie. The logout endpoint is idempotent.
      const response = await ses.fetch(url, {
        bypassCustomProtocolHandlers: true,
        credentials: 'omit',
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(4000),
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: cookie.value }),
      });
      if (!response.ok) throw Error('Server logout unavailable');
    }
  }
  const lock = async () => {
    transfer.cancel();
    access.reset();
    if (locking || win.isDestroyed()) return;
    locking = true;
    win.hide();
    printWindow?.destroy();
    try {
      for (const child of BrowserWindow.getAllWindows())
        if (child !== win && child.isVisible()) child.destroy();
      await endOperator().catch(() =>
        console.warn('Offline lock. The server session will expire at its deadline.'),
      );
      await ses.cookies.remove(origin + '/api/v1/auth', 'hqr_staff_refresh');
      await win.loadURL(origin + '/login');
      if (legacy) wc.clearHistory();
      else wc.navigationHistory.clear();
      win.show();
    } catch {
      win.destroy();
    } finally {
      locking = false;
    }
  };
  ipc('browserSignIn', async () => {
    if (practice || locking || new URL(wc.getURL()).pathname !== '/login') return null;
    if (process.platform === 'win32') {
      const handler = await app
        .getApplicationInfoForProtocol('hotelqr-native://signin')
        .catch(() => null);
      if (!handler || handler.path.toLowerCase() !== process.execPath.toLowerCase()) return null;
    }
    return transfer.begin((fragment) => shell.openExternal(origin + '/login' + fragment));
  });
  ipc('captionColours', (color, symbolColor) => {
    if (!windowOverlay || !win || win.isDestroyed()) return;
    if (![color,symbolColor].every(v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v))) return;
    win.setTitleBarOverlay({color, symbolColor, height:38});
  });
  ipc('cancelSignIn', () => transfer.cancel());
  ipcMain.on('pos:storage', (event, op, k, v) => {
    try {
      trusted(event);
      if (op === 'windowOverlay' || op === 'headerLayout') {
        event.returnValue = { ok: true, value: op === 'windowOverlay' ? windowOverlay : headerLayout };
        return;
      }
      if (op === 'practice') {
        event.returnValue = { ok: true, value: practice };
        return;
      }
      if (op !== 'version' && !/^(settings|hotelqr)\./.test(k)) throw Error();
      event.returnValue = {
        ok: true,
        value: op === 'version' ? app.getVersion() : access.storage(store, op, k, v),
      };
    } catch {
      event.returnValue = { ok: false };
    }
  });
  ipc('attention', () => {
    if (!locking && !win.isFocused() && !practice) win.flashFrame(true);
  });
  win.on('focus', () => win.flashFrame(false));
  function toggleFullScreen() {
    if (win.isKiosk()) win.setKiosk(false);
    else win.setFullScreen(!win.isFullScreen());
  }
  ipc('fullscreen', toggleFullScreen);
  ipc('kiosk', () => {
    access.operator();
    win.setKiosk(!win.isKiosk());
  });
  ipc('lock', lock);
  const onLogin=()=>!practice&&!locking&&!closing&&new URL(wc.getURL()).pathname==='/login';
  ipc('independentProfiles',()=>onLogin()?access.profiles():[]);
  let unlocking=false;
  ipc('independentUnlock',async(id,pin)=>{
    if(!onLogin()||unlocking)return null;
    unlocking=true;
    try{
      // A working server must always perform normal authentication.
      try{
        const check=await ses.fetch(origin+'/api/v1/auth/sso/status',{bypassCustomProtocolHandlers:true,credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(4500)});
        if(check.ok||check.status<500)return null;
      }catch{/* Only an unavailable service permits local operation. */}
      return onLogin()?access.unlock(id,pin):null;
    }finally{unlocking=false;}
  });
  let preparing=false;
  let repairing = false;
  if (shared) {
    const repair = require('./repair.cjs').repairLauncher({
      resources: process.resourcesPath,
      home: updateHome,
      digest: require('./package.json').repairSha256,
      blocked: async () => {
        if (preparing || locking || closing || win.isDestroyed() || wc.isLoading())
          return 'Wait for POS to finish its current operation.';
        if (printing) return 'Finish printing before repairing.';
        if (fs.existsSync(path.join(folder, 'pending-work')))
          return 'Sync pending orders, payments and offline work before repair.';
        const clean = await wc.executeJavaScript(`(() =>
          !!document.querySelector('.terminal-settings[open]') &&
          (location.pathname === '/' || !!document.querySelector('.pos-desk[data-pos-clean=yes]')) &&
          !document.querySelector('dialog[open]:not(.terminal-settings),[role=dialog]:not(.terminal-settings),[aria-busy=true]')
        )()`);
        if (!clean) return 'Save your work and open POS terminal from Home or an empty order.';
        return '';
      },
      confirm: async () => {
        const result = await dialog.showMessageBox(win, {
          message: 'Close POS and repair the Windows updater?',
          detail: 'Finish your shift and close POS in other Windows sessions first. Windows will ask for administrator approval. Repair restores the update service and hotel certificates. Reopen POS normally afterwards.',
          buttons: ['Cancel', 'Close POS and repair'],
          defaultId: 0,
          cancelId: 0,
        });
        return result.response === 1;
      },
      launch: (file) => shell.openPath(file),
      close: () => win.close(),
    });
    ipc('repairUpdater', async () => {
      access.operator();
      if (repairing) return 'Repair is already starting.';
      repairing = true;
      try {
        return await repair();
      } finally {
        repairing = false;
      }
    });
  }
  async function finishUpdate(target,safe,cleanScreen){
    if(repairing||preparing||!safe())return;
    preparing=true;
    let helper;
    try{
      helper=await require('./automatic.cjs').reopen();
      if(cleanScreen && !(await cleanScreen()))return;
      if(!safe() || fs.readFileSync(path.join(updateHome,'pending.txt'),'utf8').trim()!==target)return;
      fs.writeFileSync(path.join(folder,'check-updates'),'1');
      win.close();
      helper=null;
    }finally{helper?.kill();preparing=false;}
  }
  ipc('update', async (mode, version) => {
    const operator = access.operator();
    if (!shared) return 'Windows installation required.';
    const signal = () => fs.writeFileSync(path.join(folder, 'check-updates'), '1');
    const check = () => {
      if (locking || closing || access.operator() !== operator) throw Error('Session changed');
      if (printing)
        return 'Finish printing before updating.';
      if (fs.existsSync(path.join(folder, 'pending-work'))) return 'Sync pending work first.';
      try {
        if (version && version !== app.getVersion() &&
            fs.readFileSync(path.join(updateHome, 'pending.txt'), 'utf8').trim() === version)
          return 'staged';
      } catch {}
      return 'Waiting for the Windows service to download and verify the release.';
    };
    if (mode === 'request') signal();
    const status = check();
    if (mode !== 'install' || status !== 'staged') return status;
    const {response} = await dialog.showMessageBox(win, {
      message: 'Close POS to install ' + version + '?',
      detail: 'Save your order and close POS in all Windows sessions. The service will recheck approval before installing. POS will reopen at sign-in.',
      buttons: ['Cancel','Close POS and install'],defaultId: 0,cancelId: 0,
    });
    if (response !== 1) return 'staged';
    const final = check();
    if (final === 'staged') await finishUpdate(version,()=>check()==='staged');
    return final;
  });
  if (practice) {
    ipc('staffSignIn', async () => {
      const { response } = await dialog.showMessageBox(win, {
        message: 'Leave practice and open LadyLynx POS?',
        detail: 'Practice orders stay here. After staff sign-in, orders and payments are live.',
        buttons: ['Stay in practice', 'Open LadyLynx POS'],
        defaultId: 0,
        cancelId: 0,
      });
      if (response !== 1) return;
      // Start a separate process with the regular profile. Never switch a
      // training basket or its storage over to a live terminal.
      app.relaunch({ args: [] });
      app.quit();
    });
  }
  ipc('printers', async () => {
    access.operator();
    return (await wc.getPrintersAsync()).map((p) => p.name);
  });
  ipc('print', print);
  ipc('saveSummary', async (bytes, format, operator, documentName) => {
    jobKey(operator);
    if (
      !(bytes instanceof ArrayBuffer) ||
      bytes.byteLength > 15000000 ||
      !['pdf', 'xlsx'].includes(format) ||
      !Buffer.from(bytes)
        .subarray(0, format === 'pdf' ? 5 : 2)
        .equals(Buffer.from(format === 'pdf' ? '%PDF-' : 'PK'))
    )
      throw Error('Invalid summary');
    const result = await dialog.showSaveDialog(win, {
      defaultPath:
        typeof documentName === 'string' &&
        /^(Daily|Weekly|Monthly|Date-range)-summary-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}$/.test(documentName)
          ? documentName + '.' + format
          : format === 'pdf' &&
        typeof documentName === 'string' &&
        (/^(guest-folio|digital-|reconciliation-|vat-|refund-|Staff-|Breakfast-)[a-zA-Z0-9_-]{0,80}$/.test(
          documentName,
        ) ||
          /^Breakfast-worksheet-\d{4}-\d{2}-\d{2}$/.test(documentName))
          ? documentName + '.pdf'
          : 'Daily-summary-' + new Date().toISOString().slice(0, 10) + '.' + format,
      filters: [{ name: 'Report', extensions: [format] }],
    });
    if (result.canceled || !result.filePath) return 'Export cancelled.';
    jobKey(operator);
    if (path.extname(result.filePath).toLowerCase() !== '.' + format)
      throw Error('Keep the original file extension.');
    await fs.promises.writeFile(result.filePath, Buffer.from(bytes), { flag: 'wx', mode: 0o600 });
    return documentName ? 'Document saved.' : 'Summary saved.';
  });
  // A combined table check uses the existing guest-bill print stylesheet.
  ipc('tableBill', async () => {
    if (printing || practice) throw Error('Printer unavailable.');
    const operator = access.operator();
    printing = true;
    try {
      const { printer, save } = receiptQueue(access.printer(), await wc.getPrintersAsync(), false);
      if (
        save ||
        !operator ||
        access.operator() !== operator ||
        new URL(wc.getURL()).pathname !== '/assisted-orders/table-checks' ||
        !(await wc.executeJavaScript("Boolean(document.querySelector('.dining-check-print'))"))
      )
        throw Error('Open a table check and select a physical receipt printer.');
      await submitJob(wc, {
        silent: true,
        deviceName: printer,
        usePrinterDefaultPageSize: true,
        margins: { marginType: 'none' },
      });
      return 'Guest bill sent to ' + printer + '.';
    } finally {
      printing = false;
    }
  });
  ipc('jobs', jobs);
  ipc('checkPrint', (operator, at) => {
    if (printing) throw Error('Wait for printing to finish.');
    const history = jobs(operator);
    const item = history.find((j) => j.at === at && j.state === 'check output');
    if (!item) throw Error('Print no longer pending.');
    item.state = 'checked';
    store('write', jobKey(operator), JSON.stringify(history));
    return history;
  });
  powerMonitor.on('lock-screen', () => void lock());
  powerMonitor.on('suspend', () => void lock());
  wc.on('render-process-gone', () => void lock());
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat) return;
    if (input.key === 'F12' && !practice && new URL(wc.getURL()).pathname !== '/login') {
      event.preventDefault();
      void lock();
      return;
    }
    if (input.key === 'F11') {
      event.preventDefault();
      toggleFullScreen();
    }
  });
  const restrictNavigation = (e, url) => {
    const u = new URL(url);
    if (u.origin !== origin || u.protocol !== 'https:' || u.pathname.startsWith('/api/'))
      e.preventDefault();
  };
  wc.on('will-navigate', restrictNavigation);
  wc.on('will-redirect', restrictNavigation);
  wc.on('did-create-window', (child) => {
    child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    child.webContents.on('will-navigate', (e, url) => {
      if (!url.startsWith('blob:' + origin + '/')) e.preventDefault();
    });
  });
  wc.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') && !url.startsWith(origin + '/')) {
      void dialog
        .showMessageBox(win, {
          message: 'Open ' + new URL(url).hostname + ' in your browser?',
          buttons: ['Cancel', 'Open browser'],
          cancelId: 0,
        })
        .then(({ response }) => {
          if (response) void shell.openExternal(url);
        });
    }
    if (url === 'about:blank' || url.startsWith('blob:' + origin + '/'))
      return {
        action: 'allow',
        overrideBrowserWindowOptions: { webPreferences: { ...secure, preload: undefined } },
      };
    return { action: 'deny' };
  });
  wc.on('will-attach-webview', (e) => e.preventDefault());
  let closing = false;
  win.on('close', (e) => {
    if (
      !practice &&
      !printing &&
      !closing &&
      !locking &&
      new URL(wc.getURL()).pathname !== '/login'
    ) {
      e.preventDefault();
      closing = true;
      win.hide();
      void endOperator()
        .catch(() => {})
        .finally(() => win.destroy());
      return;
    }
    if (printing) {
      e.preventDefault();
      return;
    }
  });
  if(shared)require('./automatic.cjs').supervise({
    win,session:ses,origin,version:app.getVersion(),folder,home:updateHome,ipc,install:finishUpdate,
    local:()=>{
      if(repairing||locking||closing||win.isDestroyed()||wc.isLoading()||BrowserWindow.getAllWindows().some(w=>w!==win&&w.isVisible()))return 'busy';
      if(printing)return 'printing';
      if(fs.existsSync(path.join(folder,'pending-work')))return 'sync';
      return null;
    }
  });
  win.once('closed', () => {
    standby?.job.destroy();
    standby = queueLookup = undefined;
  });
  win.once('ready-to-show', () => {
    win.maximize();
    win.show();
    setTimeout(preparePrint, 1500);
  });
  await win.loadURL(origin + '/login');
}
if (shared && fs.existsSync(path.join(updateHome, 'applying'))) {
  dialog.showErrorBox('HotelQR update','An update is in progress. Please reopen POS in a moment.');
  app.quit();
} else if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_event, argv) => {
    for (const arg of argv) if (transfer.complete(arg)) break;
    win?.restore();
    win?.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app
    .whenReady()
    .then(start)
    .catch((err) => {
      console.error(err.message);
      dialog.showErrorBox(
        'LadyLynx POS',
        'Unable to open the protected workspace. Keep your application data and contact support.',
      );
      app.quit();
    });
}
