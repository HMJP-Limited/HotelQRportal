// Host-only maintenance. No executable paths or SQL are supplied by the portal.
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const ROOT = '/srv/hotelqr-provisioning',
  STORE = ROOT + '/20261218-rc21/artifacts';
const key =
  '-----BEGIN PUBLIC KEY-----\nMIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAwt3JWoI1pf7Jpnel/ymX\nCf8fiWvrd3hfoMMeIj+HemENtweqpOX/UiWZOpHeK4XrhzGQ8BcGnnisNszc1aSp\nSZzZMlKQDu7SAEhQgPjNrTkLJPSG06EiHebf712N8nHvjWDnvY5Kp5JUzEpWsP/e\nEBxsjvGWUFLPtvqKVU2KEyDDpHbkIuk8C+40mT3JIwzhdB6SuM+TIf+XyZfn7Bag\nihNeKf6qnWhqMbQBXe9ox/yG/udEJOdzJQJWcMERIbg+fa83Ays3MZji/rajduWJ\nMe6Y8j6RUTFrslNENh9TrtcUvL1p95Qam7+KQbMin1w00HI4V1zPNZJojDAaLgrz\ndkGFOaRytvmDCc3LDIEbopXXXn+PYjV5fOn0WSG8M84+L9PCcFTJleGRgdZgt0yp\n5mJoXyqZTWASu7v2dzxOwgUfMbnNjtjtd7/HrvgTGki64o5A9ayg9wIFtqxWpgRh\neSNLLI71BeemNSqe6s3y2o+1Q1euqMED5b5nzpNDCy+fAgMBAAE=\n-----END PUBLIC KEY-----';
const publisher = 'd06f9866ec0d924aaa81c0204306fe243b214363913ce9e7dd6bd466bc71aa84';
const digest = /^[a-f0-9]{64}$/;
const kinds = ['standard', 'legacy', 'setup'];
const hour = 3600000;
// Renewing an old manifest must not displace a newer version.
function cmp(a, b) {
  const parts = (v) => v.replace(/-legacy$/, '').replace(/^(\d+\.\d+\.\d+)$/, '$1-z');
  return parts(a).localeCompare(parts(b), 'en', { numeric: true });
}
function checkPolicy(s) {
  for (const k of kinds) assert(Number.isInteger(s[k]) && s[k] >= 3 && s[k] <= 100);
  assert(Number.isInteger(s.grace) && s.grace >= 1 && s.grace <= 720);
  assert([0, 80, 85, 90, 95].includes(s.threshold));
  for (const k of ['enabled', 'postPublish', 'daily']) assert.equal(typeof s[k], 'boolean');
}
function plan(state, files, now, run) {
  const { settings: s, queue, pins, devices } = state;
  checkPolicy(s);
  const active = files.filter((f) => !f.retired);
  const protectedVersions = new Map();
  function pin(version, reason) {
    if (!version) return;
    assert(
      active.some((f) => f.version === version && ['standard', 'legacy'].includes(f.kind)),
      'Missing required terminal release',
    );
    if (!protectedVersions.has(version)) protectedVersions.set(version, new Set());
    protectedVersions.get(version).add(reason);
  }
  for (const v of pins) pin(v, 'Manual protection');
  for (const d of devices) {
    for (const [field, label] of [
      ['version', 'Installed'],
      ['target', 'Assigned'],
      ['previous', 'Rollback'],
    ])
      pin(
        d[field],
        label +
          ' · ' +
          d.name +
          (d.blocked ? ' (blocked)' : '') +
          (field === 'target' && d.paused ? ' (paused)' : ''),
      );
  }
  for (const kind of kinds) {
    const list = active.filter((f) => f.kind === kind).sort((a, b) => cmp(b.version, a.version));
    for (const f of list.slice(0, s[kind])) pin(f.version, 'Latest ' + s[kind] + ' ' + kind);
    for (const channel of new Set(list.map((x) => x.channel)))
      pin(list.find((x) => x.channel === channel).version, 'Current ' + channel);
  }
  const next = {},
    rows = [],
    due = [];
  for (const f of files) {
    const reasons = [...(protectedVersions.get(f.version) || [])];
    if (f.kind === 'repair') reasons.push('Repair utility');
    if (f.held) reasons.push('Workspace hold');
    const row = { ...f, reasons };
    if (!f.retired && !reasons.length) {
      const since = queue[f.version] ?? (run ? now : null);
      if (since != null) {
        next[f.version] = since;
        row.due = since + s.grace * hour;
        if (row.due <= now && run) due.push(f);
      }
    }
    rows.push(row);
  }
  for (const f of due) delete next[f.version];
  return { rows, next, due };
}
function metadata(r) {
  const buf = Buffer.from(r.envelope.data, 'base64');
  assert(
    crypto.verify('sha256', buf, key, Buffer.from(r.envelope.signature, 'base64')),
    'Invalid signed release',
  );
  const m = JSON.parse(buf);
  assert(
    m.version === r.version &&
      m.publisher === publisher &&
      m.product === 'HotelQR POS' &&
      digest.test(m.sha256),
  );
  assert(m.platform === (m.version.endsWith('-legacy') ? 'win7-x64' : 'win-x64'));
  assert(['pilot', 'stable', 'emergency'].includes(m.channel));
  return m;
}
function trusted(p, dir = false) {
  const st = fs.lstatSync(p);
  assert(
    (dir ? st.isDirectory() : st.isFile()) && st.uid === 0 && !(st.mode & 0o022),
    'Unsafe release path',
  );
  return st;
}
function readFiles(store, state) {
  trusted(store, true);
  const gone = new Map(state.archived.map((a) => [a.sha, a]));
  const files = [],
    seen = new Set(),
    setups = new Map();
  for (const name of fs.readdirSync(store)) {
    const remote = name.endsWith('.remote');
    if (!remote && !name.endsWith('.exe')) continue;
    const sha = name.slice(0,remote?-7:-4);
    if (!remote && fs.existsSync(path.join(store,sha+'.remote'))) continue;
    assert(digest.test(sha));
    const base = path.join(store, sha);
    const st = trusted(base + (remote?'.remote':'.exe'));
    const size=remote?Number(fs.readFileSync(base+'.remote','utf8')):st.size;
    assert(Number.isSafeInteger(size)&&size>0);
    const label = base + '.name';
    trusted(label);
    const title = fs.readFileSync(label, 'utf8').trim();
    if(remote && /^Hotel(?:QR-Staff|QR-Station|-SKU)-[A-Za-z0-9.-]+[.]apk$/.test(title))continue;
    const match =
      /^HotelQR-POS-(RC[0-9.]+|v[0-9.]+)-(Standard-Windows10-11|Legacy-Update-Windows7-SP1|Legacy-AutoSetup-Windows7-SP1|Updater-Repair)-x64\.exe$/.exec(
        title,
      );
    assert(match, 'Unrecognized download name');
    const kind = match[2].startsWith('Standard')
      ? 'standard'
      : match[2].includes('AutoSetup')
        ? 'setup'
        : match[2].includes('Repair')
          ? 'repair'
          : 'legacy';
    const v = match[1].startsWith('RC') ? '1.0.0-rc.' + match[1].slice(2) : match[1].slice(1);
    const version = v + (kind === 'legacy' || kind === 'setup' ? '-legacy' : '');
    const f = {
      version,
      kind,
      sha,
      size,
      ...(remote?{remote:true}:{}),
      ...(fs.existsSync(base+".hold")?{held:true}:{}),
      bytes: remote?0:st.blocks * 512,
      links: st.nlink,
      retired: gone.has(sha),
      title,
    };
    assert(!seen.has(kind + version), 'Duplicate installer version');
    seen.add(kind + version);
    if (kind === 'setup') setups.set(version, f);
    files.push(f);
  }
  for (const record of state.releases) {
    const m = metadata(record),
      { version, channel, notes, issued, expires } = m;
    if (gone.has(m.sha256)) continue;
    const f = files.find((x) => x.sha === m.sha256);
    assert(
      f && f.version === version && f.size === m.size && ['standard', 'legacy'].includes(f.kind),
      'Missing or mismatched release package',
    );
    Object.assign(f, { channel, notes, issued, expires });
    if (f.kind === 'legacy') {
      const setup = setups.get(version);
      // The retired Windows 7 wrapper is optional for historical updates.
      if (!setup || setup.retired) continue;
      Object.assign(setup, { channel, notes, issued, expires });
    }
  }
  assert(
    files.every((f) => f.retired || f.kind === 'repair' || f.channel),
    'Uncatalogued installer',
  );
  return files;
}
function signature(st) {
  return [st.dev, st.ino, st.size, st.mtimeMs, st.ctimeMs, st.nlink].join(':');
}
function verifyFile(store, f) {
  if(f.remote){
    const pointer=path.join(store,f.sha+'.remote');
    const st=trusted(pointer);
    assert.equal(Number(fs.readFileSync(pointer,'utf8')),f.size);
    return signature(st);
  }
  const p = path.join(store, f.sha + (f.remote?'.remote':'.exe')),
    st = trusted(p);
  const fd = fs.openSync(
    p,
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NOATIME,
  );
  try {
    const hash = crypto.createHash('sha256'),
      buf = Buffer.alloc(1024 * 1024);
    for (let n; (n = fs.readSync(fd, buf));) hash.update(buf.subarray(0, n));
    assert.equal(hash.digest('hex'), f.sha, 'Installer integrity failure');
    assert.equal(signature(st), signature(fs.fstatSync(fd)));
    assert.equal(signature(st), signature(trusted(p)));
    return signature(st);
  } finally {
    fs.closeSync(fd);
  }
}
// Only a matching inode at an exact, generated location counts as an alias.
function aliases(root, store, files, exportsDir) {
  const map = new Map();
  for (const f of files) {
    const st = trusted(path.join(store, f.sha + (f.remote?'.remote':'.exe')));
    map.set(st.dev + ':' + st.ino, { f, paths: [] });
  }
  function visit(dir, level, held) {
    if (!fs.existsSync(dir)) return;
    const st = fs.lstatSync(dir);
    if (!st.isDirectory() || st.uid !== 0 || st.mode & 0o022 || st.dev !== fs.statSync(root).dev)
      return;
    const entries = fs.readdirSync(dir);
    held = held || entries.includes('HOLD');
    for (const name of entries) {
      const p = path.join(dir, name);
      if (name.endsWith('.exe')) {
        const meta = fs.lstatSync(p);
        const entry = map.get(meta.dev + ':' + meta.ino);
        if (!entry || !meta.isFile()) continue;
        const { f, paths } = entry;
        const folder = path.basename(dir);
        if (held) {
          f.held = true;
          continue;
        }
        if (
          (folder === 'origin' && name === f.sha + '.exe') ||
          ((folder === 'standard' || folder === 'legacy') &&
            name === 'HotelQR-POS-' + f.version + '-AllUsers-x64.exe') ||
          (folder === 'payload' && name === 'Legacy.exe' && f.kind === 'legacy') ||
          (/^bin$/.test(folder) && name === f.title && f.kind === 'setup')
        )
          paths.push(p);
      } else if (
        level < 6 &&
        (level === 0
          ? /^(?:20\d{6}-[a-z0-9-]+|[a-z][a-z0-9-]*\d+)$/.test(name) &&
            !['20261218-rc21', '20261218-rc26'].includes(name)
          : /^(?:release|origin|standard|legacy|setup\d*|payload|bin|next|final|quick-pay|fix|print-speed|rc[0-9-]+)$/.test(
              name,
            ))
      )
        visit(p, level + 1, held);
    }
  }
  assert(!fs.existsSync(path.join(root, 'HOLD')), 'Host hold');
  visit(root, 0, false);
  if (exportsDir) {
    // RC27 was staged inside RC26. Never traverse its prerequisite directory.
    const rc = path.join(root, '20261218-rc26');
    if (fs.existsSync(rc)) {
      trusted(rc, true);
      visit(path.join(rc, 'print-speed'), 2, fs.existsSync(path.join(rc, 'HOLD')));
    }
    trusted(exportsDir, true);
    for (const { f, paths } of map.values()) {
      if (f.kind === 'repair') continue;
      const label = /^HotelQR-POS-(RC[0-9.]+|v[0-9.]+)-[a-zA-Z0-9-]+\.exe$/.exec(f.title);
      if (!label) continue;
      const dir = path.join(exportsDir, 'HotelQR-' + label[1]);
      if (!fs.existsSync(dir)) continue;
      trusted(dir, true);
      const file = path.join(dir, f.title);
      if (!fs.existsSync(file)) continue;
      const link = fs.lstatSync(file);
      if (!link.isFile() || map.get(link.dev + ':' + link.ino)?.f !== f) continue;
      if (fs.existsSync(path.join(dir, 'HOLD')) || fs.existsSync(path.join(exportsDir, 'HOLD')))
        f.held = true;
      else paths.push(file);
    }
  }
  const result = new Map();
  for (const { f, paths } of map.values()) {
    f.recoverable = f.links === paths.length + 1 ? f.bytes : 0;
    result.set(f.sha, paths);
  }
  // Never split a held setup from its matching update.
  const held = new Set(files.filter((f) => f.held).map((f) => f.version));
  for (const f of files) if (held.has(f.version)) f.held = true;
  return result;
}
const encode = (x) =>
  "(convert_from(decode('" +
  Buffer.from(JSON.stringify(x)).toString('hex') +
  "','hex'),'UTF8')::jsonb)";
function postgres(input) {
  const text = execFileSync(
    '/usr/bin/docker',
    [
      'exec',
      '-i',
      'hotelqrportal-postgres-1',
      'psql',
      '-XqAt',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      'hotelqr',
      '-d',
      'hotelqr',
    ],
    {
      input: "SET statement_timeout='8s'; SET lock_timeout='700ms';\n" + input + ';\n',
      encoding: 'utf8',
      maxBuffer: 16000000,
      timeout: 15000,
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  );
  return text.trim() ? JSON.parse(text) : null;
}
const inventory = `SELECT jsonb_build_object(
 'revision', revision, 'property',property_id,'settings',settings,'pins',pins,'queue',queue,'requested',requested,
 'last',coalesce(snapshot->'schedule','{}'::jsonb),
 'devices',coalesce((SELECT jsonb_agg(jsonb_build_object(
   'name',CASE WHEN d."propertyId"=property_id THEN coalesce(d.terminal->>'name','Windows PC') ELSE 'Other property' END,
   'version',u.version,'previous',u.previous,'target',u.target,'paused',u.paused,'blocked',d.status='blocked')
   ORDER BY u."deviceId") FROM pos_updates u JOIN staff_devices d ON d.id=u."deviceId"),'[]'),
 'releases',coalesce((SELECT jsonb_agg(jsonb_build_object('version',version,'envelope',envelope) ORDER BY version) FROM pos_releases),'[]'),
 'archived',coalesce((SELECT jsonb_agg(jsonb_build_object('sha',sha,'version',version,'kind',kind,'done',cleaned_at IS NOT NULL) ORDER BY sha) FROM pos_release_archive),'[]')
 ) FROM pos_retention`;
function transact(db, state, query) {
  // Compare after hashing, holding the database locks for metadata changes only.
  db(`BEGIN;
 LOCK TABLE pos_retention IN EXCLUSIVE MODE NOWAIT;
 LOCK TABLE pos_updates, pos_releases, pos_release_archive IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 DO $$ BEGIN IF (${inventory}) IS DISTINCT FROM ${encode(state)}
 THEN RAISE EXCEPTION 'Concurrent release change'; END IF; END $$;
 ${query}; COMMIT`);
}
const log = (action, details) =>
  `INSERT INTO pos_retention_log(actor,action,details) VALUES ('host','${action}',${encode(details)});`;
function isBusy(store, files) {
  const keys = new Set(files.map((f) => trusted(path.join(store, f.sha + (f.remote?'.remote':'.exe'))).ino));
  for (const pid of fs.readdirSync('/proc').filter((p) => /^\d+$/.test(p))) {
    const folder = '/proc/' + pid + '/fd';
    try {
      for (const fd of fs.readdirSync(folder)) {
        try {
          if (keys.has(fs.statSync(folder + '/' + fd).ino)) return true;
        } catch (e) {
          if (!['ENOENT', 'ESRCH'].includes(e.code)) throw e;
        }
      }
    } catch (e) {
      if (!['ENOENT', 'ESRCH'].includes(e.code)) throw e;
    }
  }
  return false;
}
function purge(store, f, paths, stamp) {
  assert(digest.test(f.sha) && kinds.includes(f.kind) && !f.held);
  const p = path.join(store, f.sha + (f.remote?'.remote':'.exe')),
    st = trusted(p);
  assert.equal(signature(st), stamp);
  assert.equal(fs.readFileSync(path.join(store,f.sha+'.name'), 'utf8').trim(), f.title);
  for (const other of paths) {
    const check = trusted(other);
    assert(check.dev === st.dev && check.ino === st.ino);
    fs.unlinkSync(other);
  }
  const current = trusted(p);
  assert(
    current.ino === st.ino && current.dev === st.dev && current.nlink === st.nlink - paths.length,
  );
  fs.unlinkSync(p);
  // The tiny .name sidecar stays as publication evidence. The origin requires the executable.
  return !f.remote && current.nlink === 1 ? st.blocks * 512 : 0;
}
function schedule(state, now, usage) {
  const s = state.settings,
    last = { ...state.last };
  const fingerprint = crypto
    .createHash('sha256')
    .update(JSON.stringify(state.releases))
    .digest('hex');
  const day = new Date(now).toISOString().slice(0, 10);
  const reason =
    state.requested ||
    (s.enabled &&
      ((s.postPublish && last.catalogue !== fingerprint && 'publication') ||
        (s.daily && last.day !== day && 'daily') ||
        (s.threshold &&
          usage >= s.threshold &&
          (!last.pressure || now - last.pressure >= hour) &&
          'pressure') ||
        (Object.values(state.queue).some((ts) => ts + s.grace * hour <= now) && 'grace')));
  if (reason && reason !== 'preview') {
    last.day = day;
    last.catalogue = fingerprint;
    if (s.threshold && usage >= s.threshold) last.pressure = now;
  }
  return { reason, last };
}
function capacity(last, disk, now) {
  const free = disk.bavail * disk.bsize;
  const day = Math.floor(now / 86400000);
  const history = (last.history || []).filter((r) => r.day < day).slice(-89);
  return { free, volume: disk.blocks * disk.bsize, history: [...history, { day, free }] };
}
function run({
  db = postgres,
  store = STORE,
  root = ROOT,
  now = Date.now(),
  property,
  usage,
  archive,
}) {
  const exportsDir = archive?.exportsDir;
  const state = db(inventory);
  assert(state && state.property === property, 'Operator property unavailable');
  checkPolicy(state.settings);
  const { reason, last } = schedule(state, now, usage);
  Object.assign(last, capacity(last, fs.statfsSync(store), now));
  last.archive = !!archive;
  const pending = reason === 'preview' ? [] : state.archived.filter((f) => !f.done);
  const force = reason && reason !== 'preview';
  const files = readFiles(store, state);
  const locations = aliases(root, store, files, exportsDir);
  const { rows, next, due } = plan(state, files, now, force);
  const retiring = new Set([...pending, ...due].map((f) => f.sha));
  const remove = files.filter((f) => retiring.has(f.sha));
  if (archive && reason !== 'preview') {
    // Already unlinked packages can still be awaiting the final DB acknowledgement.
    archive.prepare(rows, state.releases, new Set(remove.map((f) => f.sha)), now);
  }
  const stamps = new Map();
  if (force || pending.length) {
    for (const f of files) {
      if (f.kind !== 'repair' && rows.find((r) => r.sha === f.sha).reasons.length && !f.retired)
        assert(f.expires * 1000 > now && f.issued * 1000 <= now, 'Protected manifest expired');
      if (remove.length || rows.find((r) => r.sha === f.sha).reasons.length) {
        stamps.set(f.sha, verifyFile(store, f));
      }
    }
  }
  // A deployment or an open download must never lose its staged recovery files.
  if (force && !remove.length)
    assert(
      !isBusy(
        store,
        files.filter((f) => next[f.version]),
      ),
      'Eligible installer is open',
    );
  const snapshot = {
    rows: rows.filter((f) => !f.retired && !retiring.has(f.sha)),
    schedule: last,
    usage,
    reason: reason || 'monitor',
  };
  const event = reason
    ? log(reason, { eligible: Object.keys(next).length, retired: due.map((f) => f.sha), usage })
    : '';
  if (remove.length) assert(!isBusy(store, remove), 'Installer is open');
  if (due.length) {
    for (const f of files)
      assert.equal(signature(trusted(path.join(store, f.sha + (f.remote?'.remote':'.exe')))), stamps.get(f.sha));
  }
  // Background inventory refreshes never rewrite a live queue or lock the update tables.
  if (!reason && !pending.length && require('node:util').isDeepStrictEqual(next, state.queue)) {
    db(`UPDATE pos_retention SET snapshot=${encode(snapshot)},checked_at=now(),fault=NULL
       WHERE revision=${state.revision} AND requested IS NULL AND queue=${encode(state.queue)}`);
    return snapshot;
  }
  transact(
    db,
    state,
    `
  ${
    due.length
      ? `INSERT INTO pos_release_archive(sha,version,kind,details)
     SELECT j->>'sha',j->>'version',j->>'kind',j FROM jsonb_array_elements(${encode(due)}) j;`
      : ''
  }
  UPDATE pos_retention SET queue=${encode(next)},snapshot=${encode(snapshot)},requested=NULL,checked_at=now(),fault=NULL;
  ${event}`,
  );
  if (!retiring.size) return snapshot;
  // The catalogue exclusion is durable before any unlink. Interrupted work is retried.
  const fresh = db(inventory);
  assert(fresh.revision === state.revision);
  assert.deepEqual(fresh.releases, state.releases);
  assert.deepEqual(fresh.devices, state.devices);
  const allowed = new Set(fresh.archived.filter((x) => !x.done).map((x) => x.sha));
  const final = aliases(root, store, files, exportsDir);
  assert(!isBusy(store, remove));
  const results = [];
  for (const f of remove) {
    assert(allowed.has(f.sha) && !f.held);
    assert.deepEqual(final.get(f.sha), locations.get(f.sha));
    results.push({ sha: f.sha, freed: purge(store, f, final.get(f.sha), stamps.get(f.sha)) });
  }
  const total = results.reduce((n, r) => n + r.freed, 0);
  db(`BEGIN;UPDATE pos_release_archive a SET cleaned_at=now(),freed=coalesce(
   (SELECT (j->>'freed')::bigint FROM jsonb_array_elements(${encode(results)}) j WHERE j->>'sha'=a.sha),0)
   WHERE a.sha IN (SELECT jsonb_array_elements_text(${encode([...retiring])}));
   ${log('cleaned', { files: retiring.size, bytes: total, freeBefore: last.free, freeAfter: capacity(last, fs.statfsSync(store), now).free })} COMMIT`);
  return snapshot;
}
module.exports = {
  capacity,
  run,
  plan,
  readFiles,
  verifyFile,
  purge,
  aliases,
  schedule,
  inventory,
};
if (require.main === module) {
  try {
    const disk = fs.statfsSync(STORE),
      used = disk.blocks - disk.bfree;
    const snapshot = run({
      archive:
        process.argv.includes('--archive') ||
        fs.existsSync('/var/lib/hotelqr-pos-archive/request.json')
          ? {
              exportsDir: '/run/hotelqr-release-exports',
              prepare: require('./pos-archive.cjs').prepare,
            }
          : undefined,
      property: fs.readFileSync('/etc/hotelqr-resources/property', 'utf8').trim(),
      usage: (100 * used) / (used + disk.bavail),
    });
    console.log(JSON.stringify({ reason: snapshot.reason, files: snapshot.rows.length }));
  } catch (e) {
    const problem =
      e.code === 'ARCHIVE_PENDING'
        ? 'Waiting for verified Storage Box backups. Check the POS archive service.'
        : e instanceof assert.AssertionError
          ? 'Release validation or fleet consistency check failed. Review the maintenance journal.'
          : 'Inventory unavailable. Check package storage and database connectivity.';
    console.error(
      problem,
      e.code,
      String(e.stack)
        .split('\n')
        .filter((s) => s.includes('at '))
        .slice(0, 3)
        .join('\n')
        .slice(0, 470),
    );
    try {
      postgres(`BEGIN; INSERT INTO pos_retention_log(actor,action,details)
        SELECT 'host','deferred',${encode({ problem })} FROM pos_retention WHERE fault IS DISTINCT FROM (${encode(problem)}#>>'{}');
        UPDATE pos_retention SET fault=${encode(problem)}#>>'{}',checked_at=now(); COMMIT`);
    } catch {}
    process.exitCode = 1;
  }
}
