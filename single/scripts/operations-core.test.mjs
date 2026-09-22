/** Dependency-light regression tests. These do NOT replace Nest/Prisma/browser integration tests. */
import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve, relative, join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
const require = createRequire(import.meta.url);
const ts = require(process.env.HOTELQR_TYPESCRIPT_PATH || 'typescript');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const build = mkdtempSync(join(tmpdir(), 'hotelqr-core-'));
writeFileSync(join(build, 'package.json'), '{"type":"module"}');
after(() => rmSync(build, { recursive: true, force: true }));
const generated = new Set();
function compile(path) {
  const source = resolve(root, path);
  assert.ok(!relative(root, source).startsWith('..'));
  const output = resolve(build, path.replace(/\.ts$/, '.js'));
  if (generated.has(source)) return output;
  generated.add(source);
  const transformed = ts.transpileModule(readFileSync(source, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
    reportDiagnostics: true,
  });
  assert.equal((transformed.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error).length, 0);
  for (const match of transformed.outputText.matchAll(/(?:from\s*|import\s*)['"](\.[^'"]+)['"]/g)) {
    compile(relative(root, resolve(dirname(source), match[1].replace(/\.js$/, '.ts'))));
  }
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, transformed.outputText);
  return output;
}
const load = (path) => import(pathToFileURL(compile(path)).href);
const { CredentialVault } = await load('apps/api/src/operations/credential-vault.ts');
const context = await load('apps/api/src/common/execution-context.ts');
const logs = await load('apps/api/src/common/safe-logging.ts');
const { textDirection } = await load('packages/contracts/src/text-direction.ts');
const keys = { current: randomBytes(32).toString('base64'), old: randomBytes(32).toString('base64') };
const vault = new CredentialVault(JSON.stringify(keys), 'current');
const binding = 'property-a:psp:1';
const secret = { secretKey: 'fixture-not-a-provider-secret', webhookSecret: 'fixture-only' };

test('vault encrypts, authenticates and recovers a credential record', () => {
  const envelope = vault.seal(secret, binding);
  assert.deepEqual(vault.open(envelope, binding), secret);
  assert.ok(!envelope.includes(secret.secretKey));
});
test('vault uses a fresh nonce for identical plaintext', () => {
  assert.notEqual(vault.seal(secret, binding), vault.seal(secret, binding));
});
for (const changedBinding of ['property-b:psp:1', 'property-a:firs:1', 'property-a:psp:2']) {
  test(`vault rejects a different associated-data binding: ${changedBinding}`, () => {
    assert.throws(() => vault.open(vault.seal(secret, binding), changedBinding), /authentication failed/);
  });
}
for (const part of [2, 3, 4]) {
  test(`vault rejects a bit flipped in authenticated envelope segment ${part}`, () => {
    const pieces = vault.seal(secret, binding).split('.');
    const data = Buffer.from(pieces[part], 'base64url'); data[0] ^= 1;
    pieces[part] = data.toString('base64url');
    assert.throws(() => vault.open(pieces.join('.'), binding), /authentication failed/);
  });
}
test('vault rejects unknown, malformed, oversized and noncanonical envelope fields', () => {
  const envelope = vault.seal(secret, binding);
  for (const value of ['', `${envelope}.extra`, envelope.replace('.current.', '.missing.'), envelope.replace('v1.', 'v2.'), envelope.replace(/\./, '.=')]) {
    assert.throws(() => vault.open(value, binding), /authentication failed/);
  }
  const pieces = envelope.split('.'); pieces[3] += '=';
  assert.throws(() => vault.open(pieces.join('.'), binding), /authentication failed/);
});
test('vault key rotation preserves access only while the old key is retained', () => {
  const older = new CredentialVault(JSON.stringify(keys), 'old');
  const encrypted = older.seal(secret, binding);
  assert.deepEqual(vault.open(encrypted, binding), secret);
  const retired = new CredentialVault(JSON.stringify({ current: keys.current }), 'current');
  assert.throws(() => retired.open(encrypted, binding), /authentication failed/);
});
test('vault fails closed with no key and rejects malformed keyrings', () => {
  const disabled = new CredentialVault(undefined, undefined);
  assert.equal(disabled.available, false);
  assert.throws(() => disabled.seal(secret, binding), /not configured/);
  for (const invalid of ['[]', 'null', '{"bad":"short"}', JSON.stringify(keys)]) {
    assert.throws(() => new CredentialVault(invalid, 'missing'));
  }
});
test('incoming correlation IDs are length and character constrained', () => {
  assert.equal(context.correlationId('fixture.trace-1'), 'fixture.trace-1');
  for (const value of ['', 'secret\r\nHeader: value', 'a'.repeat(65), ['multiple'], undefined]) {
    assert.match(context.correlationId(value), /^[a-f0-9-]{36}$/);
  }
});
test('concurrent asynchronous requests cannot overwrite each other’s trace or property', async () => {
  await Promise.all(Array.from({ length: 20 }, (_, index) => context.withExecutionContext({ correlationId: `request-${index}`, propertyIds: [`property-${index}`] }, async () => {
    await new Promise((done) => setTimeout(done, index % 4));
    assert.equal(context.executionContext().correlationId, `request-${index}`);
    assert.deepEqual(context.executionContext().propertyIds, [`property-${index}`]);
  })));
  assert.equal(context.executionContext(), undefined);
});
test('nested execution scopes restore their parent after an exception', () => {
  context.withCorrelation('outer', () => {
    assert.throws(() => context.withCorrelation('inner', () => { throw new Error('fixture'); }));
    assert.equal(context.executionContext().correlationId, 'outer');
  });
  assert.equal(context.executionContext(), undefined);
});
test('durable job correlation is preserved on retries', () => {
  const data = context.withCorrelation('origin', () => context.tracedJob({ orderId: 'fixture' }));
  context.withJobContext({ id: 'job-1', data }, () => assert.equal(context.executionContext().correlationId, 'origin'));
  context.withJobContext({ id: 'job-1', data }, () => assert.equal(context.executionContext().correlationId, 'origin'));
});
test('outbound fetch adds only correlation while preserving explicit provider credentials', async () => {
  const original = globalThis.fetch;
  try {
    let received;
    globalThis.fetch = async (_url, init) => { received = new Headers(init.headers); return new Response('{}'); };
    await context.withCorrelation('provider-test', () => context.correlatedFetch('https://provider.invalid', { headers: { authorization: 'Bearer fixture-provider', 'x-correlation-id': 'stale' } }));
    assert.equal(received.get('x-correlation-id'), 'provider-test');
    assert.equal(received.get('authorization'), 'Bearer fixture-provider');
    assert.equal(received.get('cookie'), null);
  } finally { globalThis.fetch = original; }
});
test('logging serializers exclude authorization, bodies, cookies and provider error messages', () => {
  const serialized = JSON.stringify(logs.safeRequest({ id: 'safe', method: 'POST', url: '/payments?secret=do-not-log', headers: { authorization: 'do-not-log' }, body: { password: 'do-not-log' } }));
  assert.ok(!serialized.includes('do-not-log'));
  const error = JSON.stringify(logs.safeError({ name: 'ProviderError', code: 'E_PROVIDER', message: 'do-not-log', stack: 'do-not-log' }));
  assert.ok(!error.includes('do-not-log')); assert.ok(error.includes('E_PROVIDER'));
  assert.equal(logs.safeError({ code: 'secret access token' }).code, undefined);
});
test('worker log mixin uses the currently active correlation ID', () => {
  context.withCorrelation('worker-trace', () => assert.equal(logs.safePinoOptions.mixin().correlationId, 'worker-trace'));
});
test('direction derives from the base language, including region-tagged RTL locales', () => {
  for (const language of ['ar', 'ar-NG', 'fa-IR', 'he', 'ur-PK']) assert.equal(textDirection(language), 'rtl');
  for (const language of ['en', 'fr-FR', 'pcm', 'en-AR']) assert.equal(textDirection(language), 'ltr');
});
test('safe error serialization discards nested provider responses and credential material', () => {
  const result = logs.safeError({ name: 'Error', message: 'fixture-sensitive', response: { apiKey: 'fixture-sensitive' }, cause: { secret: 'fixture-sensitive' } });
  assert.deepEqual(result, { type: 'Error', code: undefined });
});
