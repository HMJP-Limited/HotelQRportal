import {
  Controller,
  Get,
  Query,
  Post,
  Body,
  Param,
  UseGuards,
  ParseUUIDPipe,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { assign, assignInput, ledger } from './settlement.js';
import { bankSettings, prepBoard, ticketAction, updateTicket } from './pos-operations.js';
import { correction, reconcile, review } from './split-reconciliation.js';
@Controller('api/v1/staff/pos-operations')
@UseGuards(JwtAuthGuard)
export class PosOperationsController {
  constructor(private db: PrismaClient) {}
  @Get(':property/reconciliation')
  list(@Param('property', ParseUUIDPipe) p: string, @CurrentUser() a: StaffUserData) {
    return review(this.db, p, a);
  }
  @Post(':property/reconciliation')
  correct(
    @Param('property', ParseUUIDPipe) p: string,
    @CurrentUser() a: StaffUserData,
    @Body(new ZodValidationPipe(correction)) input: z.infer<typeof correction>,
  ) {
    return this.db.$transaction((tx) => reconcile(tx, p, a, input), {
      isolationLevel: 'Serializable',
    });
  }
  @Get(':property/sales')
  sales(
    @Param('property', ParseUUIDPipe) p: string,
    @CurrentUser() a: StaffUserData,
    @Query(
      new ZodValidationPipe(
        z.object({
          day: z.iso.date().optional(),
          order: z.uuid().optional(),
          site: z.uuid().optional(),
        }),
      ),
    )
    q: { day?: string; order?: string; site?: string },
  ) {
    return this.db.$transaction((tx) => ledger(tx, p, a, q.day, q.order, q.site), {
      isolationLevel: 'RepeatableRead',
    });
  }
  @Post(':property/sales/:id')
  assignSale(
    @Param('property', ParseUUIDPipe) p: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() a: StaffUserData,
    @Body(new ZodValidationPipe(assignInput)) input: z.infer<typeof assignInput>,
  ) {
    return this.db.$transaction((tx) => assign(tx, p, a, id, input));
  }
  @Get(':property/tickets')
  board(
    @Param('property', ParseUUIDPipe) p: string,
    @CurrentUser() actor: StaffUserData,
    @Query('receiver') receiver?: string,
    @Query('day') day?: string,
    @Query('period') period?: string,
  ) {
    return prepBoard(this.db, p, actor, receiver, day, period);
  }
  @Post(':property/tickets/:ticket')
  change(
    @Param('property', ParseUUIDPipe) p: string,
    @Param('ticket', ParseUUIDPipe) id: string,
    @CurrentUser() actor: StaffUserData,
    @Body(new ZodValidationPipe(updateTicket)) input: z.infer<typeof updateTicket>,
  ) {
    return this.db.$transaction((tx) => ticketAction(tx, p, id, actor, input));
  }
  @Get('bank/:outlet')
  async devices(@Param('outlet', ParseUUIDPipe) o: string, @CurrentUser() actor: StaffUserData) {
    const site = await this.db.outlet.findUniqueOrThrow({ where: { id: o } });
    if (
      actor.lockedStation ||
      !actor.roles.some(
        (r) =>
          r.propertyId === site.propertyId &&
          (!r.outletId || r.outletId === o) &&
          ['cashier', 'manager', 'group_admin', 'property_admin'].includes(r.role),
      )
    )
      throw new ForbiddenException();
    const b = await bankSettings(this.db, site.propertyId);
    return b.mode === 'manual' ? b.terminals.filter((t) => t.outlet === o) : [];
  }
}
