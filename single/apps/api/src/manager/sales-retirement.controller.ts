import {
  Controller,
  Body,
  ForbiddenException,
  Get,
  Header,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { AuthService } from '../auth/auth.service.js';
import {
  CurrentUser,
  type StaffUserData as Actor,
} from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  access,
  archiveInfo,
  selectSales,
  criteria,
  decision,
  preferences,
  commit,
  savePrefs,
} from './sales-retirement.js';
const path = 'admin/properties/:propertyId/sales-archive';
const paths = [path, 'staff/properties/:propertyId/sales-archive'];
@Controller('api/v1')
@UseGuards(JwtAuthGuard)
export class SalesRetirementController {
  constructor(
    private db: PrismaClient,
    private auth: AuthService,
  ) {}
  @Get(paths)
  @Header('Cache-Control', 'private, no-store')
  info(@CurrentUser() a: Actor, @Param('propertyId', ParseUUIDPipe) p: string) {
    return archiveInfo(this.db, p, a);
  }
  @Get(paths.map((path) => path + '/orders'))
  @Header('Cache-Control', 'private, no-store')
  async orders(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Query(new ZodValidationPipe(criteria)) f: z.infer<typeof criteria>,
  ) {
    const hotel = await access(this.db, p, a);
    if (!hotel.owner && f.state !== 'archive') throw new ForbiddenException();
    return selectSales(this.db, p, hotel.zone, f);
  }
  private async verify(a: Actor, p: string, token?: string) {
    await access(this.db, p, a, true);
    if (!this.auth.verifyStepUp(token, a.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Verify this change.' },
      });
  }
  @Post(path)
  async change(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(decision)) b: z.infer<typeof decision>,
    @Headers('x-step-up-token') token?: string,
  ) {
    await this.verify(a, p, token);
    return this.db.$transaction((tx) => commit(tx, p, a, b), {
      isolationLevel: 'Serializable',
      timeout: 30000,
    });
  }
  @Put(path)
  async settings(
    @CurrentUser() a: Actor,
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(preferences)) b: z.infer<typeof preferences>,
    @Headers('x-step-up-token') token?: string,
  ) {
    await this.verify(a, p, token);
    return this.db.$transaction((tx) => savePrefs(tx, p, a, b), { isolationLevel: 'Serializable' });
  }
}
