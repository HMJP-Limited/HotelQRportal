import { Oversight } from '../features/oversight.js';
import { createFileRoute } from '@tanstack/react-router';
import { promotionProperty } from '../features/promotion-workspace.js';

export const Route = createFileRoute('/transactions')({
  validateSearch: (value: Record<string, unknown>) => ({
    ...(typeof value.staff === 'string' && value.staff ? { staff: value.staff } : {}),
    propertyId: String(value.propertyId ?? ''),
  }),
  beforeLoad: ({ search }) => ({ scopedProperty: promotionProperty(search.propertyId) }),
  component: ReportPage,
});
function ReportPage() {
  const { scopedProperty } = Route.useRouteContext();
  const { staff } = Route.useSearch();
  return (
    <Oversight
      key={scopedProperty + (staff ?? '')}
      initialStaff={staff}
      property={scopedProperty}
      area="transactions"
    />
  );
}
