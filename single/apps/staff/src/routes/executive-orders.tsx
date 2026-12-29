import { staffNavigation } from '../lib/staff-navigation.js';
import { Link, createFileRoute } from '@tanstack/react-router';
import { pos } from '../desktop/bridge.js';
import { saveOwnerStatement } from '../desktop/owner-statement.js';
import { OwnerOrders } from '@hotelqr/report-ui';
import { currentUser } from '../lib/auth.js';
import { api } from '../lib/api.js';
import '../features/oversight.css';
import { promotionProperty } from '../features/promotion-workspace.js';
export const Route = createFileRoute('/executive-orders')({
  validateSearch: (value: Record<string, unknown>) => ({
    page: String(value.page || 'overview'),
    propertyId: String(value.propertyId ?? ''),
  }),
  beforeLoad: ({ search }) => ({ scopedProperty: promotionProperty(search.propertyId) }),
  component: Page,
});
function Page() {
  const { scopedProperty } = Route.useRouteContext();
  const { page } = Route.useSearch();
  const navigate = Route.useNavigate();
  const operator = currentUser()!.id;
  return (
    <main className="ov">
      <OwnerOrders
        key={scopedProperty + operator + page}
        page={page}
        startOrder={
          staffNavigation(currentUser()!).some((i) => i.to === '/assisted-orders') ? (
            <Link
              to="/assisted-orders"
              title="Build the basket and choose Executive order at checkout"
            >
              Place order
            </Link>
          ) : undefined
        }
        save={pos ? (lines) => saveOwnerStatement(lines, operator) : undefined}
        navigatePage={(next) =>
          void navigate({ search: { propertyId: scopedProperty, page: next } })
        }
        registerPage
        request={api}
        operator={operator}
        propertyId={scopedProperty}
      />
    </main>
  );
}
