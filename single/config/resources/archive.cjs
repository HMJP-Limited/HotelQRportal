'use strict';
// The worker sees only the completed archive, never PGDATA or the active WAL.
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const hash = (b) => createHash('sha256').update(b).digest('hex');
const block = Buffer.alloc(4096);
const segment = 16 * 1024 * 1024;

function compact(root, name, dir, now, report) {
  const file = root + '/' + name;
  const stamp = fs.lstatSync(file, { bigint: true });
  const before = fs.lstatSync(file);
  if (!before.isFile() || before.size !== segment || before.nlink !== 1 ||
      before.uid !== process.getuid() || before.gid !== process.getgid() ||
      (before.mode & 511) !== 384 || now - before.mtimeMs < 600000 ||
      before.blocks * 512 < segment) return;
  report.eligible++;
  if (report.checked >= 32) return;
  report.checked++;
  const original = fs.readFileSync(file);
  assert.equal(original.length, segment);
  // A killed worker can leave its private temporary file, never a partial segment.
  const tmp = root + '/.hqr-sparse-' + name;
  if (fs.existsSync(tmp)) {
    const s = fs.lstatSync(tmp);
    assert(s.isFile() && s.uid === before.uid && s.nlink === 1);
    fs.unlinkSync(tmp);
  }
  let fd = fs.openSync(tmp, 'wx', 0o600);
  try {
    fs.ftruncateSync(fd, segment);
    for (let i = 0; i < segment; i += block.length) {
      if (!original.subarray(i, i + block.length).equals(block)) {
        assert.equal(fs.writeSync(fd, original, i, block.length, i), block.length);
      }
    }
    fs.futimesSync(fd, before.atimeMs / 1000, before.mtimeMs / 1000);
    fs.fsyncSync(fd);
    const copy = fs.fstatSync(fd);
    fs.closeSync(fd);
    fd = null;
    if (copy.blocks >= before.blocks) return;
    assert(copy.mode === before.mode && copy.uid === before.uid && copy.gid === before.gid);
    assert(Math.abs(copy.mtimeMs - before.mtimeMs) < 1);
    const bytes = fs.readFileSync(tmp);
    assert(bytes.equals(original) && hash(bytes) === hash(original));
    const current = fs.lstatSync(file, { bigint: true });
    assert(current.ino === stamp.ino && current.ctimeNs === stamp.ctimeNs
      && current.nlink === 1n && fs.readFileSync(file).equals(original));
    fs.renameSync(tmp, file);
    fs.fsyncSync(dir);
    report.files++;
    report.bytes += (before.blocks - copy.blocks) * 512;
  } finally {
    if (fd !== null) fs.closeSync(fd);
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}

function run(root, now = Date.now()) {
  const report = { at: Math.floor(now / 1000), files: 0, bytes: 0, checked: 0, eligible: 0 };
  const names = fs.readdirSync(root).filter(n => /^[0-9A-F]{24}$/.test(n)).sort();
  assert(names.length, 'Archive not found');
  const dir = fs.openSync(root, 'r');
  try {
    // Rotate the scan so already dense segments cannot starve later ones.
    const start = (Math.floor(now / 600000) * 32) % names.length;
    for (const n of names.slice(start).concat(names.slice(0, start))) compact(root, n, dir, now, report);
  } finally {
    fs.closeSync(dir);
  }
  return report;
}
module.exports = {run};
if (require.main === module) console.log(JSON.stringify(run('/archive')));
