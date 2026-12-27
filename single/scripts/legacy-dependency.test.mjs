import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

test('Legacy Windows stages a complete fetch implementation with cloneable request bodies', async () => {
  const legacy = createRequire(new URL('../apps/desktop/legacy/package.json', import.meta.url));
  const { Request, Response } = legacy('node-fetch');
  const request = new Request('https://localhost/probe', { method: 'POST', body: '{"id":42}' });
  assert.deepEqual(await request.clone().json(), { id: 42 });
  const response = new Response(await request.buffer(), { status: 201 });
  assert.deepEqual(await response.clone().json(), { id: 42 });
  assert.equal(response.status, 201);
});
