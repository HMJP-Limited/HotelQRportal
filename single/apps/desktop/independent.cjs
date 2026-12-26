// Main process only. No PIN, access token, refresh cookie or MFA secret is persisted.
const { randomBytes, scryptSync, timingSafeEqual } = require('node:crypto');
const prefix = 'independent.';
const lifetime = 12 * 60 * 60 * 1000;
const allowed = ['front_desk','waiter','cashier'];
const operator = (u) => !u?.supervisor && Array.isArray(u?.roles) &&
 !u.roles.some(r=>['manager','director','supervisor','accountant','group_admin','property_admin'].includes(r.role)) &&
 u.roles.some(r=>allowed.includes(r.role));
const derive = (pin, salt) => scryptSync(pin, salt, 32, { N: 32768, maxmem: 64 * 1024 * 1024 });
function independent(store, device, clock = Date.now) {
  const read = (k) => JSON.parse(store('read', k) || 'null');
  const rows = () => store('keys', prefix).map(read).filter(Boolean);
  const valid = (r) =>
    r && operator(r.user) && r.device === device && r.at <= clock() && r.until > clock() && r.failures < 5;
  const remove = (id) => store('write', prefix + id, null);
  return {
    profiles: () =>
      rows()
        .filter(valid)
        .map(({ user, until }) => ({ id: user.id, name: user.name, until })),
    forget: remove,
    prune: (profiles) => {
      for (const r of rows())
        if (!profiles.some((p) => p.id === r.profile) || r.until <= clock()) remove(r.user.id);
    },
    revoke: (profile) => {
      for (const r of rows()) if (r.profile === profile) remove(r.user.id);
    },
    enroll(user, policy, { id, pin }) {
      if (
        !device ||
        !/^[0-9]{6}$/.test(pin) ||
        typeof id !== 'string' ||
        !user?.id ||
        !Array.isArray(user.roles)
      )
        return;
      remove(user.id);
      if (
        !operator(user) || policy.station !== 'all' ||
        !user.roles.some(
          (r) =>
            allowed.includes(r.role) &&
            (!policy.outletId || !r.outletId || r.outletId === policy.outletId),
        )
      )
        return;
      const salt = randomBytes(24).toString('hex'),
        at = clock();
      store(
        'write',
        prefix + user.id,
        JSON.stringify({
          device,
          profile: id,
          user: { id: user.id, name: user.name, email: '', roles: user.roles },
          policy: {
            name: policy.name,
            printer: policy.printer,
            outletId: policy.outletId,
            station: policy.station,
            cash: policy.cash,
          },
          at,
          until: at + lifetime,
          failures: 0,
          salt,
          verifier: derive(pin, salt).toString('hex'),
        }),
      );
    },
    unlock(id, pin) {
      if (
        typeof id !== 'string' ||
        !/^[a-zA-Z0-9-]{1,64}$/.test(id) ||
        typeof pin !== 'string' ||
        !/^\d{6}$/.test(pin)
      )
        return null;
      const row = read(prefix + id);
      if (!valid(row)) return null;
      const ok = timingSafeEqual(derive(pin, row.salt), Buffer.from(row.verifier, 'hex'));
      row.failures = ok ? 0 : row.failures + 1;
      store('write', prefix + id, JSON.stringify(row));
      return ok ? { user: row.user, policy: row.policy, until: row.until } : null;
    },
  };
}
module.exports = { independent };
