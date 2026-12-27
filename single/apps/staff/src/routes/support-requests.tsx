import { createFileRoute } from '@tanstack/react-router';
import { SupportPage, supportProperty } from '../features/support-route.js';

export const Route = createFileRoute('/support-requests')({
  validateSearch: (
    value: Record<string, unknown>,
  ): { propertyId: string; kind?: 'void' | 'executive'; order?: string } => ({
    propertyId: String(value.propertyId ?? ''),
    kind: value.kind === 'void' || value.kind === 'executive' ? value.kind : undefined,
    order: typeof value.order === 'string' ? value.order.slice(0, 80) : undefined,
  }),
  beforeLoad: ({ search }) => {
    supportProperty(search.propertyId);
  },
  component: RequestsPage,
});
function RequestsPage() {
  const { propertyId, kind, order } = Route.useSearch();
  return (
    <SupportPage
      propertyId={propertyId}
      mode="requests"
      draft={kind ? { kind, number: order ?? '', reason: '' } : undefined}
    />
  );
}
