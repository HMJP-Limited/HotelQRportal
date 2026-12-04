import { describe, expect, it } from 'vitest';
import { STAFF_ACTION_ACCESS } from '@hotelqr/contracts';
import { StaffController } from '../staff/staff.controller.js';
import { ManagerController } from '../manager/manager.controller.js';
import { FinanceController } from '../finance/finance.controller.js';
import { ROLES_KEY } from './roles.decorator.js';
import { ManualPaymentsController } from '../finance/manual-payments.controller.js';
const controllers = {
  manualPayments: ManualPaymentsController,
  staff: StaffController,
  manager: ManagerController,
  finance: FinanceController,
};
describe('QR Admin action reference matches enforced API role lists', () => {
  for (const action of STAFF_ACTION_ACCESS)
    it(action.label, () => {
      const controller = controllers[action.controller];
      const method = Reflect.get(controller.prototype, action.id);
      expect(method, action.id).toBeTypeOf('function');
      expect(
        Reflect.getMetadata(ROLES_KEY, method) ?? Reflect.getMetadata(ROLES_KEY, controller),
      ).toEqual([...action.roles]);
    });
});
