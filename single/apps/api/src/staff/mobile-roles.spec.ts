import { it, expect } from 'vitest';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { StaffController } from '../staff/staff.controller.js';
import { AssistedOrderController } from '../order/assisted.controller.js';
import { ManualPaymentsController } from '../finance/manual-payments.controller.js';
import { PrinterController } from '../printer/printer.controller.js';
import { assistedOutletScope } from '../order/assisted-scope.js';
import { STAFF_ACCESS_GROUPS } from '@hotelqr/contracts';
const order = ['waiter', 'front_desk', 'cashier', 'manager', 'property_admin'];
import { EquipmentController } from '../staff/equipment.controller.js';
const cases: [{ prototype: object }, string, string[]][] = [
  [EquipmentController, 'terminal', ['cashier']],
  [EquipmentController, 'drawer', ['cashier']],
  [ManualPaymentsController, 'status', ['cashier']],
  [EquipmentController, 'print', order],
  [EquipmentController, 'capabilities', order],
  [StaffController, 'getKds', ['kitchen', 'bar', 'manager', 'property_admin']],
  [StaffController, 'getReadyQueue', ['runner', 'waiter', 'manager']],
  [StaffController, 'acceptOrder', ['kitchen', 'manager']],
  [AssistedOrderController, 'review', order],
  [AssistedOrderController, 'place', order],
  [AssistedOrderController, 'printOrder', order],
  [ManualPaymentsController, 'confirm', ['cashier']],
  [PrinterController, 'retry', ['kitchen', 'manager', 'property_admin']],
];
for (const { role } of STAFF_ACCESS_GROUPS)
  for (const outlet of ['assigned', 'other', 'unrelated'])
    for (const [controller, method, allowed] of cases) {
      it([role, outlet, method].join(' '), async () => {
        const owner = role === 'group_admin';
        const user = {
          roles: [{ role, propertyId: 'hotel', outletId: owner ? null : 'assigned' }],
        };
        const resource = {
          propertyId: outlet === 'unrelated' ? 'elsewhere' : 'hotel',
          outletId: outlet,
        };
        const db = {
          outlet: { findUnique: async () => ({ id: outlet, propertyId: resource.propertyId }) },
          order: { findUnique: async () => resource },
          property: { findMany: async () => [] },
        };
        const handler = (controller.prototype as Record<string, (...args: never[]) => unknown>)[
          method
        ]!;
        const url =
          Reflect.getMetadata('path', controller) + '/' + Reflect.getMetadata('path', handler);
        const request = {
          user,
          routeOptions: { url },
          params: url.includes(':outletId') ? { outletId: outlet } : { id: outlet },
          body: method === 'review' || method === 'place' ? { outletId: outlet } : {},
        };
        const ctx = {
          getHandler: () => handler,
          getClass: () => controller,
          switchToHttp: () => ({ getRequest: () => request }),
        };
        const result = await new RolesGuard(new Reflector(), db as any)
          .canActivate(ctx as any)
          .catch((e) => {
            if (e.status === 403) return false;
            throw e;
          });
        const expected = owner
          ? outlet !== 'unrelated' && !['confirm', 'terminal', 'status', 'drawer'].includes(method)
          : outlet === 'assigned' && allowed.includes(role);
        expect(result).toBe(expected);
        if (controller === AssistedOrderController || controller === ManualPaymentsController) {
          const scope = assistedOutletScope(user as any, controller === ManualPaymentsController);
          expect(
            scope.OR?.some(
              (row) => row.propertyId === resource.propertyId && (!row.id || row.id === outlet),
            ),
          ).toBe(expected);
        }
      });
    }
