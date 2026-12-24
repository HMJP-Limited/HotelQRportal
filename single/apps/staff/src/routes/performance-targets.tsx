import { PerformanceTargets } from '../features/performance-targets.js';
import { createFileRoute } from '@tanstack/react-router';
import { promotionProperty } from '../features/promotion-workspace.js';

export const Route = createFileRoute('/performance-targets')({
  validateSearch: (value: Record<string, unknown>) => ({
    propertyId: String(value.propertyId ?? ''),
  }),
  beforeLoad: ({ search }) => ({ scopedProperty: promotionProperty(search.propertyId) }),
  component: ReportPage,
});
function ReportPage() {
  const { scopedProperty } = Route.useRouteContext();
  return <PerformanceTargets key={scopedProperty} property={scopedProperty} />;
}
