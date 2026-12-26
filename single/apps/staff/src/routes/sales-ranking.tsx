import { createFileRoute } from '@tanstack/react-router';
import { promotionProperty } from '../features/promotion-workspace.js';
import { ShiftBalances } from '../features/shift-balances.js';
export const Route = createFileRoute('/sales-ranking')({
  validateSearch: (s: Record<string, unknown>) => ({ propertyId: String(s.propertyId ?? '') }),
  beforeLoad: ({ search }) => ({ scopedProperty: promotionProperty(search.propertyId) }),
  component: Page,
});
function Page() {
  const { scopedProperty } = Route.useRouteContext();
  return <ShiftBalances property={scopedProperty} page="sales-ranking" key={scopedProperty} />;
}
