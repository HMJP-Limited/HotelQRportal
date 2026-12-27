import { createFileRoute } from '@tanstack/react-router';
import { SupportPage, supportProperty } from '../features/support-route.js';

export const Route = createFileRoute('/support-reminders')({
  validateSearch: (value: Record<string, unknown>) => ({
    propertyId: String(value.propertyId ?? ''),
  }),
  beforeLoad: ({ search }) => {
    supportProperty(search.propertyId);
  },
  component: () => <SupportPage propertyId={Route.useSearch().propertyId} mode="reminders" />,
});
