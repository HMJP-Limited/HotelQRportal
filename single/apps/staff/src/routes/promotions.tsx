import { createFileRoute } from '@tanstack/react-router';
import { PromotionWorkspace, promotionProperty } from '../features/promotion-workspace.js';

export const Route = createFileRoute('/promotions')({
  validateSearch: (value: Record<string, unknown>) => ({
    propertyId: String(value.propertyId ?? ''),
  }),
  beforeLoad: ({ search }) => ({ scopedProperty: promotionProperty(search.propertyId) }),
  component: PromotionsPage,
});
function PromotionsPage() {
  const { scopedProperty } = Route.useRouteContext();
  return <PromotionWorkspace key={scopedProperty} property={scopedProperty} mode="campaigns" />;
}
