const baseUrl = requiredUrl('SYNTHETIC_BASE_URL');
const qrToken = required('SYNTHETIC_QR_TOKEN');
const hotelId = required('HOTEL_ID');
const intervalMs = positiveNumber('SYNTHETIC_INTERVAL_SECONDS', 300) * 1000;
const timeoutMs = positiveNumber('SYNTHETIC_TIMEOUT_SECONDS', 15) * 1000;
const runOnce = process.env.SYNTHETIC_RUN_ONCE === 'true';

function required(name) {
  const value = process.env[name]?.trim();
  if (!value || value.startsWith('replace-')) {
    throw new Error(`${name} is required`);
  }
  return value;
}

function requiredUrl(name) {
  const value = required(name);
  const parsed = new URL(value);
  if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost') {
    throw new Error(`${name} must use HTTPS outside localhost`);
  }
  return parsed.toString().replace(/\/$/, '');
}

function positiveNumber(name, fallback) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be a positive number`);
  }
  return value;
}

async function request(path, init) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'user-agent': 'HotelQR-Synthetic/1.0',
      ...init?.headers,
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`${init?.method ?? 'GET'} ${path} returned ${response.status}`);
  }
  return response.json();
}

async function probe() {
  const started = performance.now();
  const health = await request('/health/ready');
  if (health.status !== 'ready') throw new Error('readiness response was not ready');

  const session = await request('/api/v1/session', {
    method: 'POST',
    body: JSON.stringify({ qrToken }),
  });
  if (!session.outletId) throw new Error('QR exchange returned no outletId');

  const menu = await request(
    `/api/v1/menu?outletId=${encodeURIComponent(session.outletId)}&lang=en`,
  );
  if (!menu || typeof menu !== 'object') throw new Error('menu response was not an object');

  const durationMs = Math.round(performance.now() - started);
  process.stdout.write(
    `${JSON.stringify({
      event: 'synthetic_read_only_ok',
      hotel_id: hotelId,
      duration_ms: durationMs,
      at: new Date().toISOString(),
    })}\n`,
  );
}

async function main() {
  while (true) {
    try {
      await probe();
      if (runOnce) return;
    } catch (error) {
      process.stderr.write(
        `${JSON.stringify({
          event: 'synthetic_read_only_failed',
          hotel_id: hotelId,
          message: error instanceof Error ? error.message : 'unknown failure',
          at: new Date().toISOString(),
        })}\n`,
      );
      process.exit(1);
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

await main();
