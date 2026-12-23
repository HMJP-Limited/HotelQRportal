import { AsyncLocalStorage } from 'node:async_hooks';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { PrismaClient } from '@prisma/client';

export interface TenantScope {
  readonly propertyIds: Set<string>;
  readonly allowPropertyCreation: boolean;
}

interface RequestTenantContext {
  scope?: TenantScope;
}

const tenantStorage = new AsyncLocalStorage<RequestTenantContext>();

export function tenantContextMiddleware(
  _request: IncomingMessage,
  _response: ServerResponse,
  next: () => void,
) {
  tenantStorage.run({}, next);
}

export function activateTenantScope(
  propertyIds: Iterable<string>,
  options: { allowPropertyCreation?: boolean } = {},
) {
  const context = tenantStorage.getStore();
  if (!context) throw new Error('Tenant request context is not initialized');
  const ids = new Set([...propertyIds].filter(Boolean));
  if (!ids.size) throw new Error('Authenticated tenant scope contains no properties');
  context.scope = {
    propertyIds: ids,
    allowPropertyCreation: options.allowPropertyCreation === true,
  };
}

export function currentTenantScope(): TenantScope | undefined {
  return tenantStorage.getStore()?.scope;
}

export function addTenantProperty(propertyId: string) {
  const scope = currentTenantScope();
  if (!scope?.allowPropertyCreation) throw new Error('Property creation is outside tenant scope');
  scope.propertyIds.add(propertyId);
}

export function runWithTenantScope<T>(
  propertyIds: Iterable<string>,
  callback: () => T,
  options: { allowPropertyCreation?: boolean } = {},
): T {
  const ids = new Set([...propertyIds].filter(Boolean));
  if (!ids.size) throw new Error('Tenant scope contains no properties');
  return tenantStorage.run(
    {
      scope: {
        propertyIds: ids,
        allowPropertyCreation: options.allowPropertyCreation === true,
      },
    },
    callback,
  );
}

export async function resolveStaffTenantScope(
  prisma: Pick<PrismaClient, 'property'>,
  assignments: Array<{ propertyId: string; role: string; outletId?: string | null }>,
) {
  const propertyIds = new Set(assignments.map(({ propertyId }) => propertyId));
  const groupAdminAnchors = assignments
    .filter(({ role, outletId }) => role === 'group_admin' && !outletId)
    .map(({ propertyId }) => propertyId);
  if (groupAdminAnchors.length) {
    const anchors = await prisma.property.findMany({
      where: { id: { in: groupAdminAnchors } },
      select: { groupId: true },
    });
    const groupIds = anchors
      .map(({ groupId }) => groupId)
      .filter((groupId): groupId is string => Boolean(groupId));
    if (groupIds.length) {
      const grouped = await prisma.property.findMany({
        where: { groupId: { in: groupIds } },
        select: { id: true },
      });
      for (const property of grouped) propertyIds.add(property.id);
    }
  }
  return {
    propertyIds,
    allowPropertyCreation: groupAdminAnchors.length > 0,
  };
}
