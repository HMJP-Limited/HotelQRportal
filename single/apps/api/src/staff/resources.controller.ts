import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { request } from 'node:http';
import { AuthService } from '../auth/auth.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { resolveStaffTenantScope } from '../prisma/tenant-context.js';

// The API holds no signing material, storage credentials or filesystem privileges.
@Controller('api/v1/superadmin/resources/:propertyId')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class ResourcesController {
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
  ) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  async read(@CurrentUser() actor: StaffUserData, @Param('propertyId', ParseUUIDPipe) p: string) {
    return this.forward(actor, p, { action: 'status' });
  }
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async write(
    @CurrentUser() actor: StaffUserData,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Headers('x-step-up-token') step: string,
    @Body() body: unknown,
  ) {
    if (!this.auth.verifyStepUp(step, actor.id))
      throw new ForbiddenException({
        error: {
          code: 'STEP_UP_REQUIRED',
          message: 'Verify your identity to change cleanup settings.',
        },
      });
    if (
      !body ||
      typeof body !== 'object' ||
      !('action' in body) ||
      (body.action !== 'save' && body.action !== 'run' && body.action !== 'retire')
    )
      throw new BadRequestException();
    return this.forward(actor, p, body);
  }
  private async forward(actor: StaffUserData, p: string, command: unknown) {
    const roles = actor.roles.filter((r) => r.role === 'group_admin' && !r.outletId);
    if (!roles.length || !(await resolveStaffTenantScope(this.db, roles)).propertyIds.has(p))
      throw new ForbiddenException();
    const payload = JSON.stringify({ property: p, actor: actor.id, command });
    if (Buffer.byteLength(payload) > 8192) throw new BadRequestException();
    return new Promise<unknown>((resolve, reject) => {
      const failed = () =>
        reject(new ServiceUnavailableException('The resource monitor is unavailable.'));
      const req = request(
        {
          socketPath: '/run/hotelqr-resources/admin.sock',
          method: 'POST',
          path: '/',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(payload),
          },
        },
        (res) => {
          let data = '';
          res.setEncoding('utf8');
          res.on('data', (part) => {
            data += part;
            if (data.length > 512000) res.destroy();
          });
          res.on('error', failed);
          res.on('end', () => {
            try {
              if (res.statusCode === 403) return reject(new ForbiddenException());
              const result = JSON.parse(data);
              if (res.statusCode === 200) resolve(result);
              else if (res.statusCode === 400)
                reject(
                  new BadRequestException({
                    error: { code: 'HOST_RESOURCES', message: result.error },
                  }),
                );
              else failed();
            } catch {
              failed();
            }
          });
        },
      );
      req.on('error', failed);
      req.setTimeout(5000, () => req.destroy());
      req.end(payload);
    });
  }
}
