const { createHash, randomBytes } = require('node:crypto');

const hex = () => randomBytes(32).toString('hex');
const digest = (value) => createHash('sha256').update(value).digest('hex');

// A callback has no authority on its own. Only the running instance that
// opened the browser holds the verifier for the pending one-time grant.
function browserTransfer() {
  let pending;
  function cancel() {
    if (!pending) return;
    clearTimeout(pending.timer);
    pending.resolve(null);
    pending = undefined;
  }
  return {
    cancel,
    begin(open) {
      cancel();
      const state = hex(),
        verifier = hex();
      return new Promise((resolve) => {
        pending = {
          state,
          verifier,
          resolve,
          expires: Date.now() + 300000,
          timer: setTimeout(cancel, 300000),
        };
        Promise.resolve()
          .then(() => open('#native_challenge=' + digest(verifier) + '&native_state=' + state))
          .catch(() => {
            if (pending?.state === state) cancel();
          });
      });
    },
    complete(url) {
      if (!pending || Date.now() >= pending.expires || typeof url !== 'string' || url.length > 200)
        return false;
      const match = /^hotelqr-native:\/\/signin\/?\?state=([a-f0-9]{64})&code=([a-f0-9]{64})$/.exec(
        url,
      );
      if (!match || match[1] !== pending.state) return false;
      clearTimeout(pending.timer);
      pending.resolve({ code: match[2], verifier: pending.verifier });
      pending = undefined;
      return true;
    },
  };
}

// Bind privileged IPC to successful HTTPS responses, never a renderer-supplied user id.
function terminalAccess(practice) {
  let account,
    token,
    policy,
    epoch = 0;
  function reset() {
    epoch++;
    account = token = policy = undefined;
  }
  function operator() {
    if (practice) return 'practice';
    if (!policy) throw Error('Sign in on an approved terminal.');
    return account;
  }
  return {
    reset,
    operator,
    async request(req, send) {
      const path = new URL(req.url).pathname;
      const login =
        /^\/api\/v1\/auth\/(login|profiles\/login|mfa\/confirm|badge\/login|native\/exchange|passkeys\/authentication\/verify)$/.test(
          path,
        );
      const terminal = path === '/api/v1/staff/mobile/terminal';
      const refresh = path === '/api/v1/auth/refresh';
      if (req.method !== 'POST' || practice) return send();
      if (login || path === '/api/v1/auth/logout') reset();
      if (!login && !terminal && !refresh) return send();
      const current = epoch;
      if (terminal && (!account || digest(req.headers.get('authorization') || '') !== token))
        return new Response(null, { status: policy && account ? 401 : 403 });
      const result = await send();
      if (current !== epoch) return new Response(null, { status: 401 });
      if (!result.ok) {
        // An expired access token on the heartbeat is retried after refresh.
        // Keep the operator binding until the session or approval is actually denied.
        if ((refresh && result.status === 401) || result.status === 403) reset();
        return result;
      }
      const body = await result.clone().json();
      if (current !== epoch) return new Response(null, { status: 401 });
      if (terminal) {
        if (
          !body?.name ||
          typeof body.cash !== 'boolean' ||
          typeof body.printer !== 'string' ||
          typeof body.outletId !== 'string'
        )
          throw Error('Invalid terminal policy');
        policy = { ...body, station: body.station ?? 'all' };
      } else {
        if (login && /^[a-zA-Z0-9-]{1,64}$/.test(body.user?.id ?? '')) account = body.user.id;
        if (account && typeof body.accessToken === 'string' && body.accessToken)
          token = digest('Bearer ' + body.accessToken);
      }
      return result;
    },
    storage(store, op, key, value) {
      if (typeof key !== 'string') throw Error('Invalid key');
      if (/^settings\.(name|printer|start|outlet|station)$/.test(key) && op === 'read') {
        return policy?.[key === 'settings.outlet' ? 'outletId' : key.slice(9)] ?? '';
      }
      // Kitchen and bar share one offline queue per signed-in operator.
      if (key.startsWith('hotelqr.kds.offline-actions.v1.')) {
        if (
          key !== 'hotelqr.kds.offline-actions.v1.' + operator() ||
          !['read', 'write'].includes(op)
        )
          throw Error('Operator mismatch');
        return store(op, key, value);
      }
      const match =
        /^hotelqr\.(?:mobile\.draft|assisted\.pending|cash\.pending|held|delivery|favourites|catalogue|outbox|check\.part)\.([a-zA-Z0-9-]+)(?:\.|$)/.exec(
          key,
        );
      if (!match || match[1] !== operator() || (op === 'keys' && !key.endsWith('.')))
        throw Error('Operator mismatch');
      return store(op, key, value);
    },
    printer() {
      operator();
      return policy?.printer || '';
    },
  };
}
module.exports = { browserTransfer, terminalAccess };
