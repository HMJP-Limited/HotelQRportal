import { describe, expect, it } from 'vitest';
import { STAFF_ACTION_ACCESS } from '@hotelqr/contracts';
import { StaffController } from '../staff/staff.controller.js';
import { ManagerController } from '../manager/manager.controller.js';
import { FinanceController } from '../finance/finance.controller.js';
import { ROLES_KEY } from './roles.decorator.js';
const controllers = {
  staff: StaffController.prototype,
  manager: ManagerController.prototype,
  finance: FinanceController.prototype,
};
describe('QR Admin action reference matches enforced API role lists', () => {
  for (const action of STAFF_ACTION_ACCESS)
    it(action.label, () => {
      const controller = controllers[action.controller];
      const method = controller[action.id as keyof typeof controller];
      expect(method, action.id).toBeTypeOf('function');
      expect(Reflect.getMetadata(ROLES_KEY, method)).toEqual([...action.roles]);
    });
});
