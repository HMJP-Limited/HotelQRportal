import { createHash } from 'node:crypto';

export const stages = ['canary', '5', '25', '100'];

export function validateInventory(value, { allowHttpLocal = false } = {}) {
  if (!value || !Array.isArray(value.hotels) || value.hotels.length === 0)
    throw new Error('Inventory must contain at least one hotel');
  const ids = new Set();
  for (const hotel of value.hotels) {
    if (!hotel || !/^[a-z0-9][a-z0-9-]{1,62}$/.test(hotel.id ?? ''))
      throw new Error('Every hotel needs a DNS-safe id');
    if (ids.has(hotel.id)) throw new Error(`Duplicate hotel id: ${hotel.id}`);
    ids.add(hotel.id);
    if (!['canary', 'stable-1', 'pinned'].includes(hotel.track))
      throw new Error(`Invalid track for ${hotel.id}`);
    for (const field of ['healthUrl', 'controlUrl']) {
      const url = new URL(hotel[field]);
      const local = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
      if (url.protocol !== 'https:' && !(allowHttpLocal && local))
        throw new Error(`${hotel.id}.${field} must use HTTPS`);
      if (url.username || url.password)
        throw new Error(`${hotel.id}.${field} cannot contain credentials`);
    }
    if (!/^[A-Z][A-Z0-9_]{2,100}$/.test(hotel.tokenEnv ?? ''))
      throw new Error(`${hotel.id}.tokenEnv must name an environment variable`);
    if ('token' in hotel) throw new Error(`${hotel.id} embeds a token; use tokenEnv instead`);
  }
  return value;
}

export function selectStage(hotels, stage) {
  if (!stages.includes(stage)) throw new Error(`Stage must be one of ${stages.join(', ')}`);
  const track = stage === 'canary' ? 'canary' : 'stable-1';
  const eligible = hotels
    .filter((hotel) => hotel.track === track)
    .sort((a, b) => stableRank(a.id).localeCompare(stableRank(b.id)));
  if (stage === 'canary' || stage === '100') return eligible;
  const count = stage === '5' ? Math.min(5, eligible.length) : Math.ceil(eligible.length * 0.25);
  return eligible.slice(0, Math.max(count, Math.min(eligible.length, 5)));
}

export function stableRank(id) {
  return createHash('sha256').update(`hotelqr-rollout-v1\0${id}`).digest('hex');
}

export function validateVersion(version) {
  if (!/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version ?? ''))
    throw new Error('Version must be an immutable vMAJOR.MINOR.PATCH tag');
  return version;
}

export async function healthCheck(hotel, fetchImpl = fetch) {
  const response = await fetchImpl(hotel.healthUrl, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`${hotel.id} health returned HTTP ${response.status}`);
  const body = await response.json();
  if (!['ok', 'ready'].includes(body.status)) throw new Error(`${hotel.id} is not healthy`);
  return body;
}

export async function triggerDeployment(hotel, targetVersion, operation, token, fetchImpl = fetch) {
  const response = await fetchImpl(hotel.controlUrl, {
    method: 'POST',
    signal: AbortSignal.timeout(15_000),
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ hotelId: hotel.id, targetVersion, operation }),
  });
  if (!response.ok) throw new Error(`${hotel.id} control plane returned HTTP ${response.status}`);
}

export async function waitForVersion(
  hotel,
  targetVersion,
  timeoutMs,
  {
    fetchImpl = fetch,
    delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  } = {},
) {
  const deadline = Date.now() + timeoutMs;
  let lastError = 'health endpoint did not respond';
  while (Date.now() <= deadline) {
    try {
      const health = await healthCheck(hotel, fetchImpl);
      if (health.version === targetVersion) return health;
      lastError = `reported ${health.version ?? 'no version'}`;
    } catch (error) {
      lastError = String(error?.message ?? error);
    }
    if (Date.now() >= deadline) break;
    await delay(Math.min(10_000, Math.max(1, deadline - Date.now())));
  }
  throw new Error(`${hotel.id} did not reach ${targetVersion}: ${lastError}`);
}
