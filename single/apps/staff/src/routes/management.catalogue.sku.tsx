import { productImageUrl } from '../features/management/product-image-url.js';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { SkuPanel } from '@hotelqr/auth-ui/sku';
import { api } from '../lib/api.js';
import { currentUser, isAuthenticated } from '../lib/auth.js';
import { useSkuProperties } from '../lib/sku-properties.js';
import { useWorkspaceScope } from '../lib/workspace-scope.js';
import { QueryNotice } from '../features/operations/ui.js';

export const Route = createFileRoute('/management/catalogue/sku')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
  },
  validateSearch: (search: Record<string, unknown>): { propertyId?: string } =>
    typeof search.propertyId === 'string' ? { propertyId: search.propertyId } : {},
  component: SkuWorkspace,
});

function SkuWorkspace() {
  const { propertyId } = Route.useSearch();
  const navigate = Route.useNavigate();
  const properties = useSkuProperties(currentUser()!.id);
  const available = properties.isSuccess ? properties.data : [];
  const property = propertyId
    ? available.find((p) => p.id === propertyId)
    : available.length === 1
      ? available[0]
      : undefined;
  useWorkspaceScope({ propertyId: property?.id, propertyName: property?.name });
  return (
    <main className="staff-page management-page ops-workspace sku-workspace">
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">Product Catalogue</span>
          <h1>SKU &amp; Barcodes</h1>
          <p>Link barcodes to existing products, review assignments and print labels.</p>
        </div>
      </header>
      <QueryNotice query={properties} label="Barcode access" />
      {properties.isSuccess && !available.length && (
        <p role="alert">Your account has no barcode access. Contact your hotel administrator.</p>
      )}
      {available.length > 0 && (!property || available.length > 1) && (
        <div className="scope-bar">
          <label>
            Property
            <select
              value={property?.id ?? ''}
              onChange={(e) => void navigate({ search: { propertyId: e.target.value } })}
            >
              <option value="" disabled>
                Select a property
              </option>
              {available.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {property && (
        <SkuPanel key={property.id} propertyId={property.id} api={api} imageUrl={productImageUrl} />
      )}
    </main>
  );
}
