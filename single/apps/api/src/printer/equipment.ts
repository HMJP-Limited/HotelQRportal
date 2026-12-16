import { gatewayAuth } from './gateway-auth.js';
import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { z } from 'zod';
import type { IntegrationConfigService } from '../integrations/integration-config.service.js';
export async function sendEquipment(
  configService: IntegrationConfigService,
  propertyId: string,
  target: string,
  kind: string,
  key: string,
  body: Uint8Array,
) {
  const config = await configService.get(propertyId);
  if (!config.printerEndpoint?.startsWith('https://') || config.printerProvider === 'none')
    throw new ConflictException('Configure the hotel gateway first.');
  if (
    config.printerEndpoint !== process.env.HOTELQR_GATEWAY_URL ||
    propertyId !== process.env.HOTELQR_GATEWAY_PROPERTY_ID
  )
    throw new ConflictException('Connect the approved hotel equipment gateway first.');
  try {
    const res = await fetch(config.printerEndpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: {
        ...gatewayAuth(propertyId, config.printerEndpoint, kind, target, key, body),
        'content-type':
          kind === 'receipt'
            ? 'application/pdf'
            : kind === 'test'
              ? 'application/vnd.escpos'
              : 'application/json',
        'x-hotelqr-printer': target,
        'x-hotelqr-printer-provider': config.printerProvider,
        'x-hotelqr-action': kind,
        'x-idempotency-key': key,
        ...(config.printerCredentialsRef
          ? { 'x-hotelqr-credential-reference': config.printerCredentialsRef }
          : {}),
      },
      body: new Uint8Array(body),
    });
    if (!res.ok) throw new Error();
    if (kind === 'status')
      return z
        .object({ status: z.enum(['ready', 'offline', 'paper-out', 'cover-open', 'unknown']) })
        .parse(await res.json());
    return z.object({ status: z.literal('accepted') }).parse(await res.json());
  } catch {
    throw new ServiceUnavailableException(
      'No confirmed gateway response. Check the device before retrying.',
    );
  }
}
