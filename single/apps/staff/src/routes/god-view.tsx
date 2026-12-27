import { godPeriod } from '../features/god-periods.js';
import { Oversight } from '../features/oversight.js';
import { createFileRoute } from '@tanstack/react-router';
import { promotionProperty } from '../features/promotion-workspace.js';

export const Route = createFileRoute('/god-view')({
  validateSearch: (value: Record<string, unknown>) => ({
    propertyId: String(value.propertyId ?? ''),
    ...(godPeriod(value.period) ? { period: String(value.period) } : {}),
  }),
  beforeLoad: ({ search }) => ({ scopedProperty: promotionProperty(search.propertyId) }),
  component: ReportPage,
});
function ReportPage() {
  const { scopedProperty } = Route.useRouteContext();
  const { period } = Route.useSearch();
  return (
    <Oversight
      initialPeriod={godPeriod(period)?.period}
      key={scopedProperty + (period ?? '')}
      property={scopedProperty}
      area="god"
    />
  );
}
