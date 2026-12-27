const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

// This waiter inherits the interactive user's token. The SYSTEM service must
// never launch a cashier session. No version, path or script comes from the API.
function reopen(start = spawn) {
  // The signed helper lives outside the application tree being replaced.
  const helper = path.join(
    path.dirname(path.dirname(process.execPath)),
    'HotelQR Updates',
    'HotelQRResume-v1.exe',
  );
  const child = start(helper, [], {
    detached: true,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
    cwd: process.env.SystemRoot,
  });
  return new Promise((resolve, reject) => {
    let output = '',
      settled = false;
    const timeout = setTimeout(fail, 15000);
    function fail() {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      child.kill();
      reject(new Error('POS restart helper unavailable'));
    }
    child.once('error', fail);
    child.once('exit', fail);
    child.stdout.once('error', fail);
    child.stdout.on('data', (data) => {
      if (settled) return;
      output += data.toString();
      if (!output.includes('\n')) return;
      if (output.trim() !== 'READY') return fail();
      settled = true;
      clearTimeout(timeout);
      child.stdout.destroy();
      child.unref();
      resolve(child);
    });
  });
}

// Elapsed time alone is insufficient. Require fresh authorization and a
// matching signed stage before starting and again at the end of the notice.
function automatic({ clock = Date.now, check, local, notice, install }) {
  let pending = null,
    defer = 0,
    activity = clock(),
    running = false,
    epoch = 0;
  function cancel(postpone = false) {
    epoch++;
    if (postpone) defer = clock() + 1800000;
    if (pending) notice(null);
    pending = null;
  }
  function input() {
    activity = clock();
    // Activity can continue during a forced warning. Once the deadline arrives
    // any input invalidates the final readiness check, including helper startup.
    if (!pending?.force || activity >= pending.deadline) cancel();
  }
  async function poll() {
    if (running) return;
    running = true;
    const generation = epoch;
    try {
      const state = () =>
        local() || (clock() < defer ? 'postponed' : clock() - activity < 120000 ? 'busy' : null);
      const started = clock();
      const gate = await check(state() || (pending ? 'countdown' : 'idle'));
      const force = gate?.force === true;
      const blocked = () => (force ? local() : state());
      if (
        generation !== epoch ||
        clock() < started || clock() - started > 15000 ||
        (pending && clock() > pending.deadline + 30000) ||
        !gate?.ready ||
        !gate.job ||
        !gate.target ||
        blocked() ||
        (pending &&
          (pending.force !== force || pending.job !== gate.job || pending.target !== gate.target))
      )
        return cancel();
      if (!pending)
        pending = { force, job: gate.job, target: gate.target, deadline: clock() + 60000 };
      if (clock() < pending.deadline) return notice(pending);
      await install(pending.target, () => generation === epoch && !blocked());
      cancel();
    } catch {
      cancel();
    } finally {
      running = false;
    }
  }
  return { poll, input, cancel: () => cancel(), postpone: () => cancel(true) };
}
function supervise({ win, session, origin, version, folder, home, local, install, ipc }) {
  const wc = win.webContents;
  let job = '',
    meta = null,
    draft = false,
    offered = null,
    countdown = null;
  function stage() {
    try {
      return fs.readFileSync(path.join(home, 'pending.txt'), 'utf8').trim();
    } catch {
      return '';
    }
  }
  function announce() {
    if (!wc.isDestroyed()) wc.send('pos:maintenance', countdown ?? offered);
  }
  const controller = automatic({
    local,
    notice: (value) => {
      countdown = value;
      announce();
    },
    install: async (target, safe) => {
      if (stage() === target && safe()) await install(target, safe, cleanScreen);
    },
    async check(blocker) {
      // Only a current, server-authorized assignment may be displayed.
      offered = null;
      try {
        return await observe(blocker);
      } finally {
        if (!offered || countdown?.job !== offered.job || countdown?.force !== offered.force)
          countdown = null;
        announce();
      }
    },
  });
  async function observe(blocker) {
    const url = origin + '/api/v1/staff/pos-updates';
    const [cookie] = await session.cookies.get({ url, name: '__Host-hqr_staff_device' });
    if (!cookie) return;
    const body = {
      version,
      status: 'observe',
      job,
      blocker: draft && blocker === 'idle' ? 'draft' : blocker,
    };
    if (meta && /^[a-f0-9]{64}$/.test(meta.sha256) && meta.size > 0) {
      const file = path.join(home, meta.sha256 + '.exe');
      if (fs.existsSync(file + '.part'))
        body.percent = Math.min(
          99,
          Math.floor((fs.statSync(file + '.part').size * 100) / meta.size),
        );
      else if (stage() === meta.target) body.percent = 100;
    }
    const res = await session.fetch(url, {
      signal: AbortSignal.timeout(12000),
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      bypassCustomProtocolHandlers: true,
      signal: AbortSignal.timeout(8000),
      headers: { 'content-type': 'application/json', authorization: 'Device ' + cookie.value },
      body: JSON.stringify(body),
    });
    if (!res.ok) return;
    meta = await res.json();
    job = meta.job || '';
    if (!job || !meta.target || meta.target === version) return;
    offered = { job, target: meta.target, force: meta.force === true };
    if (!meta.ready || meta.target !== stage()) return;
    const safe = await cleanScreen();
    draft = !safe;
    if (!safe) return;
    return meta;
  }
  function cleanScreen() {
    return wc.executeJavaScript(`(() => {
      if(document.readyState!=='complete'||document.querySelector('dialog[open], [aria-busy=true], [role=dialog], [contenteditable=true]'))return false;
      if([...document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=range]), textarea')].some(x=>x.value && x.offsetWidth))return false;
      return location.pathname==='/' || location.pathname==='/login' ||
        !!document.querySelector('.pos-desk[data-pos-clean=yes]');
    })()`);
  }
  ipc('postpone', controller.postpone);
  ipc('activity', controller.input);
  wc.on('before-input-event', controller.input);
  wc.on('did-start-navigation', controller.cancel);
  const tick = setInterval(() => void controller.poll(), 15000);
  win.once('closed', () => clearInterval(tick));
  void controller.poll();
}
module.exports = { automatic, supervise, reopen };
