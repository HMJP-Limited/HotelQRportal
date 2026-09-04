import test from 'node:test';
import assert from 'node:assert/strict';
import {
  healthCheck,
  selectStage,
  triggerDeployment,
  validateInventory,
  validateVersion,
  waitForVersion,
} from './rollout-lib.mjs';

const hotel = (id, track = 'stable-1') => ({
  id,
  track,
  healthUrl: `https://${id}.example.test/health`,
  controlUrl: `https://fleet.example.test/${id}`,
  tokenEnv: `TOKEN_${id.toUpperCase().replaceAll('-', '_')}`,
});

test('selects deterministic cumulative cohorts and excludes pinned hotels', () => {
  const hotels = [
    ...Array.from({ length: 20 }, (_, index) => hotel(`hotel-${index + 1}`)),
    hotel('canary-one', 'canary'),
    hotel('do-not-touch', 'pinned'),
  ];
  const first = selectStage(hotels, '5');
  const quarter = selectStage(hotels, '25');
  assert.equal(first.length, 5);
  assert.equal(quarter.length, 5);
  assert.deepEqual(
    selectStage(hotels, 'canary').map(({ id }) => id),
    ['canary-one'],
  );
  assert.ok(first.every(({ id }) => selectStage(hotels, '100').some((row) => row.id === id)));
  assert.ok(selectStage(hotels, '100').every(({ id }) => id !== 'do-not-touch'));
});

test('rejects mutable versions, embedded secrets, and insecure endpoints', () => {
  assert.throws(() => validateVersion('latest'));
  assert.throws(() => validateInventory({ hotels: [{ ...hotel('unsafe'), token: 'secret' }] }));
  assert.throws(() =>
    validateInventory({
      hotels: [{ ...hotel('unsafe'), healthUrl: 'http://unsafe.example.test/health' }],
    }),
  );
});

test('checks health before sending an authenticated target-version request', async () => {
  const calls = [];
  const fakeFetch = async (url, init = {}) => {
    calls.push({ url, init });
    return {
      ok: true,
      status: 200,
      json: async () => ({ status: 'ok', version: 'v1.2.2' }),
    };
  };
  await assert.doesNotReject(() => healthCheck(hotel('lagos-one'), fakeFetch));
  await triggerDeployment(
    hotel('lagos-one'),
    'v1.2.3',
    'execute',
    'a-secure-test-token-value',
    fakeFetch,
  );
  assert.equal(calls.length, 2);
  assert.equal(calls[1].init.headers.authorization, 'Bearer a-secure-test-token-value');
  assert.deepEqual(JSON.parse(calls[1].init.body), {
    hotelId: 'lagos-one',
    targetVersion: 'v1.2.3',
    operation: 'execute',
  });
});

test('waits for the migration-gated health endpoint to report the target image', async () => {
  let attempts = 0;
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      status: 'ok',
      version: ++attempts === 1 ? 'v1.2.2' : 'v1.2.3',
    }),
  });
  const result = await waitForVersion(hotel('lagos-two'), 'v1.2.3', 1_000, {
    fetchImpl,
    delay: async () => undefined,
  });
  assert.equal(result.version, 'v1.2.3');
  assert.equal(attempts, 2);
});
