import { Inject, Injectable, Logger, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  getOptionsToken,
  getStorageToken,
  ThrottlerGuard,
  type ThrottlerLimitDetail,
  type ThrottlerModuleOptions,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import { createHash } from 'node:crypto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';

@Injectable()
export class AbuseThrottlerGuard extends ThrottlerGuard {
  private readonly logger = new Logger(AbuseThrottlerGuard.name);

  constructor(
    @Inject(getOptionsToken()) options: ThrottlerModuleOptions,
    @Inject(getStorageToken()) storageService: ThrottlerStorage,
    reflector: Reflector,
    private readonly jwt: JwtAuthGuard,
  ) {
    super(options, storageService, reflector);
  }

  protected override async getTracker(request: Record<string, any>) {
    const authorization = request.headers?.authorization;
    if (typeof authorization === 'string' && authorization.startsWith('Bearer ')) {
      try {
        const payload = this.jwt.verifyJwt(authorization.slice(7));
        if (payload.type === 'access') return `staff:${payload.sub}`;
      } catch {
        // Invalid credentials are still limited by their source network.
      }
    }
    return `ip:${String(request.ip ?? 'unknown')}`;
  }

  protected override async throwThrottlingException(
    context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    const request = context.switchToHttp().getRequest<Record<string, any>>();
    this.logger.warn({
      event: 'security.rate_limit_exceeded',
      severity: 'warning',
      trackerKind: detail.tracker.startsWith('staff:') ? 'staff_user' : 'source_ip',
      trackerHash: createHash('sha256').update(detail.tracker).digest('hex').slice(0, 24),
      route: String(request.routeOptions?.url ?? request.url ?? 'unknown'),
      method: String(request.method ?? 'unknown'),
      limit: detail.limit,
      ttlMs: detail.ttl,
      totalHits: detail.totalHits,
      blockExpiresInSeconds: detail.timeToBlockExpire,
    });
    await super.throwThrottlingException(context, detail);
  }
}
