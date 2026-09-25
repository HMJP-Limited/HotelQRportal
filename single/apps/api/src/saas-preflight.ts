import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  if (process.env.DEPLOYMENT_MODE !== 'saas') throw new Error('DEPLOYMENT_MODE must be saas');
  const groupId = requiredUuid('SAAS_GROUP_ID');
  requireRemoteUrl('DATABASE_URL', ['postgresql:']);
  requireRemoteUrl('VALKEY_URL', ['rediss:']);
  requireRemoteUrl('GUEST_ORIGIN', ['https:']);
  requireRemoteUrl('S3_ENDPOINT', ['https:']);
  requireRemoteUrl('OTEL_EXPORTER_OTLP_ENDPOINT', ['https:']);
  for (const name of ['JWT_SECRET', 'QR_SIGNING_SECRET', 'SESSION_SIGNING_SECRET']) {
    if (requiredSecret(name).length < 32)
      throw new Error(`${name} must contain at least 32 characters`);
  }
  validatePiiKey();
  validateEncryptionKey('MFA_ENCRYPTION_KEY');
  for (const name of ['PSP_SECRET_KEY', 'S3_ACCESS_KEY', 'S3_SECRET_KEY', 'S3_BUCKET'])
    requiredSecret(name);
  validateProviders();

  await prisma.$connect();
  const [foreignProperties, ungroupedProperties] = await Promise.all([
    prisma.property.count({ where: { groupId: { not: groupId } } }),
    prisma.property.count({ where: { groupId: null } }),
  ]);
  if (foreignProperties || ungroupedProperties) {
    throw new Error(
      `SaaS database contains ${foreignProperties} foreign-group and ${ungroupedProperties} ungrouped properties`,
    );
  }
  process.stdout.write(`${JSON.stringify({ ok: true, groupId })}\n`);
}

function validatePiiKey() {
  validateEncryptionKey('PII_ENCRYPTION_KEY');
  const keyId = requiredSecret('PII_ENCRYPTION_KEY_ID');
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(keyId)) throw new Error('PII_ENCRYPTION_KEY_ID is invalid');
}

function validateEncryptionKey(name: string) {
  const value = requiredSecret(name);
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32 || key.toString('base64').replace(/=+$/, '') !== value.replace(/=+$/, ''))
    throw new Error(`${name} must be a base64-encoded 32-byte key`);
}

function requiredUuid(name: string) {
  const value = requiredSecret(name);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))
    throw new Error(`${name} must be a UUID`);
  return value;
}

function requiredSecret(name: string) {
  const value = process.env[name]?.trim();
  if (!value || /replace|example|change-me/i.test(value)) throw new Error(`${name} is required`);
  return value;
}

function requireRemoteUrl(name: string, protocols: string[]) {
  const value = requiredSecret(name);
  const parsed = new URL(value);
  if (!protocols.includes(parsed.protocol))
    throw new Error(`${name} must use ${protocols.join(' or ')}`);
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    ['localhost', '0.0.0.0', '::', '::1', 'postgres', 'valkey', 'minio'].includes(hostname) ||
    /^127\./.test(hostname)
  )
    throw new Error(`${name} must point to a managed or dedicated remote service`);
  return parsed;
}

function validateProviders() {
  const psp = process.env.PSP_PROVIDER ?? 'paystack';
  if (!['paystack', 'flutterwave', 'stripe'].includes(psp)) {
    throw new Error('PSP_PROVIDER is invalid');
  }
  if (psp === 'flutterwave') {
    requiredSecret(
      process.env.FLUTTERWAVE_WEBHOOK_SECRET?.trim()
        ? 'FLUTTERWAVE_WEBHOOK_SECRET'
        : 'PSP_WEBHOOK_SECRET',
    );
  }
  if (psp === 'stripe') {
    requiredSecret(
      process.env.STRIPE_WEBHOOK_SECRET?.trim() ? 'STRIPE_WEBHOOK_SECRET' : 'PSP_WEBHOOK_SECRET',
    );
  }

  const pms = process.env.PMS_ADAPTER ?? 'local_ledger';
  if (!['local_ledger', 'none'].includes(pms)) throw new Error('PMS_ADAPTER is invalid');

  const firsMode = process.env.FIRS_MODE ?? 'disabled';
  if (!['disabled', 'sandbox', 'live'].includes(firsMode)) throw new Error('FIRS_MODE is invalid');
  if (firsMode !== 'disabled') {
    if (process.env.FIRS_PROVIDER !== 'nibss_ninvoicex')
      throw new Error('SaaS FIRS_PROVIDER must be nibss_ninvoicex when enabled');
    for (const name of [
      'FIRS_MERCHANT_TIN',
      'FIRS_CLIENT_ID',
      'FIRS_CLIENT_SECRET',
      'FIRS_BUSINESS_ID',
    ])
      requiredSecret(name);
    requireRemoteUrl('FIRS_BASE_URL', ['https:']);
    requireRemoteUrl('FIRS_TOKEN_URL', ['https:']);
  }

  const sms = process.env.SMS_PROVIDER ?? 'termii';
  if (!['termii', 'none'].includes(sms)) throw new Error('SMS_PROVIDER is invalid');
  if (sms === 'termii') {
    requiredSecret('SMS_API_KEY');
    requiredSecret('SMS_SENDER_ID');
    requireRemoteUrl('SMS_BASE_URL', ['https:']);
  }
}

main()
  .catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
