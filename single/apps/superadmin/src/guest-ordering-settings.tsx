import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MenuPhotoEditor } from '../../staff/src/components/menu-photo-editor.js';
import { GuestExperienceForm } from '../../staff/src/components/guest-experience-form.js';
import { ownerApi } from './api.js';

/** Both admin portals use one presentation editor with their own authenticated client. */
export function GuestOrderingSettings({ propertyId }: { propertyId: string }) {
  const queryClient = useQueryClient();
  const property = useQuery({
    queryKey: ['owner-guest-property', propertyId],
    queryFn: () =>
      ownerApi<{
        id: string;
        name: string;
        locale: string;
        updatedAt: string;
        branding: unknown;
        outlets: Array<{ id: string; nameI18n: Record<string, string> }>;
      }>(`/api/v1/admin/properties/${propertyId}`),
  });
  const menu = useQuery({
    queryKey: ['owner-guest-menu', propertyId],
    queryFn: () =>
      ownerApi<
        Array<{
          id: string;
          sku: string;
          baseNameI18n: Record<string, string>;
          imageUrl?: string | null;
        }>
      >(`/api/v1/admin/menu-items?propertyId=${propertyId}`),
  });
  if (property.isError || menu.isError)
    return <p role="alert">{property.error?.message ?? menu.error?.message}</p>;
  if (!property.data || !menu.data) return <p role="status">Loading customer ordering settings…</p>;
  return (
    <div className="owner-guest-settings">
      <GuestExperienceForm
        key={propertyId}
        property={property.data}
        outlets={property.data.outlets}
        items={menu.data}
        request={ownerApi}
        onSaved={async () => {
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['owner-guest-property', propertyId] }),
            queryClient.invalidateQueries({ queryKey: ['owner-overview'] }),
          ]);
        }}
      />
      <details className="owner-menu-photos">
        <summary>Manage dish photos</summary>
        <p className="form-guidance">
          Use an HTTPS photo of the actual dish. Clear the URL to remove it.
        </p>
        {menu.data.map((item) => (
          <div key={item.id}>
            <h4>{item.baseNameI18n.en ?? item.sku}</h4>
            <MenuPhotoEditor
              key={`${item.id}-${item.imageUrl ?? ''}`}
              item={{
                id: item.id,
                name: item.baseNameI18n.en ?? item.sku,
                imageUrl: item.imageUrl,
              }}
              request={ownerApi}
              onSaved={() =>
                queryClient.invalidateQueries({ queryKey: ['owner-guest-menu', propertyId] })
              }
            />
          </div>
        ))}
      </details>
    </div>
  );
}
