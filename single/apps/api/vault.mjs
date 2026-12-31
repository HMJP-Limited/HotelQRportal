// Operator CLI. Keys must be kept outside both the backup and the application.
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { randomBytes, createHash, createCipheriv, createDecipheriv } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm, stat, link, copyFile, constants } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
process.umask(0o077);
const [op, config, file, id] = process.argv.slice(2);
if (!['save', 'restore', 'verify'].includes(op) || !file)
  throw Error('save|restore|verify config.json filename [digest]');
const { keyFile, stores } = JSON.parse(await readFile(config, 'utf8'));
const key = await readFile(keyFile);
if (key.length !== 32 || !stores.length) throw Error('Require 32-byte key and at least one store');
const work = await mkdtemp(join(op === 'restore' ? dirname(file) : tmpdir(), 'vault-'));
const digest = async (path) => {
  const h = createHash('sha256');
  for await (const part of createReadStream(path)) h.update(part);
  return h.digest('hex');
};
try {
  const hash = op === 'save' ? await digest(file) : id;
  if (!/^[a-f0-9]{64}$/.test(hash)) throw Error('Invalid SHA-256');
  const name = hash + '.gcm',
    tmp = join(work, 'sealed');
  if (op === 'save') {
    const iv = randomBytes(12),
      cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(hash));
    await pipeline(createReadStream(file), cipher, createWriteStream(tmp));
    const { appendFile } = await import('node:fs/promises');
    await appendFile(tmp, Buffer.concat([iv, cipher.getAuthTag()]));
  }
  let ok = 0;
  for (const [i, s] of stores.entries()) {
    const path = join(work, 'copy' + i),
      out = path + '.clear';
    try {
      if (s.directory) {
        const remote = join(s.directory, name);
        if (op === 'save')
          try {
            await copyFile(tmp, remote, constants.COPYFILE_EXCL);
          } catch (e) {
            if (e.code !== 'EEXIST') throw e;
          }
        await copyFile(remote, path);
      } else {
        if (s.endpoint && new URL(s.endpoint).protocol !== 'https:') throw Error('HTTPS required');
        const client = new S3Client({
          region: s.region,
          endpoint: s.endpoint,
          forcePathStyle: true,
        });
        const req = { Bucket: s.bucket, Key: 'hotelqr/' + name };
        if (op === 'save')
          try {
            await client.send(
              new PutObjectCommand({
                ...req,
                Body: createReadStream(tmp),
                ContentLength: (await stat(tmp)).size,
                IfNoneMatch: '*',
              }),
            );
          } catch (e) {
            if (e.$metadata?.httpStatusCode !== 412) throw e;
          }
        await pipeline(
          (await client.send(new GetObjectCommand(req))).Body,
          createWriteStream(path),
        );
      }
      const end = (await stat(path)).size - 28;
      if (end <= 0) throw Error('Empty archive');
      const trailer = await Array.fromAsync(createReadStream(path, { start: end }));
      const buf = Buffer.concat(trailer),
        dec = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
      dec.setAAD(Buffer.from(hash));
      dec.setAuthTag(buf.subarray(12));
      await pipeline(createReadStream(path, { end: end - 1 }), dec, createWriteStream(out));
      if ((await digest(out)) !== hash) throw Error('Integrity error');
      if (op === 'restore') await link(out, file);
      ok++;
      console.log('Verified', i, hash);
      if (op === 'restore') break;
    } catch (e) {
      console.error('Store', i, e.code || e.name);
    } finally {
      await rm(path, { force: true });
      await rm(out, { force: true });
    }
  }
  if (!ok || (op !== 'restore' && ok !== stores.length)) throw Error('Incomplete coverage');
} finally {
  await rm(work, { recursive: true, force: true });
}
