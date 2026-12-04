import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import type { MergeTables, SplitTables, TransferOrderTable } from '@hotelqr/contracts';
import { AuditService } from '../audit/audit.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

@Injectable()
export class TableOperationsService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
  ) {}

  async listMerges(outletId: string, actor: StaffUserData) {
    const outlet = await this.requireOutlet(outletId);
    await this.assertScope(actor, outlet.propertyId, outletId, [
      'manager',
      'property_admin',
      'group_admin',
    ]);
    return this.prisma.tableMerge.findMany({
      where: { outletId },
      include: { members: { include: { table: true }, orderBy: { joinedAt: 'asc' } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async merge(input: MergeTables, actor: StaffUserData) {
    const outlet = await this.requireOutlet(input.outletId);
    await this.assertScope(actor, outlet.propertyId, input.outletId, [
      'property_admin',
      'group_admin',
    ]);
    try {
      const merged = await this.prisma.$transaction(
        async (tx) => {
          const tables = await tx.table.findMany({
            where: { id: { in: input.tableIds }, outletId: input.outletId },
          });
          if (tables.length !== input.tableIds.length) {
            throw new BadRequestException('Every table must belong to the selected outlet');
          }
          const occupied = await tx.tableMergeMember.findFirst({
            where: { tableId: { in: input.tableIds }, leftAt: null },
            include: { table: true },
          });
          if (occupied) throw new ConflictException(`${occupied.table.label} is already merged`);
          return tx.tableMerge.create({
            data: {
              outletId: input.outletId,
              label: input.label,
              createdBy: actor.id,
              members: { create: input.tableIds.map((tableId) => ({ tableId })) },
            },
            include: { members: { include: { table: true } } },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      await this.audit.log({
        actorId: actor.id,
        actorType: 'staff',
        propertyId: outlet.propertyId,
        action: 'tables.merged',
        targetType: 'table_merge',
        targetId: merged.id,
        after: { label: merged.label, tableIds: input.tableIds },
      });
      return merged;
    } catch (error: any) {
      if (error?.code === 'P2002')
        throw new ConflictException('A selected table is already merged');
      throw error;
    }
  }

  async split(id: string, input: SplitTables, actor: StaffUserData) {
    const merge = await this.prisma.tableMerge.findUnique({
      where: { id },
      include: { outlet: true, members: { where: { leftAt: null }, include: { table: true } } },
    });
    if (!merge) throw new NotFoundException('Table merge not found');
    await this.assertScope(actor, merge.outlet.propertyId, merge.outletId, [
      'property_admin',
      'group_admin',
    ]);
    if (merge.status !== 'active') return merge;
    const now = new Date();
    const result = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.tableMerge.updateMany({
        where: { id, status: 'active' },
        data: {
          status: 'dissolved',
          dissolvedBy: actor.id,
          dissolvedAt: now,
          dissolvedReason: input.reason,
        },
      });
      if (changed.count !== 1)
        throw new ConflictException('Table merge changed; refresh and retry');
      await tx.tableMergeMember.updateMany({
        where: { tableMergeId: id, leftAt: null },
        data: { leftAt: now },
      });
      return tx.tableMerge.findUniqueOrThrow({
        where: { id },
        include: { members: { include: { table: true } } },
      });
    });
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: merge.outlet.propertyId,
      action: 'tables.split',
      targetType: 'table_merge',
      targetId: id,
      before: { label: merge.label, tableIds: merge.members.map((member) => member.tableId) },
      after: { status: 'dissolved' },
      reason: input.reason,
    });
    return result;
  }

  async transferOrder(orderId: string, input: TransferOrderTable, actor: StaffUserData) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { outlet: true, table: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    await this.assertScope(actor, order.propertyId, order.outletId, [
      'cashier',
      'waiter',
      'front_desk',
      'manager',
      'property_admin',
      'group_admin',
    ]);
    if (
      ['delivered', 'completed', 'completed_with_comp', 'cancelled', 'voided'].includes(
        order.status,
      )
    ) {
      throw new ConflictException('A closed order cannot be transferred');
    }
    const destination = await this.prisma.table.findUnique({ where: { id: input.tableId } });
    if (!destination || destination.outletId !== order.outletId) {
      throw new BadRequestException('Destination table must belong to the order outlet');
    }
    if (order.tableId === destination.id)
      throw new ConflictException('Order is already at this table');
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tables WHERE id IN (${order.tableId},${destination.id}) ORDER BY id FOR UPDATE`;
      const targetCheck = await tx.diningCheck.findFirst({
        where: { tableId: destination.id, closedAt: null },
        select: { id: true },
      });
      if (order.diningCheckId && !targetCheck)
        throw new ConflictException(
          'Open a check at the destination table before moving this round.',
        );
      const changed = await tx.order.updateMany({
        where: { id: orderId, revision: order.revision, tableId: order.tableId },
        data: {
          tableId: destination.id,
          diningCheckId: targetCheck?.id ?? null,
          revision: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new ConflictException('Order changed; refresh and retry');
      await tx.orderLocationEvent.create({
        data: {
          orderId,
          fromTableId: order.tableId,
          toTableId: destination.id,
          actorId: actor.id,
          reason: input.reason,
        },
      });
      return tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: { table: true, locationEvents: { orderBy: { createdAt: 'asc' } } },
      });
    });
    await this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId: order.propertyId,
      action: 'order.table_transferred',
      targetType: 'order',
      targetId: orderId,
      before: { tableId: order.tableId, table: order.table?.label ?? null },
      after: { tableId: destination.id, table: destination.label },
      reason: input.reason,
    });
    return updated;
  }

  private async requireOutlet(id: string) {
    const outlet = await this.prisma.outlet.findUnique({ where: { id } });
    if (!outlet) throw new NotFoundException('Outlet not found');
    return outlet;
  }

  private async assertScope(
    actor: StaffUserData,
    propertyId: string,
    outletId: string,
    roles: string[],
  ) {
    const allowed = actor.roles.some(
      (role) =>
        role.propertyId === propertyId &&
        roles.includes(role.role) &&
        (!role.outletId || role.outletId === outletId),
    );
    if (allowed) return;
    const anchors = actor.roles
      .filter((role) => role.role === 'group_admin')
      .map((role) => role.propertyId);
    if (!roles.includes('group_admin') || !anchors.length) {
      throw new ForbiddenException('Operation is outside the assigned outlet scope');
    }
    const properties = await this.prisma.property.findMany({
      where: { id: { in: [...anchors, propertyId] } },
      select: { id: true, groupId: true },
    });
    const target = properties.find((property) => property.id === propertyId);
    if (
      !target?.groupId ||
      !properties.some(
        (property) => anchors.includes(property.id) && property.groupId === target.groupId,
      )
    ) {
      throw new ForbiddenException('Operation is outside the assigned outlet scope');
    }
  }
}
