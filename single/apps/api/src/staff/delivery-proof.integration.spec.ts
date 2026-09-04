import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../audit/audit.service.js';
import { DeliveryProofService, type ProofObjectStore } from './delivery-proof.service.js';

const prisma = new PrismaClient();
const marker = randomUUID().slice(0, 8);
const runnerId = randomUUID();
let propertyId = '';
let outletId = '';
let orderId = '';
let authorized: { key: string; contentType: string; sizeBytes: number } | null = null;
const removed: string[] = [];
const store: ProofObjectStore = {
  async createUploadUrl(key, contentType, sizeBytes) {
    authorized = { key, contentType, sizeBytes };
    return `https://objects.example.invalid/${encodeURIComponent(key)}?signed=1`;
  },
  async head(key) {
    if (!authorized || authorized.key !== key) throw new Error('missing');
    return { contentType: authorized.contentType, sizeBytes: authorized.sizeBytes };
  },
  async remove(key) {
    removed.push(key);
  },
};
const proofService = new DeliveryProofService(
  prisma,
  new ConfigService({
    deliveryProof: { prefix: 'proof-test', retentionDays: 30, serverSideEncryption: 'AES256' },
  }),
  new AuditService(prisma),
  store,
);

describe('v2 delivery proof object lifecycle', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const property = await prisma.property.create({ data: { name: `Proof Hotel ${marker}` } });
    propertyId = property.id;
    const outlet = await prisma.outlet.create({
      data: { propertyId, nameI18n: { en: 'Proof outlet' }, type: 'room_service' },
    });
    outletId = outlet.id;
    const order = await prisma.order.create({
      data: {
        propertyId,
        outletId,
        number: `POD-${marker}`,
        status: 'out_for_delivery',
        subtotalMinor: 10_000,
        taxMinor: 0,
        serviceChargeMinor: 0,
        totalMinor: 10_000,
        currency: 'NGN',
        paymentMethod: 'cash_on_delivery',
        claimedByStaff: runnerId,
      },
    });
    orderId = order.id;
  });

  it('authorizes the claimed runner, verifies object metadata, and confirms once', async () => {
    await expect(
      proofService.createUpload(
        orderId,
        { contentType: 'image/jpeg', sizeBytes: 1_024 },
        randomUUID(),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    const upload = await proofService.createUpload(
      orderId,
      { contentType: 'image/jpeg', sizeBytes: 1_024 },
      runnerId,
    );
    expect(upload).toMatchObject({
      proofId: expect.any(String),
      uploadUrl: expect.stringContaining('signed=1'),
      requiredHeaders: {
        'content-type': 'image/jpeg',
        'x-amz-server-side-encryption': 'AES256',
      },
    });
    const confirmed = await proofService.confirm(orderId, upload.proofId, runnerId);
    expect(confirmed).toMatchObject({ status: 'confirmed', sizeBytes: 1_024 });
    await expect(proofService.confirm(orderId, upload.proofId, runnerId)).resolves.toEqual(
      confirmed,
    );
  });

  it('deletes expired objects before removing their database pointer', async () => {
    await prisma.deliveryProof.update({
      where: { orderId },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    await expect(proofService.purgeExpired()).resolves.toBe(1);
    expect(removed).toHaveLength(1);
    await expect(prisma.deliveryProof.findUnique({ where: { orderId } })).resolves.toBeNull();
  });

  afterAll(async () => {
    if (orderId) await prisma.order.deleteMany({ where: { id: orderId } });
    if (propertyId) {
      await prisma.auditLog.deleteMany({ where: { propertyId } });
      await prisma.outlet.deleteMany({ where: { propertyId } });
      await prisma.property.deleteMany({ where: { id: propertyId } });
    }
    await prisma.$disconnect();
  });
});
