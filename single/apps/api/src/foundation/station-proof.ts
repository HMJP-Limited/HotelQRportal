import { createPublicKey, verify } from 'node:crypto';
import { requireThat, type Data } from './model.js';
export function stationKey(v: Data) {
  requireThat(
    /^MFkw[A-Za-z0-9+/=]{120}$/.test(v.stationKey) &&
      Number.isFinite(+v.latitude) &&
      Math.abs(+v.latitude) <= 90 &&
      Math.abs(+v.longitude) <= 180 &&
      +v.radius >= 10 &&
      +v.radius <= 5000,
    'Check public key, latitude, longitude and radius',
  );
  const key = createPublicKey({
    key: Buffer.from(v.stationKey, 'base64'),
    format: 'der',
    type: 'spki',
  });
  requireThat(key.asymmetricKeyDetails?.namedCurve === 'prime256v1', 'Use the kiosk public key');
  return key;
}
export function checkProof(station: Data, v: Data, employee: string) {
  const key = stationKey(station);
  const data = [
    employee,
    v.captured,
    v.direction,
    v.latitude,
    v.longitude,
    v.accuracy,
    v.reference,
  ];
  requireThat(
    station.activation === 'Live' &&
      ['IN', 'OUT'].includes(v.direction) &&
      Math.abs(+v.latitude) <= 90 &&
      Math.abs(+v.longitude) <= 180 &&
      +v.accuracy >= 0 &&
      +v.captured <= Date.now() + 60000 &&
      +v.captured >= Date.now() - 7 * 86400000 &&
      verify(
        'sha256',
        Buffer.from(JSON.stringify(data)),
        { key, dsaEncoding: 'ieee-p1363' },
        Buffer.from(v.proof, 'base64'),
      ),
    'Check device, signature and capture time',
  );
  const rad = Math.PI / 180;
  const h =
    Math.sin(((+v.latitude - +station.latitude) * rad) / 2) ** 2 +
    Math.cos(+v.latitude * rad) *
      Math.cos(+station.latitude * rad) *
      Math.sin(((+v.longitude - +station.longitude) * rad) / 2) ** 2;
  requireThat(
    12742000 * Math.asin(Math.sqrt(h)) + +v.accuracy <= +station.radius,
    'Position or accuracy outside approved radius',
  );
}
