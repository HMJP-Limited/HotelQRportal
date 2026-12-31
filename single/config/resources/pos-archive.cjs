// The offline retirement worker publishes a request. Only the separate upload
// service has a network and credentials. It has no write access to POS files.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const spool = '/var/lib/hotelqr-pos-archive';
const origin = '/srv/hotelqr-provisioning/20261218-rc21/artifacts';
const prefix = 'TernopilDew/HotelQR-POS-Archive';
const digest = /^[a-f0-9]{64}$/;
const hash = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const hour = 3600000;

function write(filename, text) {
  const tmp = filename + '.' + crypto.randomUUID();
  const fd = fs.openSync(tmp, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, text);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, filename);
}

function checkFile(file) {
  assert(digest.test(file.sha) && Number.isSafeInteger(file.size) && file.size > 0);
  assert(['standard', 'setup', 'legacy'].includes(file.kind));
  assert(/^HotelQR-POS-[A-Za-z0-9.-]{1,100}-x64\.exe$/.test(file.title));
  assert(file.envelope?.data && file.envelope?.signature);
}

function receipt(dir, file) {
  checkFile(file);
  return path.join(dir, 'verified', file.sha + '.json');
}

function confirmed(dir, file, now, ttl) {
  try {
    const name = receipt(dir, file);
    const st = fs.lstatSync(name);
    if (st.uid !== process.getuid() || !st.isFile() || st.mode & 0o022 || st.nlink !== 1)
      return false;
    const proof = JSON.parse(fs.readFileSync(name, 'utf8'));
    return (
      proof.record === hash(JSON.stringify(file)) &&
      digest.test(proof.inventory) &&
      proof.sha === file.sha &&
      Number.isSafeInteger(proof.at) &&
      proof.at <= now &&
      now - proof.at < ttl
    );
  } catch {
    return false;
  }
}

// Never put device information, account identifiers or a local path in requests.
function prepare(rows, releases, removing, now, dir = spool) {
  const envelopes = new Map(releases.map((r) => [r.version, r.envelope]));
  const files = rows
    .filter((f) => !f.reasons.length && (f.due || removing.has(f.sha)))
    .map(({ sha, kind, size, title, version }) => ({
      sha,
      kind,
      size,
      title,
      version,
      envelope: envelopes.get(version),
    }))
    .sort((a, b) => a.sha.localeCompare(b.sha));
  const ready = new Set();
  for (const f of files) {
    checkFile(f);
    if (removing.has(f.sha) && confirmed(dir, f, now, 24 * hour)) ready.add(f.sha);
  }
  const name = path.join(dir, 'request.json');
  const request = JSON.stringify(files);
  if (!fs.existsSync(name) || fs.readFileSync(name, 'utf8') !== request) write(name, request);
  if (ready.size !== removing.size) {
    const err = Error('POS archive verification pending');
    err.code = 'ARCHIVE_PENDING';
    throw err;
  }
}

function storage() {
  const dest = process.env.BOX_DEST;
  assert(/^[a-zA-Z0-9_-]+@[a-zA-Z0-9.-]+$/.test(dest) && !dest.startsWith('-'));
  const cred = process.env.CREDENTIALS_DIRECTORY;
  const args = [
    '-F',
    '/dev/null',
    '-p',
    '23',
    '-o',
    'IdentityAgent=none',
    '-o',
    'IdentitiesOnly=yes',
    '-o',
    'BatchMode=yes',
    '-o',
    'StrictHostKeyChecking=yes',
    '-o',
    'HostKeyAlgorithms=ssh-ed25519',
    '-o',
    'GlobalKnownHostsFile=/dev/null',
    '-o',
    'UserKnownHostsFile=' + path.join(cred, 'known_hosts'),
    '-o',
    'ConnectTimeout=15',
    '-o',
    'ServerAliveInterval=30',
    '-o',
    'ServerAliveCountMax=3',
    '-i',
    path.join(cred, 'identity'),
    dest,
  ];
  function cmd(words, input) {
    const fd = typeof input === 'number';
    return execFileSync('/usr/bin/ssh', [...args, ...words], {
      encoding: 'utf8',
      timeout: 600000,
      maxBuffer: 16 * 1024 * 1024,
      stdio: [fd ? input : 'pipe', 'pipe', 'pipe'],
      input: fd ? undefined : input,
    });
  }
  return {
    async restore(file) {
      checkFile(file);
      const proc = require('node:child_process').spawn(
        '/usr/bin/ssh',
        [...args, 'cat', prefix + '/sha256/' + file.sha + '.exe'],
        { timeout: 600000, stdio: ['ignore', 'pipe', 'ignore'] },
      );
      const exit = require('node:events').once(proc, 'close');
      await verifyStream(proc.stdout, file);
      assert.equal((await exit)[0], 0);
    },
    list: (folder) => new Set(cmd(['ls', folder]).trim().split(/\s+/)),
    sum(names) {
      const lines = cmd(['sha256sum', ...names])
        .trim()
        .split('\n');
      assert.equal(lines.length, names.length);
      return lines.map((line, i) => {
        const fields = line.split(/\s+/);
        assert.equal(fields[1], names[i]);
        assert(digest.test(fields[0]));
        return fields[0];
      });
    },
    put(name, expected, input) {
      // Only replace an incomplete temporary upload. Never replace a mismatching backup.
      const temp = name + '.upload';
      cmd(['dd', 'of=' + temp, 'bs=1048576'], input);
      assert.equal(this.sum([temp])[0], expected);
      cmd(['mv', temp, name]);
    },
  };
}

function sync(dir, store, box, now = Date.now()) {
  const request = fs.readFileSync(path.join(dir, 'request.json'), 'utf8');
  const files = JSON.parse(request);
  files.forEach(checkFile);
  const due = files.filter((f) => !confirmed(dir, f, now, 12 * hour));
  if (!due.length) return 0;
  // A failed refresh must never leave a previously accepted result in place.
  for (const f of due) fs.rmSync(receipt(dir, f), { force: true });
  const folder = prefix + '/sha256';
  const manifest = hash(request),
    index = prefix + '/inventory/' + manifest + '.json';
  const existing = box.list(folder);
  for (const f of due) {
    const basename = f.sha + '.exe';
    if (existing.has(basename)) continue;
    const fd = fs.openSync(
      path.join(store, basename),
      fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW,
    );
    try {
      const st = fs.fstatSync(fd);
      assert(
        st.isFile() && st.uid === process.getuid() && !(st.mode & 0o022) && st.size === f.size,
      );
      box.put(folder + '/' + basename, f.sha, fd);
    } finally {
      fs.closeSync(fd);
    }
  }
  if (!box.list(prefix + '/inventory').has(manifest + '.json')) box.put(index, manifest, request);
  assert.equal(box.sum([index])[0], manifest);
  for (let i = 0; i < due.length; i += 12) {
    const batch = due.slice(i, i + 12);
    const sums = box.sum(batch.map((f) => folder + '/' + f.sha + '.exe'));
    assert.deepEqual(
      sums,
      batch.map((f) => f.sha),
    );
    for (const f of batch)
      write(
        receipt(dir, f),
        JSON.stringify({
          sha: f.sha,
          at: now,
          inventory: manifest,
          record: hash(JSON.stringify(f)),
        }),
      );
  }
  return due.length;
}
async function verifyStream(stream, file) {
  const h = crypto.createHash('sha256');
  let bytes = 0;
  for await (const chunk of stream) {
    bytes += chunk.length;
    assert(bytes <= file.size);
    h.update(chunk);
  }
  assert.equal(bytes, file.size);
  assert.equal(h.digest('hex'), file.sha);
}
module.exports = { prepare, sync, storage, verifyStream };
if (require.main === module) {
  try {
    const box = storage();
    console.log('Verified POS packages', sync(spool, origin, box));
    const files = JSON.parse(fs.readFileSync(path.join(spool, 'request.json'), 'utf8'));
    const result = path.join(spool, 'verified', 'restore-check.json');
    const day = Math.floor(Date.now() / 86400000);
    if (
      files.length &&
      (!fs.existsSync(result) || JSON.parse(fs.readFileSync(result, 'utf8')).day !== day)
    ) {
      const file = files[day % files.length];
      box
        .restore(file)
        .then(() => write(result, JSON.stringify({ day, sha: file.sha, size: file.size })))
        .catch(() => {
          console.error('Archive recovery test failed');
          process.exitCode = 1;
        });
    }
  } catch (e) {
    console.error(
      'POS archive incomplete. Check the Storage Box connection and checksums.',
      e.code,
      String(e.stack)
        .split('\n')
        .find((s) => s.includes('at ') && s.includes('pos-archive.cjs')),
    );
    process.exitCode = 1;
  }
}
