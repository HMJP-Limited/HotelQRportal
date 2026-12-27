import { ExecutiveAnalytics } from '../features/executive-analytics.js';
import { createFileRoute } from '@tanstack/react-router';
import { promotionProperty } from '../features/promotion-workspace.js';

export const Route = createFileRoute('/executive-analytics')({
  validateSearch: (value: Record<string, unknown>) => ({
    propertyId: String(value.propertyId ?? ''),
  }),
  beforeLoad: ({ search }) => ({ scopedProperty: promotionProperty(search.propertyId) }),
  component: ReportPage,
});
function ReportPage() {
  const { scopedProperty } = Route.useRouteContext();
  return <ExecutiveAnalytics key={scopedProperty} property={scopedProperty} />;
}
