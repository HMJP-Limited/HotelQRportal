import { it, expect } from 'vitest';
import { serviceReasons } from './service-reasons.js';
it('only suggests reasons for the selected services', () => {
  const delivery = serviceReasons([{ mode: 'delivery', extraProtein: 1 }]);
  expect(delivery).toContain('Additional protein requested');
  expect(delivery).not.toContain('Extra breakfast requested');
  expect(delivery).not.toContain('Early departure');
  expect(delivery).not.toContain('Restaurant attendance confirmed');
  expect(serviceReasons([{ outcome: 'missed' }])).toContain('Early departure');
  expect(serviceReasons([{ mode: 'restaurant', extraBreakfast: 1 }])).toContain(
    'Extra breakfast requested',
  );
});
