import { createFileRoute, redirect, useNavigate, useRouter } from '@tanstack/react-router';
import { currentUser } from '../lib/auth.js';
import { SummaryReport, canViewSummary } from '../desktop/daily-summary.js';

export const Route = createFileRoute('/summary')({
  validateSearch: (s: Record<string, unknown>) => ({
    outletId: typeof s.outletId === 'string' ? s.outletId : undefined,
  }),
  beforeLoad: () => {
    if (!currentUser()) throw redirect({ to: '/login' });
    if (!canViewSummary()) throw redirect({ to: '/' });
  },
  component: SummaryPage,
});
function SummaryPage() {
  const { outletId } = Route.useSearch();
  const router = useRouter();
  const navigate = useNavigate();
  return (
    <SummaryReport
      key={currentUser()!.id + ':' + (outletId ?? '')}
      site={outletId}
      close={() =>
        router.history.canGoBack() ? router.history.back() : void navigate({ to: '/' })
      }
    />
  );
}
