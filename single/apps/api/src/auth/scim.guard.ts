import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';

@Injectable()
export class ScimBearerGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext) {
    const expected = this.config.get<string>('sso.scimBearerToken') ?? '';
    if (expected.length < 32) {
      throw new ServiceUnavailableException('SCIM is not configured');
    }
    const header = String(context.switchToHttp().getRequest().headers.authorization ?? '');
    const provided = header.startsWith('Bearer ') ? header.slice(7) : '';
    const expectedDigest = createHash('sha256').update(expected).digest();
    const providedDigest = createHash('sha256').update(provided).digest();
    if (!provided || !timingSafeEqual(expectedDigest, providedDigest)) {
      throw new UnauthorizedException('A valid SCIM bearer token is required');
    }
    return true;
  }
}
