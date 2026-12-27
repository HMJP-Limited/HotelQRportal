import { collectionWatch } from './collection-watch.js';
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
  Query,
  Req,
  UseGuards,
  type RawBodyRequest,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { Public } from '../auth/public.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ReportCrypto } from '../reports/report-storage.js';
import { CollectionsService } from './collections.service.js';
import { gateInput, gate } from './paystack-compliance.js';
import { inventoryInputs, inventoryAction } from './paystack-inventory.js';
import { labInputs, lab, testCallback } from './paystack-lab.js';

const action = z.discriminatedUnion('type', [gateInput, ...labInputs, ...inventoryInputs]);
@Controller('api/v1/admin/properties/:id/paystack-lab')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('group_admin')
export class PaystackLab {
  constructor(
    private db: PrismaClient,
    private service: CollectionsService,
    private auth: AuthService,
    private config: ConfigService,
  ) {}
  @Get('monitor')
  @Header('Cache-Control', 'private, no-store')
  async watch(
    @Param('id', ParseUUIDPipe) p: string,
    @Query('days') d: string,
    @Query('q') term: string,
    @Query('scope') scope: string,
  ) {
    return collectionWatch(
      this.db,
      p,
      ['1', '7', '30'].includes(d) ? Number(d) : 7,
      String(term || '')
        .trim()
        .slice(0, 100)
        .toLowerCase(),
      scope === 'review' ? scope : 'all',
    );
  }
  @Get()
  @Header('Cache-Control', 'private, no-store')
  async summary(@Param('id', ParseUUIDPipe) p: string) {
    const db = this.db;
    await db.property.findUniqueOrThrow({ where: { id: p }, select: { id: true } });
    const [[s], accounts, events, inventory, activity, live, terminals, orders] = await Promise.all(
      [
        db.$queryRaw<
          Record<string, unknown>[]
        >`select released,revision,checks,evidence,updated,test_secret is not null configured,test_revision,last_callback,synced from ps_compliance where property_id=${p}`,
        db.$queryRaw`select a.id,a.number,a.bank,a.name,a.expected,a.created,a.state,a.unused from ps_lab_accounts a join ps_compliance g using(property_id) where a.property_id=${p} and a.generation=g.test_revision order by a.created desc limit 100`,
        db.$queryRaw`select ref,source,scenario,expected,amount,result,deliveries,e.updated,g.test_revision=e.generation or source='simulation' as replayable from ps_lab_events e join ps_compliance g using(property_id) where e.property_id=${p} order by e.updated desc limit 100`,
        db.$queryRaw`select coalesce(i.provider_id,a."providerId") id,coalesce(i.beneficiary,a.name) beneficiary,coalesce(i.bank,a.bank) bank,coalesce(i.last_four,right(a.number,4)) last_four,i.retirement,i.replacement,i.confirmed_at,i.retired_at,i.eligible,a.status,a."availableAt" available,
 case when i.retirement is not null then i.retirement when i.provider_id is null or i.seen<g.synced then 'Missing at provider' when not i.eligible then 'Inactive' when a.id is null then 'Provider only' when a.name<>i.beneficiary or a.bank<>i.bank or right(a.number,4)<>i.last_four or (i.customer is not null and i.customer<>a.customer) then 'Mismatch' when i.confirmed_at is null then 'Verify name' else 'Verified' end as state
 from (select * from ps_inventory where property_id=${p}) i full join (select * from collection_accounts where "propertyId"=${p} and "memberId" is null) a on a."providerId"=i.provider_id left join ps_compliance g on g.property_id=${p}
 where not exists(select from collection_accounts c where c."providerId"=i.provider_id and (c."propertyId"<>${p} or c."memberId" is not null))
 order by 1`,
        db.$queryRaw`select l.action,l."createdAt" as at,u.name as actor,l."targetId" as subject from audit_logs l left join users u on l."actorId"=u.id where l."propertyId"=${p} and l.action ~ '^paystack[.](lab|compliance|inventory|retirement)[.]' order by l."createdAt" desc limit 40`,
        this.service.gateway(p).then(
          (g) => g.keys.secretKey.startsWith('sk_live_'),
          () => false,
        ),
        db.$queryRaw`select d.id,d.terminal->>'name' as name,t.device is not null enabled,d.status from staff_devices d left join ps_lab_terminals t on t.device=d.id where d."propertyId"=${p} and d.platform='windows' and (d.status='approved' or t.device is not null) order by name,d.id`,
        db.$queryRaw`select o.id,o.item,o.quantity,o.amount,o.created,o.expires,o.reference,o.paid,d.terminal->>'name' station,x."nameI18n"->>'en' outlet,u.name actor,a.number,
      case when o.paid is not null then 'paid' when a.generation<>g.test_revision then 'inactive' when o.expires<=now() then 'expired' else 'open' end state,
      (select result from ps_lab_events e where e.lab_order=o.id order by e.created desc limit 1) result
      from ps_lab_orders o join ps_compliance g using(property_id) left join ps_lab_accounts a on a.property_id=o.property_id and a.id=o.account left join staff_devices d on d.id=o.device left join users u on u.id=o.actor left join outlets x on x.id=o.outlet where o.property_id=${p} order by o.created desc limit 100`,
      ],
    );
    return {
      terminals,
      orders,
      settings: s ?? {
        released: false,
        revision: 0,
        checks: {},
        evidence: '',
        test_revision: 0,
        configured: false,
      },
      live,
      accounts,
      events,
      inventory,
      activity,
    };
  }
  @Post()
  @Header('Cache-Control', 'private, no-store')
  async act(
    @Param('id', ParseUUIDPipe) p: string,
    @CurrentUser() user: StaffUserData,
    @Headers('x-step-up-token') token: string | undefined,
    @Body() input: unknown,
  ) {
    if (!this.auth.verifyStepUp(token, user.id))
      throw new ForbiddenException({
        error: { code: 'STEP_UP_REQUIRED', message: 'Confirm this Paystack action with MFA.' },
      });
    const parsed = action.safeParse(input);
    if (!parsed.success)
      throw new BadRequestException('Check the test key, amount or confirmation fields.');
    const b = parsed.data;
    await this.db.property.findUniqueOrThrow({ where: { id: p }, select: { id: true } });
    if (b.type === 'gate') return gate(this.db, p, user.id, b);
    if (
      b.type === 'sync' ||
      b.type === 'retire' ||
      b.type === 'replace' ||
      b.type === 'confirmName'
    )
      return inventoryAction(this.service, p, user.id, b);
    return lab(this.db, p, user.id, new ReportCrypto(this.config), b);
  }
}
@Controller('api/v1/payments/paystack-test/:propertyId')
@Public()
export class TestWebhook {
  constructor(
    private db: PrismaClient,
    private config: ConfigService,
  ) {}
  @Post('webhook')
  @HttpCode(200)
  async handle(
    @Param('propertyId', ParseUUIDPipe) p: string,
    @Req() req: RawBodyRequest<FastifyRequest>,
    @Headers('paystack-signature') signed?: string,
    @Headers('x-paystack-signature') legacy?: string,
  ) {
    if (!req.rawBody) throw new BadRequestException();
    return testCallback(this.db, p, new ReportCrypto(this.config), req.rawBody, signed, legacy);
  }
}
