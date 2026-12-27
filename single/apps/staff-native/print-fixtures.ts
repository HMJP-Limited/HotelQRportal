import { standardStyle } from '../../packages/contracts/src/schemas/print-management';
import type { ReceiptPaper } from '@hotelqr/contracts';
import type { Templates } from './src/templates';
export const outlet = { id: 'pool', propertyId: 'hotel', nameI18n: { en: 'Pool bar' } };
export function settings(paper: ReceiptPaper = '80mm'): Templates {
  return {
    version: 1,
    propertyId: 'hotel',
    outletId: 'pool',
    revision: 1,
    name: 'Test hotel',
    zone: 'Africa/Lagos',
    design: 'ledger',
    margin: 5,
    contact: { phone: '08001231234' },
    automatic: { sales: true, kitchen: true, bar: true },
    documents: (['check', 'sales', 'bot', 'kot', 'summary'] as const).map((kind) => ({
      ...standardStyle(kind),
      kind,
      paper,
      staff: false,
      contact: false,
      footer: 'Approved by QR Admin',
    })),
  };
}
