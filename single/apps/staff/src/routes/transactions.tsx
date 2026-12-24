import { Oversight } from '../features/oversight.js';
import { createFileRoute } from '@tanstack/react-router';
import { promotionProperty } from '../features/promotion-workspace.js';

export const Route = createFileRoute('/transactions')({
  validateSearch: (value: Record<string, unknown>) => ({
    propertyId: String(value.propertyId ?? ''),
  }),
  beforeLoad: ({ search }) => ({ scopedProperty: promotionProperty(search.propertyId) }),
  component: ReportPage,
});
function ReportPage() {
  const { scopedProperty } = Route.useRouteContext();
  return <Oversight key={scopedProperty} property={scopedProperty} area="transactions" />;
}
