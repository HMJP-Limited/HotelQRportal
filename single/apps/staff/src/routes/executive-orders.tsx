import { createFileRoute } from '@tanstack/react-router';
import { OwnerOrders } from '@hotelqr/report-ui';
import { currentUser } from '../lib/auth.js';
import { api } from '../lib/api.js';
import '../features/oversight.css';
import { promotionProperty } from '../features/promotion-workspace.js';
export const Route = createFileRoute('/executive-orders')({
  validateSearch: (value: Record<string, unknown>) => ({
    propertyId: String(value.propertyId ?? ''),
  }),
  beforeLoad: ({ search }) => ({ scopedProperty: promotionProperty(search.propertyId) }),
  component: Page,
});
function Page() {
  const { scopedProperty } = Route.useRouteContext();
  const operator = currentUser()!.id;
  return (
    <main className="ov">
      <h1>Executive Order register</h1>
      <OwnerOrders
        key={scopedProperty + operator}
        registerPage
        reporting
        request={api}
        operator={operator}
        propertyId={scopedProperty}
      />
    </main>
  );
}
