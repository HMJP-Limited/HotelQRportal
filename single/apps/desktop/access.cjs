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
function terminalAccess(practice, onHeaderLayout = () => {}) {
  let account,
    token,
    policy,
    local,
    candidate,
    offlineUntil,
    epoch = 0;
  function reset() {
    epoch++;
    account = token = policy = candidate = offlineUntil = undefined;
  }
  function operator() {
    if (practice) return 'practice';
    if (offlineUntil && Date.now() >= offlineUntil) reset();
    if (!policy) throw Error('Sign in on an approved terminal.');
    return account;
  }
  return {
    reset,
    operator,
    bind(localVault) {
      local = localVault;
    },
    profiles() {
      return practice || policy ? [] : (local?.profiles() ?? []);
    },
    unlock(id, pin) {
      if (practice || account || policy) return null;
      const result = local?.unlock(id, pin);
      if (!result) return null;
      reset();
      account = result.user.id;
      offlineUntil = result.until;
      policy = result.policy;
      return { user: result.user, until: offlineUntil, cash: policy.cash };
    },
    async request(req, send) {
      const path = new URL(req.url).pathname;
      const login =
        /^\/api\/v1\/auth\/(login|profiles\/login|mfa\/confirm|badge\/login|native\/exchange|passkeys\/authentication\/verify)$/.test(
          path,
        );
      const terminal = path === '/api/v1/staff/mobile/terminal';
      const refresh = path === '/api/v1/auth/refresh';
      if (offlineUntil && path !== '/api/v1/auth/sso/status' && path.startsWith('/api/'))
        return new Response(null, { status: 503 });
      if (!practice && local && path === '/api/v1/auth/profiles') {
        const owner = account;
        const response = await send();
        if (response.ok) {
          if (req.method === 'GET') local.prune(await response.clone().json());
          if (req.method === 'POST' && owner) local.forget(owner);
        }
        return response;
      }
      if (req.method !== 'POST' || practice) return send();
      if (login || path === '/api/v1/auth/logout') reset();
      if (!login && !terminal && !refresh) return send();
      const current = epoch;
      if (terminal && (!account || digest(req.headers.get('authorization') || '') !== token))
        return new Response(null, { status: policy && account ? 401 : 403 });
      const profile =
        local && path === '/api/v1/auth/profiles/login' ? await req.clone().json() : null;
      const result = await send();
      if (current !== epoch) return new Response(null, { status: 401 });
      if (!result.ok) {
        // An expired access token on the heartbeat is retried after refresh.
        // Keep the operator binding until the session or approval is actually denied.
        if (profile && [401, 403, 429].includes(result.status)) local.revoke(profile.id);
        if ((refresh && result.status === 401) || result.status === 403) {
          if (account) local?.forget(account);
          reset();
        }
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
        onHeaderLayout(body.headerLayout);
        if (candidate) {
          try {
            local.enroll(candidate.user, policy, candidate.profile);
          } catch {
            console.warn('Unable to prepare independent sign-in.');
          } finally {
            candidate = undefined;
          }
        }
      } else {
        if (login && /^[a-zA-Z0-9-]{1,64}$/.test(body.user?.id ?? '')) account = body.user.id;
        if (profile && account)
          candidate = { profile: { id: profile.id, pin: profile.pin }, user: body.user };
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
      if (
        offlineUntil &&
        (!/^hotelqr\.(?:mobile\.draft|held|favourites|catalogue|finance|outbox|assisted\.pending)\./.test(
          key,
        ) ||
          (op === 'write' && /^hotelqr\.(catalogue|assisted\.pending)\./.test(key)))
      )
        throw Error('Online sign-in required.');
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
        /^hotelqr\.(?:mobile\.draft|assisted\.pending|cash\.pending|held|delivery|favourites|catalogue|finance|outbox|check\.part)\.([a-zA-Z0-9-]+)(?:\.|$)/.exec(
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
