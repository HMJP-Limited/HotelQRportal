import { createFileRoute } from '@tanstack/react-router';
import { checkSplit, SplitHub } from '../features/split-hub.js';
export const Route = createFileRoute('/split-collections')({
  validateSearch: (s: Record<string, unknown>) => ({ propertyId: String(s.propertyId ?? '') }),
  beforeLoad: ({ search }) => checkSplit('/split-collections', search.propertyId),
  component: Page,
});
function Page() {
  const { propertyId } = Route.useSearch();
  return <SplitHub key={propertyId} path="/split-collections" property={propertyId} />;
}
