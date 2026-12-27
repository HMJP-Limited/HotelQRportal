import { ShiftReports } from '../features/shift-reports.js';
import { createFileRoute } from '@tanstack/react-router';
import { promotionProperty } from '../features/promotion-workspace.js';

export const Route = createFileRoute('/shift-reports')({
  validateSearch: (value: Record<string, unknown>) => ({
    propertyId: String(value.propertyId ?? ''),
  }),
  beforeLoad: ({ search }) => ({ scopedProperty: promotionProperty(search.propertyId) }),
  component: ReportPage,
});
function ReportPage() {
  const { scopedProperty } = Route.useRouteContext();
  return <ShiftReports key={scopedProperty} property={scopedProperty} />;
}
