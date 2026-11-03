import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const appRequire = createRequire(new URL('../apps/mobile/package.json', import.meta.url));
const expoRequire = createRequire(appRequire.resolve('expo/package.json'));
const configRequire = createRequire(expoRequire.resolve('@expo/config/package.json'));

test('Expo config merges use the maintained implementation and reject prototype keys', () => {
  const factory = configRequire('deepmerge');
  assert.equal(configRequire('deepmerge/package.json').name, '@fastify/deepmerge');
  const merge = factory();
  const source = JSON.parse(
    '{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"nested":{"__proto__":{"polluted":true},"allowed":1}}',
  );
  const result = merge({}, source);
  assert.equal(Object.getPrototypeOf(result), Object.prototype);
  assert.equal(result.polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal(result.nested.polluted, undefined);
  assert.equal(result.nested.allowed, 1);
  assert.equal(Object.hasOwn(result, 'constructor'), false);
});

test('Expo merge compatibility retains nested values and concatenates arrays without mutation', () => {
  const merge = configRequire('deepmerge')();
  const before = { nested: { a: 1 }, plugins: ['existing'] };
  const after = merge(before, { nested: { b: 2 }, plugins: ['new'] });
  assert.deepEqual(after, { nested: { a: 1, b: 2 }, plugins: ['existing', 'new'] });
  assert.deepEqual(before, { nested: { a: 1 }, plugins: ['existing'] });
});

test('Lighthouse can load the maintained Chrome launcher API on the committed Node version', () => {
  const rootRequire = createRequire(new URL('../package.json', import.meta.url));
  const lighthouseRequire = createRequire(rootRequire.resolve('@lhci/cli/package.json'));
  const launcher = lighthouseRequire('chrome-launcher');
  assert.equal(typeof launcher.launch, 'function');
  assert.equal(typeof launcher.Launcher.getInstallations, 'function');
});
