import { OutletComparison } from '../features/outlet-comparison.js';
import { createFileRoute } from '@tanstack/react-router';
import { promotionProperty } from '../features/promotion-workspace.js';

export const Route = createFileRoute('/outlet-comparison')({
  validateSearch: (value: Record<string, unknown>) => ({
    propertyId: String(value.propertyId ?? ''),
  }),
  beforeLoad: ({ search }) => ({ scopedProperty: promotionProperty(search.propertyId) }),
  component: ReportPage,
});
function ReportPage() {
  const { scopedProperty } = Route.useRouteContext();
  return <OutletComparison key={scopedProperty} property={scopedProperty} />;
}
