import { createFileRoute } from '@tanstack/react-router';
import { checkSplit, SplitHub } from '../features/split-hub.js';
export const Route = createFileRoute('/split-dashboard')({
  validateSearch: (s: Record<string, unknown>) => ({ propertyId: String(s.propertyId ?? '') }),
  beforeLoad: ({ search }) => checkSplit('/split-dashboard', search.propertyId),
  component: Page,
});
function Page() {
  const { propertyId } = Route.useSearch();
  return <SplitHub key={propertyId} path="/split-dashboard" property={propertyId} />;
}
