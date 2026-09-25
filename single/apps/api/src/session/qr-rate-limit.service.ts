import { createHash } from 'node:crypto';
import { HttpException, HttpStatus, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';

@Injectable()
export class QrRateLimitService implements OnModuleDestroy {
  private readonly logger = new Logger(QrRateLimitService.name);
  private readonly redis: Redis;
  private readonly fallback = new Map<string, { count: number; resetAt: number }>();
  private readonly perTokenLimit: number;
  private readonly perNetworkLimit: number;
  private warned = false;

  constructor(config: ConfigService) {
    this.perTokenLimit = config.get<number>('qrRateLimit.perToken') ?? 300;
    this.perNetworkLimit = config.get<number>('qrRateLimit.perNetwork') ?? 300;
    this.redis = new Redis(
      config.get<string>('valkey.url') ?? 'redis://hotelqrportal-valkey:6379',
      {
        connectTimeout: 750,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        lazyConnect: false,
      },
    );
    this.redis.on('error', () => {
      if (!this.warned) {
        this.warned = true;
        this.logger.warn('Valkey unavailable for QR throttling; using process-local fallback');
      }
    });
  }

  async consume(publicRef: string, sourceIp: string) {
    const tokenKey = `rate:qr:${this.digest(publicRef)}`;
    const ipKey = `rate:qr-ip:${this.digest(sourceIp)}`;
    let tokenCount: number;
    let ipCount: number;
    try {
      const counts = (await this.redis.eval(
        `
          local token = redis.call('INCR', KEYS[1])
          if token == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
          local ip = redis.call('INCR', KEYS[2])
          if ip == 1 then redis.call('PEXPIRE', KEYS[2], ARGV[1]) end
          return {token, ip}
        `,
        2,
        tokenKey,
        ipKey,
        '60000',
      )) as [number, number];
      [tokenCount, ipCount] = counts;
    } catch {
      tokenCount = this.incrementFallback(tokenKey);
      ipCount = this.incrementFallback(ipKey);
    }

    if (tokenCount > this.perTokenLimit || ipCount > this.perNetworkLimit) {
      this.logger.warn({
        event: 'security.qr_rate_limit_exceeded',
        severity: 'warning',
        tokenKey: tokenKey.slice('rate:qr:'.length),
        networkKey: ipKey.slice('rate:qr-ip:'.length),
        tokenCount,
        networkCount: ipCount,
        tokenLimit: this.perTokenLimit,
        networkLimit: this.perNetworkLimit,
      });
      throw new HttpException(
        {
          error: {
            code: 'QR_RATE_LIMITED',
            message: 'Too many session requests; try again shortly',
          },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async onModuleDestroy() {
    this.redis.disconnect();
  }

  private incrementFallback(key: string) {
    const now = Date.now();
    const current = this.fallback.get(key);
    if (!current || current.resetAt <= now) {
      this.fallback.set(key, { count: 1, resetAt: now + 60_000 });
      return 1;
    }
    current.count += 1;
    return current.count;
  }

  private digest(value: string) {
    return createHash('sha256').update(value.slice(0, 512)).digest('base64url').slice(0, 24);
  }
}
