import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Header,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ScimPatchSchema, ScimUserInputSchema } from '@hotelqr/contracts';
import type { ScimPatch, ScimUserInput } from '@hotelqr/contracts';
import { Public } from './public.decorator.js';
import { ScimBearerGuard } from './scim.guard.js';
import { ScimService } from './scim.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';

@Public()
@UseGuards(ScimBearerGuard)
@Controller('api/v1/scim/v2')
export class ScimController {
  constructor(private readonly scim: ScimService) {}

  @Get('Users')
  @Header('content-type', 'application/scim+json')
  list(
    @Query('filter') filter?: string,
    @Query('startIndex') startIndex?: string,
    @Query('count') count?: string,
  ) {
    return this.scim.list(filter, Number(startIndex ?? 1), Number(count ?? 100));
  }

  @Get('Users/:id')
  @Header('content-type', 'application/scim+json')
  get(@Param('id') id: string) {
    return this.scim.get(id);
  }

  @Post('Users')
  @Header('content-type', 'application/scim+json')
  create(@Body(new ZodValidationPipe(ScimUserInputSchema)) body: ScimUserInput) {
    return this.scim.create(body);
  }

  @Put('Users/:id')
  @Header('content-type', 'application/scim+json')
  replace(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(ScimUserInputSchema)) body: ScimUserInput,
  ) {
    return this.scim.replace(id, body);
  }

  @Patch('Users/:id')
  @Header('content-type', 'application/scim+json')
  patch(@Param('id') id: string, @Body(new ZodValidationPipe(ScimPatchSchema)) body: ScimPatch) {
    return this.scim.patch(id, body);
  }

  @Delete('Users/:id')
  @Header('content-type', 'application/scim+json')
  @HttpCode(204)
  async deactivate(@Param('id') id: string) {
    await this.scim.deactivate(id);
  }
}
