import { Injectable, Optional, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
export const REPORT_OBJECT_STORE = Symbol('REPORT_OBJECT_STORE');
export interface ReportObjectStore {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
  configured(): boolean;
}
@Injectable()
export class ReportCrypto {
  private readonly key: Buffer;
  constructor(config: ConfigService) {
    const value = config.get<string>('privacy.encryptionKey');
    if (!value && config.get('nodeEnv') === 'production')
      throw Error('Reporting requires PII_ENCRYPTION_KEY');
    const base = value
      ? Buffer.from(value, 'base64')
      : createHash('sha256').update('report-development-key-only').digest();
    if (base.length !== 32) throw Error('Reporting encryption key must contain 32 bytes');
    this.key = createHash('sha256').update(base).update('\0report-v1').digest();
  }
  seal(value: Buffer, aad: string) {
    const iv = randomBytes(12),
      cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(aad));
    const bytes = Buffer.concat([cipher.update(value), cipher.final()]);
    return Buffer.concat([Buffer.from('HQR1'), iv, cipher.getAuthTag(), bytes]);
  }
  open(value: Buffer, aad: string) {
    if (value.length < 32 || value.subarray(0, 4).toString() !== 'HQR1')
      throw Error('Invalid encrypted report object');
    const cipher = createDecipheriv('aes-256-gcm', this.key, value.subarray(4, 16));
    cipher.setAAD(Buffer.from(aad));
    cipher.setAuthTag(value.subarray(16, 32));
    return Buffer.concat([cipher.update(value.subarray(32)), cipher.final()]);
  }
  encrypt(value: string, aad: string) {
    return this.seal(Buffer.from(value), aad).toString('base64');
  }
  decrypt(value: string, aad: string) {
    return this.open(Buffer.from(value, 'base64'), aad).toString();
  }
}
export class S3ReportStore implements ReportObjectStore {
  private readonly client: S3Client;
  private readonly bucket: string;
  constructor(config: ConfigService) {
    this.bucket = config.get<string>('reports.bucket') ?? '';
    this.client = new S3Client({
      region: config.get<string>('reports.region') ?? 'us-east-1',
      endpoint: config.get<string>('reports.endpoint') || undefined,
      forcePathStyle: config.get<boolean>('reports.forcePathStyle') ?? false,
      ...(config.get<string>('reports.accessKeyId')
        ? {
            credentials: {
              accessKeyId: config.get<string>('reports.accessKeyId')!,
              secretAccessKey: config.get<string>('reports.secretAccessKey')!,
            },
          }
        : {}),
    });
  }
  configured() {
    return Boolean(this.bucket);
  }
  async put(key: string, data: Buffer) {
    if (!this.bucket) throw Error('Private report storage is not configured');
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: data,
        ContentType: 'application/octet-stream',
      }),
      { abortSignal: AbortSignal.timeout(30_000) },
    );
  }
  async get(key: string) {
    if (!this.bucket) throw Error('Private report storage is not configured');
    const response = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      { abortSignal: AbortSignal.timeout(30_000) },
    );
    if (!response.Body || (response.ContentLength ?? 0) > 40_000_000)
      throw Error('Invalid report object size');
    return Buffer.from(await response.Body.transformToByteArray());
  }
  async remove(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }), {
      abortSignal: AbortSignal.timeout(20_000),
    });
  }
}
@Injectable()
export class ReportStorage {
  constructor(
    config: ConfigService,
    private readonly crypto: ReportCrypto,
    @Optional()
    @Inject(REPORT_OBJECT_STORE)
    private readonly store: ReportObjectStore = new S3ReportStore(config),
  ) {}
  configured() {
    return this.store.configured();
  }
  async put(key: string, data: Buffer) {
    if (data.byteLength > 30_000_000) throw Error('Report file exceeds the 30 MB export limit');
    await this.store.put(key, this.crypto.seal(data, key));
  }
  async get(key: string) {
    return this.crypto.open(await this.store.get(key), key);
  }
  remove(key: string) {
    return this.store.remove(key);
  }
  async probe() {
    const key = `reports/probe/${randomUUID()}.enc`,
      body = randomBytes(64);
    try {
      await this.put(key, body);
      if (!(await this.get(key)).equals(body)) throw Error('Storage integrity check failed');
    } finally {
      await this.remove(key).catch(() => undefined);
    }
    return { ready: true };
  }
}
