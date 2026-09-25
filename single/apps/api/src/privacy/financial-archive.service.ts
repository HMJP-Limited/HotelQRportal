import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { PrismaClient } from '@prisma/client';
import { AuditService } from '../audit/audit.service.js';
import { RetentionPolicyService } from './retention-policy.service.js';

export const FINANCIAL_ARCHIVE_STORE = Symbol('FINANCIAL_ARCHIVE_STORE');

export interface FinancialArchiveStore {
  put(key: string, body: Buffer, retainedUntil: Date): Promise<void>;
}

export class S3FinancialArchiveStore implements FinancialArchiveStore {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly serverSideEncryption: string;

  constructor(config: ConfigService) {
    this.bucket = config.get<string>('financialArchive.bucket') ?? '';
    this.serverSideEncryption =
      config.get<string>('financialArchive.serverSideEncryption') ?? 'AES256';
    const accessKeyId = config.get<string>('financialArchive.accessKeyId') ?? '';
    const secretAccessKey = config.get<string>('financialArchive.secretAccessKey') ?? '';
    this.client = new S3Client({
      region: config.get<string>('financialArchive.region') ?? 'us-east-1',
      endpoint: config.get<string>('financialArchive.endpoint') || undefined,
      forcePathStyle: config.get<boolean>('financialArchive.forcePathStyle') ?? false,
      credentials: accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : undefined,
    });
  }

  async put(key: string, body: Buffer, retainedUntil: Date) {
    if (!this.bucket) throw new Error('FINANCIAL_ARCHIVE_S3_BUCKET is required');
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: 'application/json',
        ContentEncoding: 'gzip',
        ServerSideEncryption: this.serverSideEncryption as 'AES256' | 'aws:kms',
        ObjectLockMode: 'GOVERNANCE',
        ObjectLockRetainUntilDate: retainedUntil,
      }),
    );
  }
}

@Injectable()
export class FinancialArchiveService {
  private readonly prefix: string;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
    private readonly retention: RetentionPolicyService,
    private readonly audit: AuditService,
    @Optional()
    @Inject(FINANCIAL_ARCHIVE_STORE)
    private readonly store = new S3FinancialArchiveStore(config),
  ) {
    this.prefix = (config.get<string>('financialArchive.prefix') ?? 'financial-archives').replace(
      /^\/+|\/+$/g,
      '',
    );
  }

  async archiveYear(propertyId: string, calendarYear: number, actorId = 'system') {
    const currentYear = new Date().getUTCFullYear();
    if (!Number.isInteger(calendarYear) || calendarYear < 2000 || calendarYear >= currentYear) {
      throw new BadRequestException('Only completed calendar years can be archived');
    }
    const existing = await this.prisma.financialArchive.findUnique({
      where: { propertyId_calendarYear: { propertyId, calendarYear } },
    });
    if (existing) return existing;

    const [property, policy] = await Promise.all([
      this.prisma.property.findUniqueOrThrow({
        where: { id: propertyId },
        select: { id: true, name: true, baseCurrency: true, timeZone: true },
      }),
      this.retention.get(propertyId),
    ]);
    const from = new Date(Date.UTC(calendarYear, 0, 1));
    const to = new Date(Date.UTC(calendarYear + 1, 0, 1));
    const orders = await this.prisma.order.findMany({
      where: { propertyId, placedAt: { gte: from, lt: to }, isSynthetic: false },
      include: {
        items: true,
        events: true,
        payments: true,
        pmsPostings: true,
        firsRecords: true,
        managerActions: true,
        deliveryExceptions: true,
      },
      orderBy: [{ placedAt: 'asc' }, { id: 'asc' }],
    });
    const generatedAt = new Date();
    const retainedUntil = new Date(to.getTime() + policy.financialRecordDays * 86_400_000);
    const document = {
      schemaVersion: 'financial-archive-v1',
      property,
      calendarYear,
      period: { from: from.toISOString(), toExclusive: to.toISOString() },
      generatedAt: generatedAt.toISOString(),
      retainedUntil: retainedUntil.toISOString(),
      orders,
    };
    const body = gzipSync(Buffer.from(JSON.stringify(document), 'utf8'), { level: 9 });
    const sha256 = createHash('sha256').update(body).digest('hex');
    const objectKey = `${this.prefix}/${propertyId}/${calendarYear}/financial-records-v1.json.gz`;
    await this.store.put(objectKey, body, retainedUntil);
    const archive = await this.prisma.financialArchive.create({
      data: {
        propertyId,
        calendarYear,
        objectKey,
        sha256,
        sizeBytes: body.byteLength,
        recordCount: orders.length,
        retainedUntil,
      },
    });
    await this.audit.log({
      actorId,
      actorType: actorId === 'system' ? 'system' : 'staff',
      propertyId,
      action: 'financial_archive.created',
      targetType: 'financial_archive',
      targetId: archive.id,
      after: { calendarYear, sha256, sizeBytes: body.byteLength, retainedUntil },
    });
    return archive;
  }

  list(propertyId: string) {
    return this.prisma.financialArchive.findMany({
      where: { propertyId },
      orderBy: { calendarYear: 'desc' },
    });
  }

  async archivePreviousYear(at = new Date()) {
    const calendarYear = at.getUTCFullYear() - 1;
    const properties = await this.prisma.property.findMany({
      where: { status: 'active' },
      select: { id: true },
    });
    const archived = [];
    for (const property of properties) {
      archived.push(await this.archiveYear(property.id, calendarYear));
    }
    return archived;
  }
}
