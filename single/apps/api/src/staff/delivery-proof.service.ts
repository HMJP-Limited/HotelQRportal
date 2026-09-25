import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import {
  DeleteObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { CreateDeliveryProofUpload } from '@hotelqr/contracts';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import { RetentionPolicyService } from '../privacy/retention-policy.service.js';

export const DELIVERY_PROOF_STORE = Symbol('DELIVERY_PROOF_STORE');

export interface ProofObjectStore {
  createUploadUrl(key: string, contentType: string, sizeBytes: number): Promise<string>;
  head(key: string): Promise<{ contentType?: string; sizeBytes?: number }>;
  remove(key: string): Promise<void>;
}

export class S3ProofObjectStore implements ProofObjectStore {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly serverSideEncryption: 'AES256' | undefined;

  constructor(config: ConfigService) {
    this.bucket = config.get<string>('deliveryProof.bucket') ?? '';
    const configuredEncryption = config.get<string>('deliveryProof.serverSideEncryption') ?? '';
    if (configuredEncryption && configuredEncryption !== 'AES256') {
      throw new Error('DELIVERY_PROOF_S3_SSE must be blank or AES256');
    }
    this.serverSideEncryption = configuredEncryption === 'AES256' ? 'AES256' : undefined;
    const accessKeyId = config.get<string>('deliveryProof.accessKeyId') ?? '';
    const secretAccessKey = config.get<string>('deliveryProof.secretAccessKey') ?? '';
    this.client = new S3Client({
      region: config.get<string>('deliveryProof.region') ?? 'us-east-1',
      endpoint: config.get<string>('deliveryProof.endpoint') || undefined,
      forcePathStyle: config.get<boolean>('deliveryProof.forcePathStyle') ?? false,
      ...(accessKeyId && secretAccessKey ? { credentials: { accessKeyId, secretAccessKey } } : {}),
    });
  }

  private requireBucket() {
    if (!this.bucket) {
      throw new ConflictException({
        error: {
          code: 'DELIVERY_PROOF_UNAVAILABLE',
          message: 'Delivery proof storage is not configured',
        },
      });
    }
    return this.bucket;
  }

  createUploadUrl(key: string, contentType: string, sizeBytes: number) {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({
        Bucket: this.requireBucket(),
        Key: key,
        ContentType: contentType,
        ContentLength: sizeBytes,
        ServerSideEncryption: this.serverSideEncryption,
      }),
      { expiresIn: 10 * 60 },
    );
  }

  async head(key: string) {
    const object = await this.client.send(
      new HeadObjectCommand({ Bucket: this.requireBucket(), Key: key }),
    );
    return { contentType: object.ContentType, sizeBytes: object.ContentLength };
  }

  async remove(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.requireBucket(), Key: key }));
  }
}

@Injectable()
export class DeliveryProofService {
  private readonly prefix: string;
  private readonly retentionDays: number;
  private readonly serverSideEncryption: string;

  constructor(
    private readonly prisma: PrismaClient,
    config: ConfigService,
    private readonly audit: AuditService,
    @Optional()
    @Inject(DELIVERY_PROOF_STORE)
    private readonly store = new S3ProofObjectStore(config),
    @Optional() private readonly retentionPolicy?: RetentionPolicyService,
  ) {
    this.prefix = (config.get<string>('deliveryProof.prefix') ?? 'delivery-proofs').replace(
      /^\/+|\/+$/g,
      '',
    );
    this.retentionDays = config.get<number>('deliveryProof.retentionDays') ?? 30;
    this.serverSideEncryption = config.get<string>('deliveryProof.serverSideEncryption') ?? '';
    if (
      !Number.isInteger(this.retentionDays) ||
      this.retentionDays < 1 ||
      this.retentionDays > 365
    ) {
      throw new Error('DELIVERY_PROOF_RETENTION_DAYS must be an integer between 1 and 365');
    }
  }

  async createUpload(
    orderId: string,
    input: CreateDeliveryProofUpload,
    actorId: string,
    canOverrideClaim = false,
  ) {
    const order = await this.requireOrder(orderId, actorId, canOverrideClaim, [
      'ready',
      'partial_void',
      'out_for_delivery',
    ]);
    const existing = await this.prisma.deliveryProof.findUnique({ where: { orderId } });
    if (existing?.status === 'confirmed') {
      throw new ConflictException({
        error: { code: 'DELIVERY_PROOF_EXISTS', message: 'Delivery proof is already confirmed' },
      });
    }

    const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[
      input.contentType
    ];
    const objectKey = `${this.prefix}/${order.propertyId}/${order.id}/${randomUUID()}.${extension}`;
    const retentionDays = this.retentionPolicy
      ? (await this.retentionPolicy.get(order.propertyId)).deliveryProofDays
      : this.retentionDays;
    const expiresAt = new Date(Date.now() + retentionDays * 86_400_000);
    const uploadUrl = await this.store.createUploadUrl(
      objectKey,
      input.contentType,
      input.sizeBytes,
    );
    const proof = await this.prisma.deliveryProof.upsert({
      where: { orderId },
      update: {
        objectKey,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        status: 'pending',
        createdBy: actorId,
        confirmedAt: null,
        expiresAt,
      },
      create: {
        orderId,
        objectKey,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        createdBy: actorId,
        expiresAt,
      },
    });
    if (existing?.objectKey && existing.objectKey !== objectKey) {
      void this.store.remove(existing.objectKey).catch(() => undefined);
    }
    return {
      proofId: proof.id,
      uploadUrl,
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      requiredHeaders: {
        'content-type': input.contentType,
        ...(this.serverSideEncryption
          ? { 'x-amz-server-side-encryption': this.serverSideEncryption }
          : {}),
      },
    };
  }

  async confirm(orderId: string, proofId: string, actorId: string, canOverrideClaim = false) {
    const order = await this.requireOrder(orderId, actorId, canOverrideClaim, [
      'ready',
      'partial_void',
      'out_for_delivery',
      'delivered',
    ]);
    const proof = await this.prisma.deliveryProof.findFirst({ where: { id: proofId, orderId } });
    if (!proof) throw new BadRequestException('Delivery proof was not initialized for this order');
    if (proof.status === 'confirmed') return this.response(proof);

    let object: Awaited<ReturnType<ProofObjectStore['head']>>;
    try {
      object = await this.store.head(proof.objectKey);
    } catch {
      throw new ConflictException({
        error: {
          code: 'DELIVERY_PROOF_UPLOAD_MISSING',
          message: 'Photo upload is not available yet',
        },
      });
    }
    if (
      object.contentType !== proof.contentType ||
      object.sizeBytes !== proof.sizeBytes ||
      !object.sizeBytes ||
      object.sizeBytes > 5 * 1024 * 1024
    ) {
      throw new ConflictException({
        error: {
          code: 'DELIVERY_PROOF_MISMATCH',
          message: 'Uploaded photo metadata does not match the authorized upload',
        },
      });
    }
    const confirmed = await this.prisma.deliveryProof.update({
      where: { id: proof.id },
      data: { status: 'confirmed', confirmedAt: new Date() },
    });
    await this.audit.log({
      actorId,
      actorType: 'runner',
      propertyId: order.propertyId,
      action: 'delivery_proof.confirmed',
      targetType: 'order',
      targetId: orderId,
      after: { proofId: proof.id, contentType: proof.contentType, sizeBytes: proof.sizeBytes },
    });
    return this.response(confirmed);
  }

  async purgeExpired(limit = 100) {
    const expired = await this.prisma.deliveryProof.findMany({
      where: { expiresAt: { lte: new Date() } },
      orderBy: { expiresAt: 'asc' },
      take: limit,
    });
    let purged = 0;
    for (const proof of expired) {
      try {
        await this.store.remove(proof.objectKey);
        await this.prisma.deliveryProof.deleteMany({ where: { id: proof.id } });
        purged += 1;
      } catch {
        // Retain the database pointer so a later worker pass can retry object deletion.
      }
    }
    return purged;
  }

  private async requireOrder(
    orderId: string,
    actorId: string,
    canOverrideClaim: boolean,
    statuses: string[],
  ) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order || !statuses.includes(order.status)) {
      throw new BadRequestException('Delivery proof is unavailable in the current order state');
    }
    if (!canOverrideClaim && order.claimedByStaff !== actorId) {
      throw new BadRequestException('Only the runner who claimed this ticket may add proof');
    }
    return order;
  }

  private response(proof: {
    id: string;
    orderId: string;
    contentType: string;
    sizeBytes: number;
    status: string;
    confirmedAt: Date | null;
    expiresAt: Date;
  }) {
    return {
      id: proof.id,
      orderId: proof.orderId,
      contentType: proof.contentType,
      sizeBytes: proof.sizeBytes,
      status: proof.status,
      confirmedAt: proof.confirmedAt?.toISOString() ?? null,
      expiresAt: proof.expiresAt.toISOString(),
    };
  }
}
