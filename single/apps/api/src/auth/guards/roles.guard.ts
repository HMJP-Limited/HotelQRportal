import { CanActivate, ExecutionContext, Injectable, ForbiddenException } from '@nestjs/common';
import { taskMetadata, type TaskRule } from '../../staff/tasks.js';
import { requiresCashier, grantCovers } from '@hotelqr/contracts';
import { Reflector } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import { ROLES_KEY } from '../roles.decorator.js';
import { IS_PUBLIC_KEY } from '../public.decorator.js';
import type { StaffUserData } from '../../common/decorators/request.decorators.js';

/**
 * Enforces @Roles() decorator on staff endpoints.
 * Must run AFTER JwtAuthGuard so request.user is populated.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaClient,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // No @Roles() decorator → any authenticated user is allowed
    if (!requiredRoles || requiredRoles.length === 0) return true;

    const request = context.switchToHttp().getRequest();
    const user: StaffUserData | undefined = request.user;

    if (!user) {
      throw new ForbiddenException({
        error: { code: 'FORBIDDEN', message: 'Authentication required' },
      });
    }

    const scope = await this.resolveScope(request);
    let hasRole = user.roles.some((assignment) => {
      if (!requiredRoles.includes(assignment.role)) return false;
      if (requiredRoles.length === 1 && requiredRoles[0] === 'group_admin' && assignment.outletId)
        return false;
      if (!scope) return true;
      if (assignment.propertyId !== scope.propertyId) return false;
      if (!assignment.outletId) return true;
      return Boolean(scope.outletId && assignment.outletId === scope.outletId);
    });
    if (
      !hasRole &&
      (!requiresCashier(requiredRoles) || (!!user.mfaAt && !user.lockedStation)) &&
      user.roles.some((assignment) => assignment.role === 'group_admin' && !assignment.outletId)
    ) {
      hasRole = scope ? await this.hasGroupScope(user, scope.propertyId) : true;
    }
    // These short-lived scopes apply to one explicitly annotated HTTP handler.
    // They never enter the session, the token, a staff record or any other handler.
    const rule: TaskRule | undefined =
      typeof context.getHandler() === 'function'
        ? Reflect.getMetadata(taskMetadata, context.getHandler())
        : undefined;
    if (
      rule &&
      user.grants?.length &&
      !user.lockedStation &&
      !requiresCashier(requiredRoles) &&
      !request.headers?.authorization?.startsWith('Bearer assist_')
    ) {
      const available = user.grants.filter((g) => rule.tasks.some((k) => g.tasks.includes(k)));
      // A native station role can coexist with a read-only task. Never let that
      // read grant widen a write which was authorised by the native role alone.
      request.user = { ...user, grants: [] };
      const serviceRole = rule.serviceScope;
      if (
        serviceRole &&
        available.length &&
        requiredRoles.includes(serviceRole) &&
        (!scope || available.some((g) => grantCovers(g, scope.propertyId, scope.outletId)))
      ) {
        // Each of these services independently intersects the target with the supplied scopes.
        request.user = {
          ...user,
          grants: [],
          roles: [
            ...user.roles,
            ...available.map((g) => ({
              role: serviceRole,
              propertyId: g.propertyId,
              outletId: g.outletId ?? undefined,
            })),
          ],
        };
        hasRole = true;
      } else if (
        !serviceRole &&
        scope &&
        // A filter cannot stand in for the actual property or outlet a list reads.
        (!['listOutlets', 'listRooms', 'listMenuItems'].includes(context.getHandler().name) ||
          request.query?.propertyId === scope.propertyId) &&
        (!['listTables', 'listOutletMenu'].includes(context.getHandler().name) ||
          (!!scope.outletId && request.query?.outletId === scope.outletId)) &&
        available.some((g) => grantCovers(g, scope.propertyId, scope.outletId))
      ) {
        request.user = { ...user, grants: available };
        hasRole = true;
      }
    }
    if (!hasRole) {
      throw new ForbiddenException({
        error: {
          code: 'INSUFFICIENT_ROLE',
          message: `One of [${requiredRoles.join(', ')}] required`,
        },
      });
    }

    return true;
  }

  private async hasGroupScope(user: StaffUserData, targetPropertyId: string) {
    const anchors = user.roles
      .filter((assignment) => assignment.role === 'group_admin' && !assignment.outletId)
      .map((assignment) => assignment.propertyId);
    if (!anchors.length) return false;
    if (anchors.includes(targetPropertyId)) return true;
    const properties = await this.prisma.property.findMany({
      where: { id: { in: [...anchors, targetPropertyId] } },
      select: { id: true, groupId: true },
    });
    const target = properties.find((property) => property.id === targetPropertyId);
    if (!target?.groupId) return false;
    return properties.some(
      (property) => anchors.includes(property.id) && property.groupId === target.groupId,
    );
  }

  private async resolveScope(request: any): Promise<{
    propertyId: string;
    outletId?: string;
  } | null> {
    const route = String(request.routeOptions?.url ?? request.routerPath ?? '');
    const params = request.params ?? {};
    const query = request.query ?? {};
    const body = request.body ?? {};

    if (/\/service-requests\/:id/.test(route) && params.id) {
      const serviceRequest = await this.prisma.serviceRequest.findUnique({
        where: { id: String(params.id) },
        select: { propertyId: true, outletId: true },
      });
      if (!serviceRequest) throw new ForbiddenException('Request unavailable');
      return serviceRequest;
    }

    // Path resources take precedence over caller-supplied filters.
    if (/\/propert(?:y|ies)\/:id/.test(route) && params.id) {
      return { propertyId: String(params.id) };
    }

    if (/\/outlets\/:outletId(?:\/|$)/.test(route) && params.outletId) {
      const outlet = await this.prisma.outlet.findUnique({
        where: { id: String(params.outletId) },
        select: { id: true, propertyId: true },
      });
      if (!outlet) throw new ForbiddenException('Outlet unavailable');
      return { propertyId: outlet.propertyId, outletId: outlet.id };
    }

    if (/\/menu-items\/:id/.test(route) && params.id) {
      const menuItem = await this.prisma.menuItem.findUnique({
        where: { id: String(params.id) },
        select: { propertyId: true },
      });
      return menuItem;
    }

    if (/\/orders\/:id/.test(route) && params.id) {
      const order = await this.prisma.order.findUnique({
        where: { id: String(params.id) },
        select: { propertyId: true, outletId: true },
      });
      if (!order) throw new ForbiddenException('Order unavailable');
      return order;
    }

    if (/\/outlets?\/:id(?:\/|$)/.test(route) && params.id) {
      const outlet = await this.prisma.outlet.findUnique({
        where: { id: String(params.id) },
        select: { id: true, propertyId: true },
      });
      if (!outlet) throw new ForbiddenException('Outlet unavailable');
      return { propertyId: outlet.propertyId, outletId: outlet.id };
    }
    if (/\/outlet-menu\/:id/.test(route) && params.id) {
      const item = await this.prisma.outletMenuItem.findUnique({
        where: { id: String(params.id) },
        select: { outlet: { select: { id: true, propertyId: true } } },
      });
      return item ? { propertyId: item.outlet.propertyId, outletId: item.outlet.id } : null;
    }

    for (const field of ['propertyId', 'outletId']) {
      if (query[field] != null && body[field] != null && query[field] !== body[field])
        throw new ForbiddenException('Conflicting request scope');
    }
    const explicitPropertyId = query.propertyId ?? body.propertyId;
    if (explicitPropertyId) {
      const suppliedOutletId = query.outletId ?? body.outletId;
      // Unassigned is an invitation mode, never an outlet or a permission grant.
      if (
        route.endsWith('/admin/staff/invitations') &&
        request.method === 'POST' &&
        body.outletId === 'unassigned' &&
        query.outletId == null
      )
        return { propertyId: String(explicitPropertyId) };
      if (suppliedOutletId) {
        const outlet = await this.prisma.outlet.findUnique({
          where: { id: String(suppliedOutletId) },
          select: { id: true, propertyId: true },
        });
        if (!outlet || outlet.propertyId !== String(explicitPropertyId))
          throw new ForbiddenException('Outlet unavailable');
        return { propertyId: outlet.propertyId, outletId: outlet.id };
      }
      return { propertyId: String(explicitPropertyId) };
    }

    const explicitRoomId =
      body.roomId ?? (/\/room-stays\/:roomId/.test(route) ? params.roomId : undefined);
    if (explicitRoomId) {
      const room = await this.prisma.room.findUnique({
        where: { id: String(explicitRoomId) },
        select: { propertyId: true },
      });
      return room;
    }

    const explicitOutletId = query.outletId ?? body.outletId;
    const outletId = explicitOutletId;
    if (outletId) {
      const outlet = await this.prisma.outlet.findUnique({
        where: { id: String(outletId) },
        select: { id: true, propertyId: true },
      });
      if (!outlet) throw new ForbiddenException('Outlet unavailable');
      return { propertyId: outlet.propertyId, outletId: outlet.id };
    }

    if (/\/promotions\/:id/.test(route) && params.id) {
      const promotion = await this.prisma.promotion.findUnique({
        where: { id: String(params.id) },
        select: {
          outletMenuItem: { select: { outlet: { select: { id: true, propertyId: true } } } },
        },
      });
      const outlet = promotion?.outletMenuItem.outlet;
      if (!outlet) throw new ForbiddenException('Outlet unavailable');
      return { propertyId: outlet.propertyId, outletId: outlet.id };
    }

    if (/\/recommendations\/:id/.test(route) && params.id) {
      const recommendation = await this.prisma.menuRecommendation.findUnique({
        where: { id: String(params.id) },
        select: { source: { select: { outlet: { select: { id: true, propertyId: true } } } } },
      });
      const outlet = recommendation?.source.outlet;
      if (!outlet) throw new ForbiddenException('Outlet unavailable');
      return { propertyId: outlet.propertyId, outletId: outlet.id };
    }

    if (/\/manager-actions\/:id/.test(route) && params.id) {
      const managerAction = await this.prisma.managerActionRequest.findUnique({
        where: { id: String(params.id) },
        select: { propertyId: true, order: { select: { outletId: true } } },
      });
      return managerAction
        ? { propertyId: managerAction.propertyId, outletId: managerAction.order.outletId }
        : null;
    }

    if (/\/table-merges\/:id/.test(route) && params.id) {
      const merge = await this.prisma.tableMerge.findUnique({
        where: { id: String(params.id) },
        select: { outlet: { select: { id: true, propertyId: true } } },
      });
      return merge ? { propertyId: merge.outlet.propertyId, outletId: merge.outlet.id } : null;
    }

    if (/\/menu-categories\/:id/.test(route) && params.id) {
      return this.prisma.menuCategory.findUnique({
        where: { id: String(params.id) },
        select: { propertyId: true },
      });
    }

    if (/\/finance\//.test(route) && params.id) {
      const id = String(params.id);
      if (/\/expense-categories\/:id/.test(route))
        return this.prisma.expenseCategory.findUnique({
          where: { id },
          select: { propertyId: true },
        });
      if (/\/suppliers\/:id/.test(route))
        return this.prisma.supplier.findUnique({ where: { id }, select: { propertyId: true } });
      if (/\/expenses\/:id/.test(route)) {
        const expense = await this.prisma.expense.findUnique({
          where: { id },
          select: { propertyId: true, outletId: true },
        });
        return expense
          ? { propertyId: expense.propertyId, outletId: expense.outletId ?? undefined }
          : null;
      }
      if (/\/recurring-expenses\/:id/.test(route))
        return this.prisma.recurringExpense.findUnique({
          where: { id },
          select: { propertyId: true },
        });
      if (/\/budgets\/:id/.test(route))
        return this.prisma.budget.findUnique({ where: { id }, select: { propertyId: true } });
      if (/\/business-days\/:id/.test(route)) {
        const day = await this.prisma.businessDay.findUnique({
          where: { id },
          select: { propertyId: true, outletId: true },
        });
        return day ?? null;
      }
    }

    if (/\/shifts\/:id/.test(route) && params.id) {
      const shift = await this.prisma.staffShift.findUnique({
        where: { id: String(params.id) },
        select: { propertyId: true, outletId: true },
      });
      return shift ? { propertyId: shift.propertyId, outletId: shift.outletId ?? undefined } : null;
    }

    if (/\/firs\/records\/:id/.test(route) && params.id) {
      const record = await this.prisma.firsInvoiceRecord.findUnique({
        where: { id: String(params.id) },
        select: { order: { select: { propertyId: true, outletId: true } } },
      });
      return record?.order ?? null;
    }

    if (/\/qr\/:id/.test(route) && params.id) {
      const qrToken = await this.prisma.qrToken.findUnique({
        where: { id: String(params.id) },
        select: { outlet: { select: { id: true, propertyId: true } } },
      });
      return qrToken
        ? { propertyId: qrToken.outlet.propertyId, outletId: qrToken.outlet.id }
        : null;
    }

    if (/\/rooms\/:id/.test(route) && params.id) {
      const room = await this.prisma.room.findUnique({
        where: { id: String(params.id) },
        select: { propertyId: true },
      });
      return room;
    }

    if (/\/tables\/:id/.test(route) && params.id) {
      const table = await this.prisma.table.findUnique({
        where: { id: String(params.id) },
        select: { outlet: { select: { id: true, propertyId: true } } },
      });
      return table ? { propertyId: table.outlet.propertyId, outletId: table.outlet.id } : null;
    }

    if (/\/users\/:id\/roles\/:roleId/.test(route) && params.roleId) {
      const roleAssignment = await this.prisma.roleAssignment.findUnique({
        where: { id: String(params.roleId) },
        select: { propertyId: true, outletId: true },
      });
      return roleAssignment
        ? {
            propertyId: roleAssignment.propertyId,
            outletId: roleAssignment.outletId ?? undefined,
          }
        : null;
    }

    return null;
  }
}
