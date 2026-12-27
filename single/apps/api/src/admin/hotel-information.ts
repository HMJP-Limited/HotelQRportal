import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import type { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { HotelInformationSchema, RecordIdDigits, RecordIdInterval } from '@hotelqr/contracts';
import type { HotelInformation } from '@hotelqr/contracts';
import { AuthService } from '../auth/auth.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser } from '../common/decorators/request.decorators.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { QrDesignService } from './qr-design.service.js';
import { receiptContacts, storedBrand } from '../common/hotel-identity.js';

@Controller('api/v1/admin/properties/:id/hotel-information')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class HotelInformationController {
  constructor(
    private readonly db: PrismaClient,
    private readonly access: QrDesignService,
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  private authorize(id: string, actor: StaffUserData) {
    return this.access.authorize(id, {
      ...actor,
      roles: actor.roles.filter((r) => r.role === 'group_admin' && !r.outletId),
    });
  }

  private async load(tx: Prisma.TransactionClient, id: string) {
    const row = await tx.property.findUnique({
      where: { id },
      select: {
        name: true,
        branding: true,
        dailyNumberDigits: true,
        brandRevision: true,
        receiptRegistration: true,
        receiptPrintRevision: true,
        firsProviderConfig: { select: { mode: true, merchantTin: true, updatedAt: true } },
      },
    });
    if (!row) throw new NotFoundException('Hotel not found');
    const { identity } = storedBrand(row);
    const raw = (row.branding ?? {}) as Prisma.JsonObject;
    const mode = row.firsProviderConfig?.mode ?? this.config.get<string>('firs.mode') ?? 'disabled';
    const fields = {
      ...receiptContacts(raw),
      recordIdReset: RecordIdInterval.safeParse(raw.recordIdReset).data ?? 'daily',
      dailyNumberDigits: RecordIdDigits.safeParse(row.dailyNumberDigits).data ?? 4,
      name: row.name,
      displayName: identity.displayName,
      tagline: identity.tagline,
      email: identity.email,
      phone: identity.phone,
      websiteUrl: identity.websiteUrl,
      address: identity.address,
      registration: row.receiptRegistration ?? '',
      invoiceName: typeof raw.invoiceName === 'string' ? raw.invoiceName : '',
      merchantTin: row.firsProviderConfig
        ? row.firsProviderConfig.merchantTin
        : this.config.get<string>('firs.merchantTin') || null,
    } as const;
    const revision = createHash('sha256')
      .update(
        JSON.stringify([
          id,
          fields,
          mode,
          row.brandRevision,
          row.receiptPrintRevision,
          row.firsProviderConfig?.updatedAt,
        ]),
      )
      .digest('hex');
    return { raw, identity, mode, values: { ...fields, revision } };
  }

  @Get()
  async read(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: StaffUserData) {
    await this.authorize(id, actor);
    return (await this.load(this.db, id)).values;
  }

  @Put()
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Headers('x-step-up-token') proof: string | undefined,
    @Body(new ZodValidationPipe(HotelInformationSchema)) input: HotelInformation,
  ) {
    await this.authorize(id, actor);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM properties WHERE id = ${id} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM firs_provider_configs WHERE "propertyId" = ${id} FOR UPDATE`;
      const { raw, identity, mode, values } = await this.load(tx, id);
      if (input.revision !== values.revision)
        throw new ConflictException(
          'Hotel details changed. Reload the latest details before saving.',
        );
      const recordIdReset = input.recordIdReset ?? values.recordIdReset;
      input = {
        ...input,
        dailyNumberDigits: input.dailyNumberDigits ?? values.dailyNumberDigits,
        recordIdReset,
      };
      const changed = (Object.keys(values) as (keyof HotelInformation)[]).filter(
        (key) => values[key] !== input[key],
      );
      if (!changed.length) return values;
      if (
        changed.some((key) =>
          ['merchantTin', 'invoiceName', 'registration', 'name'].includes(key),
        ) &&
        !this.auth.verifyStepUp(proof, actor.id)
      )
        throw new ForbiddenException({
          error: {
            code: 'STEP_UP_REQUIRED',
            message: 'Confirm changes to your business identity with MFA.',
          },
        });
      if (changed.includes('merchantTin')) {
        if (!input.merchantTin && mode !== 'disabled')
          throw new BadRequestException('Disable e-invoicing before removing the hotel TIN.');
        await tx.firsProviderConfig.upsert({
          where: { propertyId: id },
          create: {
            propertyId: id,
            merchantTin: input.merchantTin,
            mode,
            provider:
              mode === 'disabled' ? 'none' : (this.config.get<string>('firs.provider') ?? 'none'),
          },
          update: { merchantTin: input.merchantTin },
        });
      }
      const { displayName, tagline, email, phone, websiteUrl, address } = input;
      await tx.property.update({
        where: { id },
        data: {
          name: input.name,
          dailyNumberDigits: input.dailyNumberDigits,
          brandRevision: { increment: 1 },
          branding: {
            ...raw,
            recordIdReset: input.recordIdReset,
            receiptEmail: input.receiptEmail,
            receiptPhone: input.receiptPhone,
            receiptWebsite: input.receiptWebsite,
            invoiceName: input.invoiceName,
            brandKit: { ...identity, displayName, tagline, email, phone, websiteUrl, address },
          },
          ...(changed.includes('registration')
            ? {
                receiptRegistration: input.registration || null,
                receiptPrintRevision: { increment: 1 },
              }
            : {}),
        },
      });
      const saved = (await this.load(tx, id)).values;
      await tx.auditLog.create({
        data: {
          propertyId: id,
          actorId: actor.id,
          actorType: 'staff',
          action: 'admin.hotel_information.updated',
          targetType: 'property',
          targetId: id,
          before: { revision: values.revision },
          after: { changed, revision: saved.revision },
        },
      });
      return saved;
    });
  }
}
